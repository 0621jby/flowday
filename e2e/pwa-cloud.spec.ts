import { spawn } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import { seedState } from "../src/modules/core/model";
import {
  mergeWorkspaceDelta,
  type WorkspaceDelta,
} from "../src/modules/cloud/delta";

async function listen(server: Server) {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return (server.address() as AddressInfo).port;
}

test("temporarily stores offline cloud writes and retries without overwriting a conflict", async ({
  context,
  page,
}) => {
  test.setTimeout(75_000);
  const user = {
    id: "e19c007f-57bf-42a7-ad8e-84c60d698c41",
    email: "pwa-fixture@example.test",
    aud: "authenticated",
    role: "authenticated",
  };
  let cloud = seedState();
  const writes: {
    p_revision: number;
    p_delta: WorkspaceDelta;
    p_mutation: string;
  }[] = [];
  const supabase = createServer(async (request, response) => {
    response.setHeader("Content-Type", "application/json");
    if (request.url === "/auth/v1/user") {
      response.end(JSON.stringify(user));
    } else if (request.url === "/rest/v1/rpc/flowday_bootstrap") {
      response.end(JSON.stringify(cloud));
    } else if (request.url === "/rest/v1/rpc/flowday_apply_delta") {
      const buffers: Buffer[] = [];
      for await (const chunk of request) buffers.push(chunk);
      const write = JSON.parse(
        Buffer.concat(buffers).toString(),
      ) as (typeof writes)[number];
      writes.push(write);
      if (write.p_revision !== cloud.revision) {
        response.statusCode = 409;
        response.end(
          JSON.stringify({ code: "P0001", message: "REVISION_CONFLICT" }),
        );
      } else {
        cloud = {
          ...mergeWorkspaceDelta(cloud, write.p_delta),
          revision: cloud.revision + 1,
        };
        response.end(
          JSON.stringify({
            revision: cloud.revision,
            savedRevision: cloud.revision,
          }),
        );
      }
    } else {
      response.end(JSON.stringify({ plan: "free" }));
    }
  });
  const supabasePort = await listen(supabase);
  const reservation = createServer();
  const appPort = await listen(reservation);
  await new Promise<void>((resolve) => reservation.close(() => resolve()));
  const origin = `http://127.0.0.1:${appPort}`;
  const app = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "--hostname",
      "127.0.0.1",
      "--port",
      String(appPort),
    ],
    {
      env: {
        ...process.env,
        NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${supabasePort}`,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture-public-key",
        FLOWDAY_REQUIRE_CLOUD: "0",
        FLOWDAY_ALLOW_LOCAL_HTTP: "1",
        APP_ORIGIN: origin,
        AI_PROVIDER: "mock",
        AI_ENABLE_PAID_CALLS: "false",
      },
      stdio: "ignore",
      windowsHide: true,
    },
  );
  try {
    await expect
      .poll(async () => {
        try {
          return (await (await fetch(`${origin}/api/health`)).json()).mode;
        } catch {
          return false;
        }
      })
      .toBe("cloud-configured");
    const session = {
      access_token: "fixture-access-token",
      refresh_token: "fixture-refresh-token",
      token_type: "bearer",
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user,
    };
    await context.addCookies([
      {
        name: "sb-127-auth-token",
        value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`,
        url: origin,
        httpOnly: true,
        sameSite: "Lax",
      },
    ]);
    await page.goto(origin);
    await expect(page.getByRole("heading", { name: "我的一天" })).toBeVisible();
    await page
      .getByRole("button", { name: "所有任务", exact: true })
      .first()
      .click();
    await context.setOffline(true);
    await page.getByRole("button", { name: "新建任务" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox").first().fill("离线新建任务");
    await dialog.getByRole("button", { name: "添加任务", exact: true }).click();
    await expect(page.getByText("离线新建任务", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("region", { name: "待同步任务" }),
    ).toBeVisible();
    expect(writes).toHaveLength(0);
    await context.setOffline(false);
    await expect
      .poll(() => cloud.tasks.some((task) => task.title === "离线新建任务"))
      .toBe(true);
    await expect(page.getByText("云端已同步")).toBeVisible();
    expect(writes).toHaveLength(1);

    const taskButton = page
      .locator("button.task-main")
      .filter({ hasText: "离线新建任务" });
    await context.setOffline(true);
    await taskButton.click();
    await dialog.getByRole("textbox").first().fill("离线修改任务");
    await dialog.getByRole("button", { name: "保存修改" }).click();
    await expect(
      page.getByText("待保存的更改已保留在此窗口", { exact: false }),
    ).toBeVisible();
    expect(writes).toHaveLength(1);
    await context.setOffline(false);
    await expect.poll(() => writes.length).toBe(2);
    await expect
      .poll(() => cloud.tasks.some((task) => task.title === "离线修改任务"))
      .toBe(true);
    await expect(page.getByText("云端已同步")).toBeVisible();
    await dialog.getByRole("button", { name: "关闭", exact: true }).click();

    await page.clock.setFixedTime(new Date(2030, 0, 8, 8));
    await page.setViewportSize({ width: 390, height: 790 });
    await page
      .getByRole("navigation", { name: "移动导航" })
      .getByRole("button", { name: "计划日历" })
      .click();
    const rail = page.getByRole("complementary", { name: "待安排任务" });
    await rail.getByRole("button", { name: "全部", exact: true }).click();
    async function arrange(title: string, time: string) {
      await rail.getByRole("button", { name: new RegExp(title) }).click();
      await page
        .getByRole("button", { name: `2030-01-08 ${time} 安排任务` })
        .click({ position: { x: 12, y: 2 } });
      await page
        .getByRole("dialog", { name: "安排时间" })
        .getByRole("button", { name: "确认安排" })
        .click();
      await expect(
        page.locator(".mobile-segment").filter({ hasText: title }),
      ).toBeVisible();
    }
    await arrange("梳理个人项目的核心功能", "09:00");
    await arrange("完成首页的第一版草图", "11:00");
    expect(writes).toHaveLength(2);
    await expect(page.getByText("正在保存，请稍候…")).toHaveCount(0);
    await expect.poll(() => writes.length).toBe(3);
    expect(writes[2].p_delta.blocks?.put).toHaveLength(2);
    await expect(page.getByText("云端已同步")).toBeVisible();
    await page
      .getByRole("button", { name: "2030-01-08 14:00 新建任务" })
      .click({ position: { x: 14, y: 2 } });
    const create = page.getByRole("dialog", { name: "新建任务" });
    await create.getByLabel("任务名称").fill("日历快捷新建");
    await create.getByRole("button", { name: "添加到日历" }).click();
    await expect.poll(() => writes.length).toBe(4);
    const added = writes[3].p_delta.tasks?.put?.find(
      (t) => t.title === "日历快捷新建",
    );
    expect(added).toBeDefined();
    expect(writes[3].p_delta.blocks?.put).toMatchObject([
      { taskId: added!.id, date: "2030-01-08", start: 840, end: 870 },
    ]);
    await expect(page.getByText("云端已同步")).toBeVisible();
    await page.setViewportSize({ width: 1200, height: 800 });
    await page
      .getByRole("button", { name: "所有任务", exact: true })
      .first()
      .click();

    await context.setOffline(true);
    await page
      .locator("button.task-main")
      .filter({ hasText: "离线修改任务" })
      .click();
    await dialog.getByRole("textbox").first().fill("不能覆盖的旧更改");
    await dialog.getByRole("button", { name: "保存修改" }).click();
    await expect(
      page.getByText("待保存的更改已保留在此窗口", { exact: false }),
    ).toBeVisible();
    cloud = { ...cloud, revision: cloud.revision + 1 };
    await context.setOffline(false);
    await expect(
      page.getByText("检测到云端版本冲突", { exact: false }),
    ).toBeVisible();
    expect(cloud.tasks.some((task) => task.title === "不能覆盖的旧更改")).toBe(
      false,
    );
    expect(writes).toHaveLength(5);

    await dialog.getByRole("button", { name: "关闭", exact: true }).click();
    await page.route("**/api/workspace/data?kind=totals", (route) =>
      route.fulfill({ status: 401, body: "expired" }),
    );
    await page.getByRole("button", { name: "数据洞察", exact: true }).click();
    await expect(
      page.getByRole("link", { name: "登录已失效，重新登录" }),
    ).toBeVisible();
    await expect(page.getByText("云端已同步", { exact: true })).toHaveCount(0);

    await page.goto(`${origin}/try`);
    await expect(
      page.getByRole("textbox", { name: "快速添加任务" }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => localStorage.getItem("flowday.workspace.v1")),
    ).toBeNull();
    async function cloudSettings() {
      await page.goto(origin);
      await page.getByRole("button", { name: "个人设置", exact: true }).click();
      await expect(
        page.getByRole("heading", { name: "你的云端账户" }),
      ).toBeVisible();
    }
    await cloudSettings();
    const migration = page.getByRole("heading", {
      name: "发现此浏览器的本地数据",
    });
    await expect(migration).toHaveCount(0);
    await page.goto(`${origin}/try`);
    const quick = page.getByRole("textbox", { name: "快速添加任务" });
    await quick.fill("确实保存的本地任务");
    await quick.press("Enter");
    await expect(quick).toHaveValue("");
    await cloudSettings();
    await expect(migration).toBeVisible();
  } finally {
    app.kill();
    supabase.closeAllConnections();
    supabase.close();
  }
});
