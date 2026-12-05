import { createServer, request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type Page } from "@playwright/test";

async function waitForWorker(page: Page) {
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
}

async function openSettings(page: Page) {
  await page.getByRole("button", { name: "账户菜单" }).click();
  await page.getByRole("button", { name: "基础设置" }).click();
}

test("manifest, public-only cache, and offline start with a reconnect path", async ({
  page,
  context,
  request,
}) => {
  const manifestResponse = await request.get("/manifest.webmanifest");
  expect(manifestResponse.ok()).toBe(true);
  const manifest = await manifestResponse.json();
  expect(manifest).toMatchObject({
    name: "FlowDay",
    short_name: "FlowDay",
    start_url: "/",
    scope: "/",
    display: "standalone",
    theme_color: "#28513c",
    background_color: "#f8f9f6",
  });
  for (const [path, size] of [
    ...manifest.icons.map((icon: { src: string; sizes: string }) => [
      icon.src,
      Number(icon.sizes.split("x")[0]),
    ]),
    ["/pwa/apple-touch-icon.png", 180],
    ["/pwa/favicon-32.png", 32],
  ] as [string, number][]) {
    const image = await request.get(path);
    expect(image.headers()["content-type"]).toContain("image/png");
    const png = await image.body();
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([size, size]);
  }
  expect(manifest.icons).toContainEqual(
    expect.objectContaining({ purpose: "maskable" }),
  );
  const worker = await request.get("/sw.js");
  expect(worker.headers()["content-type"]).toContain("javascript");
  expect(worker.headers()["cache-control"]).toContain("no-store");
  expect(await (await request.get("/sw.js")).text()).toBe(await worker.text());

  await page.goto("/");
  await waitForWorker(page);
  await page.reload();
  await expect(page.getByRole("heading", { name: "我的一天" })).toBeVisible();
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    "href",
    "/manifest.webmanifest",
  );
  await page.evaluate(() =>
    Promise.all([
      fetch("/api/health"),
      fetch("/api/workspace"),
      fetch("/api/coach"),
    ]),
  );
  await page.goto("/auth");
  const paths = await page.evaluate(async () => {
    const groups = await Promise.all(
      (await caches.keys()).map(async (key) =>
        (await (await caches.open(key)).keys()).map(
          (req) => new URL(req.url).pathname,
        ),
      ),
    );
    return groups.flat();
  });
  expect(paths).toContain("/pwa/offline.html");
  expect(paths.some((path) => path.startsWith("/_next/static/"))).toBe(true);
  expect(
    paths.every(
      (path) =>
        path === "/pwa/offline.html" || path.startsWith("/_next/static/"),
    ),
  ).toBe(true);

  await context.setOffline(true);
  await expect(
    page.getByRole("status").filter({ hasText: "当前离线" }),
  ).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "当前离线" })).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByRole("heading", { name: "我的一天" })).toBeVisible();
});

test("installation prompt requires a click and standalone reports installed", async ({
  page,
  browser,
}) => {
  await page.goto("/");
  await waitForWorker(page);
  await page.evaluate(() => {
    const offer = Object.assign(
      new Event("beforeinstallprompt", { cancelable: true }),
      {
        prompt: async () => {
          document.body.dataset.installPrompt = "shown";
          window.dispatchEvent(new Event("appinstalled"));
          return { outcome: "accepted" };
        },
      },
    );
    window.dispatchEvent(offer);
    if (!offer.defaultPrevented)
      throw new Error("Install prompt was not deferred");
  });
  await openSettings(page);
  await expect(page.locator("body")).not.toHaveAttribute(
    "data-install-prompt",
    "shown",
  );
  await page.getByRole("button", { name: "安装应用" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "已安装" }),
  ).toBeVisible();
  await expect(page.locator("body")).toHaveAttribute(
    "data-install-prompt",
    "shown",
  );

  const context = await browser.newContext({
    baseURL: "http://127.0.0.1:3110",
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1",
  });
  try {
    const phone = await context.newPage();
    await phone.goto("/");
    await openSettings(phone);
    await phone.getByRole("button", { name: "查看安装方式" }).click();
    await expect(
      phone.getByRole("listitem").filter({ hasText: "添加到主屏幕" }),
    ).toBeVisible();
    await phone.addInitScript(() =>
      Object.defineProperty(navigator, "standalone", { value: true }),
    );
    await phone.reload();
    await openSettings(phone);
    await expect(
      phone.getByRole("status").filter({ hasText: "已安装" }),
    ).toBeVisible();
  } finally {
    await context.close();
  }
});

test("updates after confirmation, preserving review drafts and edits in another window", async ({
  context,
}) => {
  let version = "test-one";
  const server = createServer((request, response) => {
    if (request.url === "/sw.js") {
      response.writeHead(200, {
        "Content-Type": "text/javascript",
        "Cache-Control": "no-store",
        "Service-Worker-Allowed": "/",
      });
      response.end(
        `const FLOWDAY_BUILD = "${version}"; importScripts("/pwa/worker.js");`,
      );
      return;
    }
    const upstream = httpRequest(
      new URL(request.url ?? "/", "http://127.0.0.1:3110"),
      { method: request.method, headers: request.headers },
      (result) => {
        response.writeHead(result.statusCode ?? 502, result.headers);
        result.pipe(response);
      },
    );
    upstream.on("error", () => response.destroy());
    request.pipe(upstream);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const page = await context.newPage();
    await page.goto(origin);
    await waitForWorker(page);
    const other = await context.newPage();
    await other.goto(origin);
    await waitForWorker(other);
    await other.getByRole("button", { name: "新建任务" }).first().click();
    await other
      .getByRole("dialog")
      .getByRole("textbox")
      .first()
      .fill("另一个窗口的草稿");
    version = "test-two";
    await page.evaluate(async () =>
      (await navigator.serviceWorker.ready).update(),
    );
    const update = page.getByRole("button", { name: "更新", exact: true });
    await expect(update).toBeVisible();
    await page.getByRole("button", { name: "稍后更新" }).click();
    await expect(update).toBeHidden();
    await openSettings(page);
    await expect(
      page
        .getByRole("region", { name: "FlowDay 应用" })
        .getByRole("button", { name: "更新", exact: true }),
    ).toBeVisible();
    await page.reload();
    await page
      .getByRole("button", { name: "每日复盘", exact: true })
      .first()
      .click();
    const review = page.locator("textarea");
    await review.fill("更新之前先保存的复盘");
    await expect(update).toBeVisible();
    await update.click();
    await expect(
      page.getByRole("status").filter({ hasText: "请先保存" }),
    ).toBeVisible();
    await expect(review).toHaveValue("更新之前先保存的复盘");
    await page
      .getByRole("button", { name: "保存复盘", exact: true })
      .first()
      .click();
    await Promise.all([page.waitForEvent("load"), update.click()]);
    await expect(page.getByRole("heading", { name: "我的一天" })).toBeVisible();
    await expect(
      other.getByRole("dialog").getByRole("textbox").first(),
    ).toHaveValue("另一个窗口的草稿");
    await expect
      .poll(() => page.evaluate(() => caches.keys()))
      .toContain("flowday-pwa-shell-test-two");
    expect(await page.evaluate(() => caches.keys())).not.toContain(
      "flowday-pwa-shell-test-one",
    );
    await page
      .getByRole("button", { name: "每日复盘", exact: true })
      .first()
      .click();
    await expect(page.locator("textarea")).toHaveValue("更新之前先保存的复盘");
    await other.close();
    await page.close();
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test("focus timer catches up when the window becomes visible again", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 1, 10) });
  await page.goto("/");
  await page.getByRole("button", { name: "开始专注", exact: true }).click();
  const timer = page.getByRole("dialog").locator(".timer");
  await expect(timer).toHaveText("00:00");
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.clock.fastForward(5 * 60_000);
  await expect(timer).toHaveText("00:00");
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: false,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(timer).toHaveText(/^05:0[0-9]$/);
  await page.getByRole("button", { name: "暂停", exact: true }).click();
  const paused = await timer.textContent();
  await page.clock.fastForward(60_000);
  await expect(timer).toHaveText(paused!);
});
