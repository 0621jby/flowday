import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { seedState, type AppState } from "../src/modules/core/model";
import { STORAGE_KEY } from "../src/modules/core/repository";

test.use({ timezoneId: "Asia/Shanghai" });
const now = new Date("2026-12-10T10:00:00+08:00");

async function prepare(page: Page, state: AppState) {
  await page.addInitScript(
    ({ key, seed }) => {
      if (!localStorage.getItem(key))
        localStorage.setItem(key, JSON.stringify(seed));
    },
    { key: STORAGE_KEY, seed: state },
  );
}
const stored = (page: Page): Promise<AppState> =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), STORAGE_KEY);

test("local trial supports quick entry, parsed field dismissal and one save per overdue batch", async ({
  page,
}) => {
  await page.clock.setFixedTime(now);
  const state = seedState();
  state.goals[0].title = "英语";
  state.blocks = [];
  state.tasks = [
    { ...state.tasks[0], title: "旧任务一", date: "2026-12-08" },
    { ...state.tasks[1], title: "旧任务二", date: "2026-12-07" },
    { ...state.tasks[2], title: "旧任务三", date: "2026-12-07" },
  ];
  await prepare(page, state);
  await page.goto("/try");
  await expect(page.getByText("本地体验中 · 数据保存在本浏览器")).toBeVisible();
  const overdue = page.locator(".overdue-tasks");
  await expect(overdue).toHaveAttribute("open", "");
  await overdue.getByRole("checkbox", { name: /旧任务一/ }).check();
  const revision = (await stored(page)).revision;
  await overdue.getByRole("button", { name: "其余顺延到明天" }).click();
  await expect
    .poll(async () => (await stored(page)).revision)
    .toBe(revision + 1);
  await expect(overdue).toContainText("之前留下的小事（1 项）");
  await overdue.getByRole("button", { name: "放到今天" }).click();
  await expect(
    page.locator(".task-row").getByText("旧任务一", { exact: true }),
  ).toBeVisible();
  const quick = page.getByRole("textbox", { name: "快速添加任务" });
  await quick.fill("明天 背单词 45分钟 高优先级 #英语");
  await expect(page.getByRole("button", { name: "忽略 #英语" })).toBeVisible();
  await quick.press("Enter");
  await expect(quick).toHaveValue("");
  await quick.fill("后天 买牛奶 15分钟");
  await page.getByRole("button", { name: "忽略 2026-12-12" }).click();
  await page.getByRole("button", { name: "保存快速添加的任务" }).click();
  await expect(quick).toHaveValue("");
  await quick.fill("散步");
  await quick.press("Enter");
  await expect(quick).toHaveValue("");
  await page.getByRole("link", { name: "登录同步到云端" }).click();
  await expect(page).toHaveURL(/\/auth$/);
  await page.getByRole("link", { name: "继续本地体验" }).click();
  await expect(page).toHaveURL(/\/try$/);
  expect((await stored(page)).tasks).toMatchObject([
    { title: "旧任务一", date: "2026-12-10" },
    { title: "旧任务二", date: "2026-12-11" },
    { title: "旧任务三", date: "2026-12-11" },
    {
      title: "背单词",
      date: "2026-12-11",
      minutes: 45,
      priority: "high",
      goalId: state.goals[0].id,
    },
    { title: "买牛奶", date: "2026-12-10", minutes: 15 },
    { title: "散步", date: "2026-12-10", minutes: 30 },
  ]);
});

test("focus warmup, audio teardown and session recovery use the same timer", async ({
  page,
}) => {
  await page.clock.install({ time: now });
  const state = seedState();
  state.blocks = [];
  state.tasks = [{ ...state.tasks[0], title: "林间专注", date: "2026-12-10" }];
  await prepare(page, state);
  await page.addInitScript(() => {
    const close = AudioContext.prototype.close;
    AudioContext.prototype.close = function () {
      document.documentElement.dataset.audioClosed = "true";
      return close.call(this);
    };
  });
  await page.goto("/");
  const dialog = page.getByRole("dialog", { name: "此刻，只做这一件事" });
  await page.getByRole("button", { name: "开始专注", exact: true }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("checkbox", { name: "先做 5 分钟" }).check();
  await dialog.getByLabel("环境音").selectOption("rain");
  await expect(dialog.getByLabel("音量")).toBeEnabled();
  await dialog.getByLabel("音量").fill("55");
  await dialog.getByLabel("环境音").selectOption("wind");
  await page.clock.fastForward(301_000);
  await expect(dialog.getByRole("status")).toContainText(
    "已经跨过最难的开头了",
  );
  await dialog.getByRole("button", { name: "暂停", exact: true }).click();
  const elapsed = await dialog.getByLabel("已专注时间").textContent();
  await dialog.getByRole("button", { name: "关闭" }).click();
  await expect(page.locator("html")).toHaveAttribute(
    "data-audio-closed",
    "true",
  );
  await page.reload();
  await page.getByRole("button", { name: "查看专注", exact: true }).click();
  await expect(dialog.getByLabel("已专注时间")).toHaveText(elapsed!);
  await expect(
    dialog.getByRole("button", { name: "继续", exact: true }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "完成任务", exact: true }).click();
  await expect(page.locator(".rhythm-plant")).toHaveAttribute(
    "data-stage",
    "blooming",
  );
});

test("theme applies before hydration and follows system across calendar, review and coach", async ({
  page,
}) => {
  await page.clock.setFixedTime(now);
  const state = seedState();
  await prepare(page, state);
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const background = () =>
    page
      .locator("body")
      .evaluate((body) => getComputedStyle(body).backgroundColor);
  expect(await background()).toBe("rgb(20, 29, 24)");
  await page.getByRole("button", { name: "个人设置", exact: true }).click();
  const theme = page.getByLabel("外观");
  await theme.selectOption("light");
  expect(await background()).toBe("rgb(244, 242, 235)");
  await page.getByRole("button", { name: "我的一天" }).click();
  await page.screenshot({ path: "test-results/paper-day-1440.png" });
  await page.getByRole("button", { name: "个人设置", exact: true }).click();
  await theme.selectOption("dark");
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await background()).toBe("rgb(20, 29, 24)");
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole("button", { name: "计划日历", exact: true }).click();
  await expect(page.locator(".calendar-board")).toBeVisible();
  await page.screenshot({ path: "test-results/paper-calendar-1280-dark.png" });
  await page.getByRole("button", { name: "每日复盘", exact: true }).click();
  await expect(page.getByRole("button", { name: /平稳的一天/ })).toContainText(
    "⛅",
  );
  await expect(page.locator(".doodle-pad")).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.screenshot({ path: "test-results/paper-review-375-dark.png" });
  await page.getByRole("button", { name: "我的一天" }).click();
  await page.screenshot({ path: "test-results/paper-day-375-dark.png" });
  await page.getByRole("button", { name: "AI 调整今日计划" }).click();
  await expect(page.getByRole("dialog", { name: "AI 执行教练" })).toBeVisible();
  await page.screenshot({ path: "test-results/paper-coach-375-dark.png" });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "打开账户菜单" }).click();
  await page.getByRole("button", { name: "基础设置", exact: true }).click();
  await theme.selectOption("system");
  expect(await background()).toBe("rgb(244, 242, 235)");
});

test("footprint saves 2× PNG with and without doodles", async ({ page }) => {
  await page.clock.setFixedTime(now);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/try");
  await page.getByRole("button", { name: "每日复盘", exact: true }).click();
  await page
    .getByLabel("有什么想留给这一天？")
    .fill("先做一件小事。".repeat(180));
  const generate = page.getByRole("button", { name: "生成今日足迹卡" });
  const preview = page.getByRole("dialog", { name: "足迹卡预览" });
  async function exportPng() {
    await generate.click();
    const downloadEvent = page.waitForEvent("download");
    await preview.getByRole("link", { name: "保存图片（PNG）" }).click();
    const download = await downloadEvent;
    expect(download.suggestedFilename()).toBe("FlowDay-2026-12-10.png");
    const bytes = await readFile((await download.path())!);
    expect(bytes.subarray(1, 4).toString()).toBe("PNG");
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([
      1200, 1600,
    ]);
    await preview.getByRole("button", { name: "关闭" }).click();
    return bytes;
  }
  const before = await exportPng();
  await page.getByRole("button", { name: "开始涂鸦", exact: true }).click();
  const pad = page.locator(".doodle-pad");
  await pad.scrollIntoViewIfNeeded();
  const box = (await pad.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 89, box.y + 62, { steps: 4 });
  await page.mouse.up();
  await expect(pad.locator("polyline")).toHaveCount(1);
  expect(await exportPng()).not.toEqual(before);
});
