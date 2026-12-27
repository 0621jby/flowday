import { expect, test } from "@playwright/test";
import { seedState } from "../src/modules/core/model";

test.use({
  viewport: { width: 390, height: 740 },
  isMobile: true,
  hasTouch: true,
  timezoneId: "Asia/Shanghai",
});

test("窄屏浮岛可以切换五个页面，小花隐藏后不留空位", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "移动导航" });
  const tabs = nav.locator(".mobile-tabs");
  const flower = nav.getByRole("button", { name: "AI 教练" });
  await expect(flower).toBeInViewport();
  const bounds = (await nav.boundingBox())!;
  expect(bounds.x).toBeGreaterThan(0);
  expect(bounds.y + bounds.height).toBeLessThan(640);
  const withFlower = (await tabs.boundingBox())!;
  expect(withFlower.x + withFlower.width).toBeLessThan(
    (await flower.boundingBox())!.x,
  );
  for (const name of [
    "所有任务",
    "计划日历",
    "我的目标",
    "每日复盘",
    "我的一天",
  ]) {
    const tab = tabs.getByRole("button", { name });
    await tab.tap();
    await expect(tab).toHaveAttribute("aria-current", "page");
    const target = (await tab.boundingBox())!;
    expect(target.width).toBeGreaterThanOrEqual(44);
    expect(target.height).toBeGreaterThanOrEqual(44);
    const marker = (await tabs.locator(".mobile-tab-marker").boundingBox())!;
    expect(Math.abs(marker.x - target.x)).toBeLessThan(1);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(320);
  }
  await flower.tap();
  await expect(page.getByRole("dialog", { name: "AI 执行教练" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.evaluate(() =>
    localStorage.setItem("flowday.coach.flower", "hidden"),
  );
  await page.reload();
  await expect(tabs).toBeVisible();
  await expect(flower).toHaveCount(0);
  expect((await tabs.boundingBox())!.width).toBeCloseTo(bounds.width);
  await page.evaluate(() => localStorage.removeItem("flowday.coach.flower"));
  await page.goto("/try");
  await expect(nav.getByRole("button")).toHaveCount(5);
  await expect(flower).toHaveCount(0);
});

test("mobile header opens insights, settings and feedback, and today's focus follows the clock", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-12-01T10:30:00+08:00"));
  const state = seedState();
  const day = "2026-12-01";
  state.tasks = [
    { ...state.tasks[0], title: "高优先级待办", date: day },
    { ...state.tasks[1], title: "当前时段的预约", date: day, priority: "low" },
  ];
  state.blocks = [
    { taskId: state.tasks[1].id, date: day, start: 600, end: 660 },
  ];
  state.events = [
    {
      id: "focus-1",
      taskId: state.tasks[0].id,
      type: "focus",
      at: "2026-12-01T01:00:00.000Z",
      seconds: 8716 * 60 + 59,
    },
  ];
  await page.addInitScript((seed) => {
    if (!localStorage.getItem("flowday.workspace.v1"))
      localStorage.setItem("flowday.workspace.v1", JSON.stringify(seed));
  }, state);
  await page.goto("/");
  const focus = page.locator(".focus-hero");
  await expect(focus.getByRole("heading")).toHaveText("当前时段的预约");
  await expect(focus).toContainText("10:00–11:00");
  await expect(page.locator(".rhythm-stats [title='8716 分钟']")).toHaveText(
    "145 小时 16 分钟",
  );
  await page.clock.setFixedTime(new Date("2026-12-01T11:00:00+08:00"));
  await expect(focus.getByRole("heading")).toHaveText("高优先级待办");

  const coach = page.locator(".coach-card");
  await expect(coach.getByRole("heading", { name: "今日排程" })).toBeVisible();
  await expect(coach).not.toContainText("帮我迈出第一步");
  const adaptive = coach.getByRole("button", {
    name: "自适应排程",
    exact: true,
  });
  await expect(coach.locator("footer")).toContainText("待做");
  await expect(
    page.getByRole("button", { name: "自适应排程", exact: true }),
  ).toHaveCount(1);
  await adaptive.tap();
  const adaptiveDialog = page.getByRole("dialog", { name: "自适应排程" });
  await expect(adaptiveDialog).toBeVisible();
  await adaptiveDialog.getByRole("button", { name: "关闭", exact: true }).tap();

  const nav = page.getByRole("navigation", { name: "移动导航" });
  await expect(
    nav.getByRole("button", { name: "设置", exact: true }),
  ).toHaveCount(0);
  const account = page.getByRole("button", { name: "打开账户菜单" });
  await page.setViewportSize({ width: 375, height: 812 });
  await account.tap();
  await page.getByRole("button", { name: "数据洞察", exact: true }).tap();
  await expect(
    page.getByRole("heading", { name: "数据洞察", exact: true }),
  ).toBeVisible();
  await expect(account).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".metric [title='8716 分钟']")).toHaveText(
    "145 小时 16 分钟",
  );
  await expect(page.locator(".growth-table [title='8716 分钟']")).toHaveText(
    "145 小时 16 分钟",
  );
  await page.setViewportSize({ width: 390, height: 740 });
  await page.getByRole("button", { name: "打开账户菜单" }).tap();
  await page.getByRole("button", { name: "基础设置", exact: true }).tap();
  await expect(
    page.getByRole("heading", { name: "个人设置", exact: true }),
  ).toBeVisible();
  await nav.getByRole("button", { name: "每日复盘", exact: true }).tap();
  await expect(page.locator(".journal-summary [title='8716 分钟']")).toHaveText(
    "145 小时 16 分钟",
  );
  await expect(
    page.getByRole("button", { name: "保存复盘", exact: true }),
  ).toBeInViewport();

  const feedback = page.getByRole("button", { name: "反馈", exact: true });
  const header = (await page.locator(".topbar").boundingBox())!;
  const button = (await feedback.boundingBox())!;
  expect(
    Math.abs(header.x + header.width / 2 - button.x - button.width / 2),
  ).toBeLessThan(2);
  await feedback.tap();
  const dialog = page.getByRole("dialog", { name: "试用反馈" });
  await dialog.getByLabel("反馈内容").fill("复盘入口更方便了。");
  await dialog.getByRole("button", { name: "保存反馈", exact: true }).tap();
  await expect(
    page.getByText("反馈已保存在此浏览器", { exact: true }),
  ).toBeVisible();
  const entries = await page.evaluate(() =>
    Object.keys(localStorage)
      .filter((key) => key.startsWith("flowday.feedback.v1."))
      .map((key) => JSON.parse(localStorage.getItem(key)!)),
  );
  expect(entries).toMatchObject([
    { view: "review", message: "复盘入口更方便了。" },
  ]);

  await page.setViewportSize({ width: 320, height: 740 });
  await page.getByRole("button", { name: "前一天复盘" }).tap();
  const jump = page.getByRole("button", { name: "回到今天", exact: true });
  await expect(jump).toBeVisible();
  const toolbar = (await page.locator(".journal-navigation").boundingBox())!;
  const save = (await page
    .getByRole("button", { name: "保存复盘", exact: true })
    .boundingBox())!;
  const datePicker = (await page.getByLabel("查看复盘日期").boundingBox())!;
  expect(toolbar.height).toBeLessThan(55);
  expect(Math.abs(save.y - datePicker.y)).toBeLessThan(2);
  expect(save.x + save.width).toBeLessThanOrEqual(
    toolbar.x + toolbar.width + 1,
  );
  await jump.tap();
  await expect(jump).toHaveCount(0);
  for (const card of await page.locator(".mood-picker button").all()) {
    const height = (await card.boundingBox())!.height;
    expect(height).toBeGreaterThanOrEqual(72);
    expect(height).toBeLessThanOrEqual(80);
  }
});
