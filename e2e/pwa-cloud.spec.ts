import { spawn } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  expect,
  test as base,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { localDate, seedState, type Task } from "../src/modules/core/model";
import { addDays } from "../src/modules/planning/calendar";
import { choosePhoto } from "./photo-fixture";
import {
  mergeWorkspaceDelta,
  type WorkspaceDelta,
} from "../src/modules/cloud/delta";

async function listen(server: Server) {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return (server.address() as AddressInfo).port;
}

type CloudServer = {
  origin: string;
  signInAs: (id: string) => Promise<void>;
  cloud: ReturnType<typeof seedState>;
  archived: Task[];
  historyQueries: URLSearchParams[];
  writes: { p_revision: number; p_delta: WorkspaceDelta; p_mutation: string }[];
};

async function cloudServer(
  { context }: { context: BrowserContext },
  use: (server: CloudServer) => Promise<void>,
) {
  const user = {
    id: "e19c007f-57bf-42a7-ad8e-84c60d698c41",
    email: "pwa-fixture@example.test",
    aud: "authenticated",
    role: "authenticated",
  };
  const cloud = seedState();
  const archived: Task[] = [];
  const historyQueries: URLSearchParams[] = [];
  const writes: CloudServer["writes"] = [];
  const receipts = new Map<string, number>();
  const supabase = createServer(async (request, response) => {
    response.setHeader("Content-Type", "application/json");
    if (request.url === "/auth/v1/user") {
      response.end(JSON.stringify(user));
    } else if (request.url === "/rest/v1/rpc/flowday_bootstrap") {
      response.end(JSON.stringify(cloud));
    } else if (
      request.url?.startsWith("/rest/v1/tasks?") &&
      request.method === "GET"
    ) {
      const params = new URL(request.url, "http://localhost").searchParams;
      historyQueries.push(params);
      const cursor = params.get("id")?.slice(3) ?? "";
      const before = params.get("completed_at")?.slice(3);
      const visible = archived.filter(
        (task) =>
          task.id > cursor &&
          (!before || (task.completedAt && task.completedAt < before)) &&
          task.execution?.calendarHistory?.some((slot) =>
            params.get("or")?.includes(JSON.stringify([{ date: slot.date }])),
          ),
      );
      response.end(
        JSON.stringify(visible.slice(0, Number(params.get("limit")))),
      );
    } else if (request.url === "/rest/v1/rpc/flowday_apply_delta") {
      const buffers: Buffer[] = [];
      for await (const chunk of request) buffers.push(chunk);
      const write = JSON.parse(
        Buffer.concat(buffers).toString(),
      ) as (typeof writes)[number];
      writes.push(write);
      const savedRevision = receipts.get(write.p_mutation);
      if (savedRevision !== undefined) {
        response.end(
          JSON.stringify({ revision: cloud.revision, savedRevision }),
        );
      } else if (write.p_revision !== cloud.revision) {
        response.statusCode = 409;
        response.end(
          JSON.stringify({ code: "P0001", message: "REVISION_CONFLICT" }),
        );
      } else {
        Object.assign(cloud, {
          ...mergeWorkspaceDelta(cloud, write.p_delta),
          revision: cloud.revision + 1,
        });
        receipts.set(write.p_mutation, cloud.revision);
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
    // Give the local Next process time to cold-start on a busy machine.
    // Interaction checks below still use Playwright's normal assertions.
    await expect
      .poll(
        async () => {
          if (app.exitCode !== null)
            throw new Error(`本地模拟云端服务已退出（${app.exitCode}）`);
          try {
            return (await (await fetch(`${origin}/api/health`)).json()).mode;
          } catch {
            return false;
          }
        },
        { timeout: 15000, intervals: [100, 200, 500] },
      )
      .toBe("cloud-configured");
    const session = {
      access_token: "fixture-access-token",
      refresh_token: "fixture-refresh-token",
      token_type: "bearer",
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user,
    };
    const signInAs = async (id: string) => {
      user.id = id;
      await context.addCookies([
        {
          name: "sb-127-auth-token",
          value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`,
          url: origin,
          httpOnly: true,
          sameSite: "Lax",
        },
      ]);
    };
    await signInAs(user.id);
    await use({ origin, cloud, writes, signInAs, archived, historyQueries });
  } finally {
    app.kill();
    supabase.closeAllConnections();
    supabase.close();
  }
}

const test = base.extend<{ cloudServer: CloudServer }>({ cloudServer });

test("提前超过一个月完成的任务保留本周预约，打开查看不会重复查询或写入", async ({
  page,
  cloudServer: { origin, cloud, archived, historyQueries, writes },
}) => {
  const today = localDate();
  archived.push({
    ...cloud.tasks[0],
    id: "completed-in-advance",
    title: "提前交稿",
    date: today,
    completedAt: addDays(today, -50) + "T10:00:00Z",
    status: "done",
    execution: { calendarHistory: [{ date: today, start: 600, end: 630 }] },
  });
  await page.setViewportSize({ width: 638, height: 686 });
  await page.goto(origin);
  await page
    .getByRole("navigation", { name: "移动导航" })
    .getByRole("button", { name: "计划日历" })
    .click();
  const record = page.locator(".calendar-trace");
  await expect(record).toContainText("提前交稿");
  expect(historyQueries).toHaveLength(1);
  expect(historyQueries[0].get("completed_at")).toMatch(/^lt\./);
  await record.locator("button").first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(record).toContainText("提前交稿");
  await page.waitForTimeout(300);
  expect(historyQueries).toHaveLength(1);
  expect(writes).toHaveLength(0);
});

test("回看五周前的日历会分页找回完成预约，不把旧任务重新写入工作区", async ({
  page,
  cloudServer: { origin, cloud, archived, historyQueries, writes },
}) => {
  const day = addDays(localDate(), -35);
  const userId = "e19c007f-57bf-42a7-ad8e-84c60d698c41";
  for (let i = 0; i < 101; i++) {
    archived.push({
      ...cloud.tasks[0],
      id: "old-" + String(i).padStart(3, "0"),
      title: "历史复习 " + i,
      date: day,
      completedAt: day + "T10:30:00Z",
      status: "done",
      execution: { calendarHistory: [{ date: day, start: 615, end: 645 }] },
    });
  }
  await page.setViewportSize({ width: 638, height: 686 });
  await page.goto(origin);
  await page
    .getByRole("navigation", { name: "移动导航" })
    .getByRole("button", { name: "计划日历" })
    .click();
  const back = page.getByRole("button", { name: "上一周", exact: true });
  for (let i = 0; i < 5; i++) await back.click();
  const record = page.locator(".calendar-trace");
  await expect(record).toContainText("+100");
  expect(historyQueries.at(-1)?.get("id")).toBe("gt.old-099");
  for (const query of historyQueries) {
    expect(query.get("user_id")).toBe("eq." + userId);
    expect(query.get("status")).toBe("eq.done");
    expect(query.get("limit")).toBe("101");
    expect(query.get("or")).toContain("execution->calendarHistory.cs.");
  }
  await record.locator("button").first().click();
  await expect(
    page.getByRole("dialog").getByText("历史复习 100", { exact: true }),
  ).toBeVisible();
  expect(writes).toHaveLength(0);
  const invalid = await page.request.get(
    origin +
      "/api/workspace/data?kind=calendar-history&first=" +
      day +
      "&days=43",
    { headers: { "x-flowday-account": userId } },
  );
  expect(invalid.status()).toBe(400);
});

test("同一设备切换账号，任务编号相同也不能看到对方的本机照片或开关", async ({
  page,
  cloudServer: { origin, cloud, writes, signInAs },
}) => {
  const first = "e19c007f-57bf-42a7-ad8e-84c60d698c41";
  const other = "a34921a1-7513-4dc3-be9d-1d5e3e016a1b";
  const task = cloud.tasks[0];
  await page.goto(origin);
  const add = page.getByRole("button", { name: `为 ${task.title} 添加照片` });
  const view = page.getByRole("button", { name: `查看 ${task.title} 的照片` });
  const settings = page.getByRole("button", { name: "个人设置", exact: true });
  const toggle = page.getByRole("checkbox", { name: "在日历中显示照片" });
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET" && request.url().includes("/api/"))
      sent.push(request.url());
  });
  await choosePhoto(page, add);
  await expect(view.locator("img")).toBeVisible();
  await settings.click();
  await toggle.uncheck();
  await expect(page.getByText("管理本机照片（1 张）")).toBeVisible();
  await signInAs(other);
  await page.reload();
  await expect(add).toBeVisible();
  await settings.click();
  await expect(toggle).toBeChecked();
  await expect(page.locator(".photo-settings summary")).toHaveCount(0);
  await signInAs(first);
  await page.reload();
  await view.click();
  await expect(page.locator(".photo-preview img")).toBeVisible();
  await page.keyboard.press("Escape");
  await settings.click();
  await expect(toggle).not.toBeChecked();
  expect(sent).toEqual([]);
  expect(writes).toHaveLength(0);
});

test("再次进入我的目标时，等待云端期间保留本版的 5 / 5 进度", async ({
  page,
  cloudServer: { origin },
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let calls = 0;
  await page.route(
    "**/api/workspace/data?kind=goal-progress",
    async (route) => {
      if (++calls === 2) await gate;
      await route.fulfill({ json: { g1: { completed: 5, total: 5 } } });
    },
  );
  await page.goto(origin);
  const goals = page.getByRole("button", { name: "我的目标", exact: true });
  const card = page.locator(".goal-card").first();
  await goals.click();
  await expect(card).toContainText("5 / 5");
  await page.getByRole("button", { name: /^我的一天/ }).click();
  await goals.click();
  try {
    await expect.poll(() => calls).toBe(2);
    await expect(card).toContainText("5 / 5");
    await expect(card.locator(".goal-ink-track > span")).toHaveCSS(
      "transition-duration",
      "0s",
    );
  } finally {
    release();
  }
});

// Hold a real response after the test database has recorded the change.
// Releasing it is the last step, so the UI assertions cannot pass by waiting.
async function holdReceipt(page: Page, lose = false) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route(
    "**/api/workspace",
    async (route) => {
      const response = await route.fetch();
      await gate;
      if (lose) await route.abort();
      else await route.fulfill({ response });
    },
    { times: 1 },
  );
  return release;
}

test("云端回执延迟时连续勾选、取消和新增，位置稳定且只提交一笔后续变更", async ({
  page,
  cloudServer: { origin, cloud, writes },
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(origin);
  const [a, b, c] = cloud.tasks;
  const check = (title: string) =>
    page.locator(".task-row").filter({ hasText: title }).locator(".task-check");
  const first = check(a.title);
  await first.scrollIntoViewIfNeeded();
  const release = await holdReceipt(page);
  try {
    const start = await first.boundingBox();
    await first.click();
    await expect(first).toHaveAccessibleName("重新打开 " + a.title);
    await expect.poll(() => writes.length).toBe(1);
    await expect(page.locator(".sync-label")).toHaveText("同步中…");
    await expect(page.locator(".app-shell")).toHaveAttribute(
      "data-pwa-update-blocked",
      "",
    );
    await expect(
      page.locator(".app-shell[inert],.cloud-saving,.plant-feedback"),
    ).toHaveCount(0);
    expect((await first.boundingBox())!.y).toBeCloseTo(start!.y, 0);
    await first.click();
    await expect(first).toHaveAccessibleName("完成 " + a.title);
    await check(b.title).click();
    await first.click();
    await check(b.title).click();
    await check(c.title).click();
    await expect(check(c.title)).toHaveAccessibleName("重新打开 " + c.title);
    await expect(check(b.title)).toHaveAccessibleName("完成 " + b.title);
    await expect(first).toHaveAccessibleName("重新打开 " + a.title);
    const quick = page.getByRole("textbox", { name: "快速添加任务" });
    await quick.fill("追加在途任务");
    await quick.press("Enter");
    await check("追加在途任务").click();
    await expect(check("追加在途任务")).toHaveAccessibleName(
      "重新打开 追加在途任务",
    );
    await expect(
      page.locator(".error-banner,.cloud-saving,.app-shell[inert]"),
    ).toHaveCount(0);
    expect(writes).toHaveLength(1);
  } finally {
    release();
  }
  await expect(page.locator(".sync-label")).toHaveText("云端已同步");
  expect(writes.map((write) => write.p_revision)).toEqual([0, 1]);
  expect(cloud.tasks.map((t) => t.status)).toEqual([
    "done",
    "todo",
    "done",
    "todo",
    "done",
  ]);
  expect(cloud.events.map((event) => event.type)).toEqual([
    "complete",
    "reopen",
    "complete",
    "complete",
    "reopen",
    "complete",
    "complete",
  ]);
  await page.reload();
  await expect(check("追加在途任务")).toHaveAccessibleName(
    "重新打开 追加在途任务",
  );
  await expect(first).toHaveAccessibleName("重新打开 " + a.title);
});

test("手机排程上传中可继续拖入、移动、拉伸和拖出，回执不打断手势或撤销", async ({
  context,
  page,
  cloudServer: { origin, cloud, writes, historyQueries },
}) => {
  const now = new Date(2030, 0, 8, 8);
  Object.assign(cloud, seedState(now));
  await page.clock.setFixedTime(now);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(origin);
  await page
    .getByRole("navigation", { name: "移动导航" })
    .getByRole("button", { name: "计划日历" })
    .click();
  const client = await context.newCDPSession(page);
  async function point(locator: Locator, offset?: number) {
    await expect(locator).toBeVisible();
    const box = (await locator.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + (offset ?? box.height / 2) };
  }
  async function drag(
    from: { x: number; y: number },
    to: typeof from,
    midway?: () => Promise<void>,
  ) {
    await client.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [from],
    });
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [to],
    });
    await midway?.();
    await client.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
  }
  const row = (i: number) =>
    page
      .locator(".mobile-rail .task-pool-list button")
      .filter({ hasText: cloud.tasks[i].title });
  const slot = (hour: string) =>
    page.getByRole("button", { name: "2030-01-08 " + hour + " 新建任务" });
  const block = (time: string) =>
    page.locator(".mobile-segment").filter({ hasText: time });
  const release = await holdReceipt(page);
  try {
    await drag(await point(row(0)), await point(slot("09:00"), 2));
    await expect(block("09:00–09:45")).toBeVisible();
    await expect.poll(() => writes.length).toBe(1);
    await drag(await point(row(1)), await point(slot("11:00"), 2));
    await expect(block("11:00–12:00")).toBeVisible();
    const move = await point(block("09:00–09:45"));
    await drag(move, { ...move, y: move.y + 16 });
    const resize = await point(block("09:15–10:00").locator(".mobile-resize"));
    await drag(resize, { ...resize, y: resize.y + 16 });
    const moved = block("09:15–10:15");
    await expect(moved).toBeVisible();
    await drag(
      await point(block("11:00–12:00")),
      await point(page.locator(".mobile-rail h2")),
    );
    await expect(row(1)).toBeVisible();
    expect(writes).toHaveLength(1);
    await expect(
      page.locator(".cloud-saving,.app-shell[inert],.error-banner"),
    ).toHaveCount(0);
    await drag(
      await point(moved),
      await point(page.locator(".mobile-rail h2")),
      async () => {
        release();
        await expect(page.locator(".sync-label")).toHaveText("安排待同步");
      },
    );
    await expect(moved).toHaveCount(0);
    await expect(row(0)).toBeVisible();
  } finally {
    release();
  }
  await expect(page.locator(".sync-label")).toHaveText("云端已同步");
  expect(cloud.blocks).toHaveLength(0);
  expect(cloud.tasks).toHaveLength(4);
  await page.getByRole("button", { name: "撤销上次安排" }).click();
  await expect(block("09:15–10:15")).toBeVisible();
  await expect(page.locator(".sync-label")).toHaveText("云端已同步");
  expect(cloud.blocks).toMatchObject([{ taskId: "t1", start: 555, end: 615 }]);
  expect(historyQueries).toHaveLength(1);
});

test("首次回执丢失后刷新，同一笔重试不重复记录，后续取消仍能保存", async ({
  page,
  cloudServer: { origin, cloud, writes },
}) => {
  await page.goto(origin);
  const first = page.locator(".task-check").first();
  const release = await holdReceipt(page, true);
  try {
    await first.click();
    await expect.poll(() => writes.length).toBe(1);
    await page
      .getByRole("button", { name: "重新打开 " + cloud.tasks[0].title })
      .click();
  } finally {
    release();
  }
  await expect(
    page.getByRole("button", { name: "重试这笔保存" }),
  ).toBeVisible();
  await page.reload();
  await expect.poll(() => writes.length).toBe(3);
  await expect(page.locator(".sync-label")).toHaveText("云端已同步");
  expect(writes[0]).toEqual(writes[1]);
  expect(cloud.events.map((event) => event.type)).toEqual([
    "complete",
    "reopen",
  ]);
  expect(cloud.tasks[0].status).toBe("todo");
});

test("连续点同一位置，下一帧看到最新对勾，保存明确失败后恢复原状态", async ({
  page,
  cloudServer: { origin, cloud, writes },
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  cloud.tasks[0].title = "一段很长的计划标题，检查连续点击时任务会不会跑到别处";
  cloud.tasks[1].notes = "";
  await page.goto(origin);
  const first = page.locator(".task-check").first();
  await first.scrollIntoViewIfNeeded();
  let reject!: () => void;
  const gate = new Promise<void>((resolve) => (reject = resolve));
  await page.route("**/api/workspace", async (route) => {
    await gate;
    await route.fulfill({ status: 400, json: { error: "更改未通过校验" } });
  });
  try {
    const timing = await first.evaluate(async (button) => {
      const rect = button.getBoundingClientRect();
      const x = rect.x + rect.width / 2;
      const y = rect.y + rect.height / 2;
      const frames = [];
      for (let i = 0; i < 9; i++) {
        if (document.elementFromPoint(x, y)?.closest("button") !== button)
          break;
        const start = performance.now();
        (button as HTMLButtonElement).click();
        await new Promise(requestAnimationFrame);
        frames.push({
          ms: Math.round(performance.now() - start),
          done: !!button.querySelector(".ink-check"),
          blocked: !!button.closest("[inert]"),
        });
      }
      return frames;
    });
    console.log(
      "点击到下一帧（ms）",
      timing.map((f) => f.ms),
    );
    expect(timing.map((f) => f.done)).toEqual([
      true,
      false,
      true,
      false,
      true,
      false,
      true,
      false,
      true,
    ]);
    expect(timing.every((f) => !f.blocked)).toBe(true);
  } finally {
    reject();
  }
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "更改未通过校验",
  );
  await expect(first).toHaveAccessibleName("完成 " + cloud.tasks[0].title);
  await expect(page.locator(".plant-feedback,.cloud-saving")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "导出待保存变更" }),
  ).toBeVisible();
  expect(writes).toHaveLength(0);
});

test("多次保存回执穿插在连续点击之间，保留每次操作及最后一次状态", async ({
  page,
  cloudServer: { origin, cloud, writes },
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(origin);
  const first = page.locator(".task-check").first();
  await first.scrollIntoViewIfNeeded();
  const count = 30;
  const states = await first.evaluate(async (button, count) => {
    const observed = [];
    for (let i = 0; i < count; i++) {
      (button as HTMLButtonElement).click();
      await new Promise(requestAnimationFrame);
      observed.push(button.isConnected && !!button.querySelector(".ink-check"));
    }
    return observed;
  }, count);
  await expect(page.locator(".sync-label")).toHaveText("云端已同步");
  await expect(page.locator(".error-banner,.cloud-saving")).toHaveCount(0);
  expect(states).toEqual(Array.from({ length: count }, (_, i) => i % 2 === 0));
  expect(cloud.events.map((event) => event.type)).toEqual(
    states.map((done) => (done ? "complete" : "reopen")),
  );
  expect(cloud.tasks[0].status).toBe("todo");
  expect(writes.map((write) => write.p_revision)).toEqual(
    writes.map((_, i) => i),
  );
  await expect(page.locator(".plant-feedback")).toHaveCount(0);
});

test("云端已有其他版本时不自动覆盖，后续编辑可以导出", async ({
  page,
  cloudServer: { origin, cloud, writes },
}) => {
  await page.goto(origin);
  const release = await holdReceipt(page);
  try {
    await page
      .getByRole("button", {
        name: "完成 " + cloud.tasks[0].title,
        exact: true,
      })
      .click();
    await expect.poll(() => cloud.revision).toBe(1);
    await page
      .getByRole("button", {
        name: "完成 " + cloud.tasks[1].title,
        exact: true,
      })
      .click();
    cloud.revision++;
    cloud.tasks[1].title = "另一台设备的更改";
  } finally {
    release();
  }
  await expect(page.getByText(/检测到云端版本冲突/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "重试这笔保存" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "导出待保存变更" }),
  ).toBeVisible();
  expect(writes.map((write) => write.p_revision)).toEqual([0, 1]);
  expect(cloud.tasks[1]).toMatchObject({
    title: "另一台设备的更改",
    status: "todo",
  });
  await expect(page.locator(".plant-feedback")).toHaveCount(0);
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "放弃并同步" }).click();
  await expect(
    page.getByText("另一台设备的更改", { exact: true }).first(),
  ).toBeVisible();
  await expect(page.locator(".sync-label")).toHaveText("云端已同步");
});

test("创建中的任务可以立刻编辑和确认删除，专注也能连续暂停、恢复和停止", async ({
  page,
  cloudServer: { origin, cloud, writes },
}) => {
  await page.goto(origin);
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).first().click();
  const release = await holdReceipt(page);
  try {
    await click("添加任务");
    await page.getByLabel("想做什么？").fill("临时计划");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "添加任务", exact: true })
      .click();
    await expect.poll(() => writes.length).toBe(1);
    await page.locator(".task-main").filter({ hasText: "临时计划" }).click();
    await page.getByLabel("想做什么？").fill("临时计划改名");
    await click("保存修改");
    await page
      .locator(".task-main")
      .filter({ hasText: "临时计划改名" })
      .click();
    await click("删除任务");
    await click("确认删除");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.locator(".task-main").filter({ hasText: "临时计划" }),
    ).toHaveCount(0);
    await click("开始专注");
    await click("暂停");
    await click("继续");
    await click("结束本次专注，保留任务");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.locator(
        ".plant-feedback,.cloud-saving,.app-shell[inert],.error-banner",
      ),
    ).toHaveCount(0);
    expect(writes).toHaveLength(1);
  } finally {
    release();
  }
  await expect(page.locator(".sync-label")).toHaveText("云端已同步");
  await expect(page.locator(".plant-feedback")).toContainText("专注已结束");
  expect(cloud.session).toBeNull();
  expect(cloud.tasks).toHaveLength(4);
  expect(cloud.events.map((e) => e.type)).toEqual(["focus"]);
  expect(cloud.executionLog?.map((e) => e.type)).toEqual([
    "start",
    "pause",
    "resume",
    "stop",
  ]);
  expect(writes).toHaveLength(2);
});

test("勾选的回执不作废排程预览，确认排程后也能马上继续勾选", async ({
  page,
  cloudServer: { origin, cloud, writes },
}) => {
  const now = new Date(2030, 0, 8, 8);
  Object.assign(cloud, seedState(now));
  await page.clock.setFixedTime(now);
  await page.goto(origin);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const release = await holdReceipt(page);
  try {
    await button("完成 " + cloud.tasks[0].title).click();
    await expect.poll(() => writes.length).toBe(1);
    await button("自适应排程").click();
    await button("预览调整").click();
    await expect(button("确认保存此计划")).toBeEnabled();
  } finally {
    release();
  }
  await expect(page.locator(".sync-label")).toHaveText("云端已同步");
  await expect(button("确认保存此计划")).toBeEnabled();
  const releasePlan = await holdReceipt(page);
  try {
    await button("确认保存此计划").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect.poll(() => writes.length).toBe(2);
    expect(cloud.blocks.some((b) => b.taskId === "t2")).toBe(true);
    await button("完成 " + cloud.tasks[1].title).click();
    await expect(button("重新打开 " + cloud.tasks[1].title)).toBeVisible();
    await expect(
      page.locator(".cloud-saving,.app-shell[inert],.error-banner"),
    ).toHaveCount(0);
    expect(writes).toHaveLength(2);
  } finally {
    releasePlan();
  }
  await expect(page.locator(".sync-label")).toHaveText("云端已同步");
  expect(writes.map((write) => write.p_revision)).toEqual([0, 1, 2]);
  expect(cloud.blocks.some((b) => b.taskId === "t2")).toBe(false);
  expect(cloud.tasks.slice(0, 2).map((t) => t.status)).toEqual([
    "done",
    "done",
  ]);
});

test("连续离线打勾取消在联网后合并提交，过期登录不会显示保存成功", async ({
  page,
  context,
  cloudServer: { origin, cloud, writes },
}) => {
  await page.goto(origin);
  const check = (i: number) =>
    page
      .locator(".task-row")
      .filter({ hasText: cloud.tasks[i].title })
      .locator(".task-check");
  await expect(check(0)).toBeVisible();
  await context.setOffline(true);
  await check(0).click();
  await check(1).click();
  await check(0).click();
  await expect(page.locator(".sync-label")).toHaveText("离线待同步");
  await expect(check(1)).toHaveAccessibleName(
    "重新打开 " + cloud.tasks[1].title,
  );
  expect(writes).toHaveLength(0);
  await context.setOffline(false);
  await expect(page.locator(".sync-label")).toHaveText("云端已同步");
  expect(writes).toHaveLength(1);
  expect(cloud.tasks.map((t) => t.status)).toEqual([
    "todo",
    "done",
    "todo",
    "todo",
  ]);
  await page.route("**/api/workspace", (route) =>
    route.fulfill({ status: 401, json: { error: "登录已失效" } }),
  );
  await check(2).click();
  await expect(
    page.getByRole("link", { name: "登录已失效，重新登录" }),
  ).toBeVisible();
  await expect(check(2)).toHaveAccessibleName("完成 " + cloud.tasks[2].title);
  await expect(page.locator(".sync-label")).not.toHaveText("云端已同步");
  expect(writes).toHaveLength(1);
});

test("离线新建任务重连上传期间可以继续勾选、取消和编辑", async ({
  context,
  page,
  cloudServer: { origin, cloud, writes },
}) => {
  await page.goto(origin);
  const check = page
    .locator(".task-row")
    .filter({ hasText: cloud.tasks[0].title })
    .locator(".task-check");
  await expect(check).toBeVisible();
  await context.setOffline(true);
  const quick = page.getByRole("textbox", { name: "快速添加任务" });
  await quick.fill("离线创建后继续操作");
  await quick.press("Enter");
  await expect(page.getByRole("region", { name: "待同步任务" })).toBeVisible();
  const release = await holdReceipt(page);
  try {
    await context.setOffline(false);
    await expect.poll(() => writes.length).toBe(1);
    await check.click();
    await expect(check).toHaveAccessibleName(
      "重新打开 " + cloud.tasks[0].title,
    );
    await check.click();
    await expect(check).toHaveAccessibleName("完成 " + cloud.tasks[0].title);
    await page
      .locator(".task-main")
      .filter({ hasText: "离线创建后继续操作" })
      .click();
    await page.getByLabel("想做什么？").fill("重连期间修改的标题");
    await page.getByRole("button", { name: "保存修改", exact: true }).click();
    await page
      .getByRole("button", { name: "完成 重连期间修改的标题", exact: true })
      .click();
    await expect(
      page.locator(".cloud-saving,.app-shell[inert],.error-banner"),
    ).toHaveCount(0);
    expect(writes).toHaveLength(1);
  } finally {
    release();
  }
  await expect(page.locator(".sync-label")).toHaveText("云端已同步");
  expect(writes.map((w) => w.p_revision)).toEqual([0, 1]);
  expect(cloud.tasks).toHaveLength(5);
  expect(cloud.tasks.at(-1)).toMatchObject({
    title: "重连期间修改的标题",
    status: "done",
  });
  expect(cloud.events.map((e) => e.type)).toEqual([
    "complete",
    "reopen",
    "complete",
  ]);
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).filter((key) =>
        key.startsWith("flowday.task-outbox."),
      ),
    ),
  ).toEqual([]);
});

test("离线草稿可以补传，等待期间的勾选不能覆盖另一台设备的修改", async ({
  page,
  context,
  cloudServer: { origin, cloud, writes },
}) => {
  await page.goto(origin);
  const quick = page.getByRole("textbox", { name: "快速添加任务" });
  await expect(quick).toBeVisible();
  await context.setOffline(true);
  await quick.fill("设备一离线创建");
  await quick.press("Enter");
  await expect(page.getByRole("region", { name: "待同步任务" })).toBeVisible();
  const title = cloud.tasks[0].title;
  cloud.tasks[0].title = "设备二在线修改";
  cloud.revision++;
  const release = await holdReceipt(page);
  try {
    await context.setOffline(false);
    await expect.poll(() => writes.length).toBe(1);
    await page
      .getByRole("button", { name: "完成 " + title, exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "重新打开 " + title, exact: true }),
    ).toBeVisible();
  } finally {
    release();
  }
  await expect(page.getByText(/检测到云端版本冲突/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "导出待保存变更" }),
  ).toBeVisible();
  await expect(page.getByText("设备一离线创建", { exact: true })).toBeVisible();
  expect(cloud.tasks[0]).toMatchObject({
    title: "设备二在线修改",
    status: "todo",
  });
  expect(cloud.tasks).toHaveLength(5);
  expect(cloud.events).toHaveLength(0);
  expect(writes.map((write) => write.p_revision)).toEqual([0, 1]);
  expect(writes[1].p_mutation).toBe(writes[0].p_mutation);
  expect(writes[1].p_delta).toEqual(writes[0].p_delta);
});

test("temporarily stores offline cloud writes and retries without overwriting a conflict", async ({
  context,
  page,
  cloudServer: { origin, cloud, writes },
}) => {
  test.setTimeout(75_000);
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
  await expect(page.getByRole("region", { name: "待同步任务" })).toBeVisible();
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
  cloud.revision++;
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
});
