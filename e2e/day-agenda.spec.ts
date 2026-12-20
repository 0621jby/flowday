import { expect, test, type Page } from "@playwright/test";
import { seedState, type AppState } from "../src/modules/core/model";
import { STORAGE_KEY } from "../src/modules/core/repository";

const today = "2026-12-19";
const clock = new Date("2026-12-19T10:05:00+08:00");

test.use({
  viewport: { width: 320, height: 720 },
  timezoneId: "Asia/Shanghai",
  isMobile: true,
  hasTouch: true,
  colorScheme: "dark",
});

async function start(page: Page) {
  await page.clock.setFixedTime(clock);
  const state = seedState(clock);
  state.goals[0].title = "WeeklyPlanningAndDesignWorkshopDecember2026";
  state.tasks.forEach((task) => (task.date = today));
  state.tasks[0].title = "上午的讨论";
  state.tasks[1].title = "准备明天的会议材料";
  state.tasks[2].title = "读书笔记";
  state.tasks[3] = {
    ...state.tasks[3],
    status: "done",
    completedAt: clock.toISOString(),
  };
  state.tasks.push({
    ...state.tasks[0],
    id: "series",
    title: "每日阅读",
    minutes: 15,
    execution: {
      recurrence: { frequency: "daily", interval: 1, seriesId: "series" },
    },
  });
  state.blocks = [
    { taskId: "t1", date: today, start: 600, end: 630, locked: false },
    { taskId: "t2", date: today, start: 900, end: 930, locked: false },
  ];
  state.fixedTimes = [
    { id: "noon", title: "午休", date: today, start: 720, end: 840 },
  ];
  await page.addInitScript(
    ({ state, key }) => {
      if (!localStorage.getItem(key))
        localStorage.setItem(key, JSON.stringify(state));
    },
    { state, key: STORAGE_KEY },
  );
  await page.goto("/");
  await expect(page.getByLabel("快速添加任务")).toBeInViewport();
  return page.getByRole("navigation", { name: "移动导航" });
}
const saved = (page: Page): Promise<AppState> =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), STORAGE_KEY);
const fits = async (page: Page) => {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
};

test("时间标记不挡任务，月历跳转保留日程视图，取消预约只移除时段", async ({
  page,
}) => {
  const nav = await start(page);
  await nav.getByRole("button", { name: "计划日历" }).tap();
  const first = page.locator(".mobile-segment").first();
  const now = page.locator(".mobile-time-lane .now-line span");
  await expect(now).toHaveText("10:05");
  const marker = (await now.boundingBox())!;
  expect(marker.x + marker.width).toBeLessThanOrEqual(
    (await first.boundingBox())!.x,
  );
  expect(
    await first.evaluate((el) => el.scrollHeight <= el.clientHeight + 1),
  ).toBe(true);
  await fits(page);
  await page.getByRole("button", { name: "日程", exact: true }).tap();
  const agenda = page.getByRole("region", { name: "当天日程" });
  await expect(agenda.locator(".agenda-block")).toHaveText([
    "上午的讨论",
    "午休",
    "准备明天的会议材料",
  ]);
  await expect(agenda.locator('[aria-current="time"]')).toContainText(
    "上午的讨论",
  );
  await expect(agenda).toContainText("未定时间 · 2");
  await expect(agenda).toContainText("当天已完成（1 项）");
  await fits(page);
  const opening = page.locator(".mobile-week-header h1 button");
  await opening.tap();
  const picker = page.getByRole("group", { name: "选择月历日期" });
  await expect(picker.getByRole("button")).toHaveCount(42);
  await expect(
    picker.getByRole("button", { name: /2026-12-19，5 项任务/ }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "下个月" }).tap();
  await expect(agenda).toContainText("每日阅读");
  await expect(agenda).toContainText("未定时间 · 2");
  await picker.getByRole("button", { name: /2027-01-07，1 项任务/ }).tap();
  await expect(picker).toHaveCount(0);
  await expect(agenda).toContainText("每日阅读");
  await expect(agenda).not.toContainText("上午的讨论");
  await page.getByRole("button", { name: "今天", exact: true }).tap();
  await agenda.getByRole("button", { name: "准备明天的会议材料" }).tap();
  await page.getByRole("button", { name: "取消时段，保留任务" }).tap();
  await expect(agenda.locator(".agenda-block")).toHaveCount(2);
  await expect(
    agenda.locator(".agenda-task").filter({ hasText: "准备明天的会议材料" }),
  ).toBeVisible();
  const after = await saved(page);
  expect(after.blocks.map((b) => b.taskId)).toEqual(["t1"]);
  expect(after.tasks.find((t) => t.id === "t2")).toMatchObject({
    date: today,
    status: "todo",
  });
  await page.getByRole("button", { name: "时间轴", exact: true }).tap();
  await expect(page.locator(".mobile-segment")).toHaveCount(1);
});

test("长标题不会撑宽目标卡，按天打卡和撤销不改里程碑，跨天重新开始", async ({
  page,
}) => {
  const nav = await start(page);
  await nav.getByRole("button", { name: "我的目标" }).tap();
  const goal = page.locator(".goal-card").first();
  await expect(goal).toContainText("今日打卡 0 / 1");
  await fits(page);
  const check = goal.getByRole("button", {
    name: "打卡 每日阅读",
    exact: true,
  });
  await check.tap();
  await expect(goal).toContainText("今日打卡 1 / 1");
  await expect(page.locator(".plant-feedback")).toContainText("任务已完成");
  await expect(goal).toContainText("累计打卡 1 天");
  await expect(goal.locator(".goal-meta")).toContainText("0 / 2");
  await goal.getByRole("button", { name: "撤销打卡 每日阅读" }).tap();
  await expect(goal).toContainText("今日打卡 0 / 1");
  await check.tap();
  await expect(goal).toContainText("今日打卡 1 / 1");
  await page.clock.setFixedTime(new Date("2026-12-20T10:05:00+08:00"));
  await expect(goal).toContainText("今日打卡 0 / 1");
  await expect(goal).toContainText("累计打卡 1 天");
  await expect(goal.locator(".goal-meta")).toContainText("0 / 2");
  await check.tap();
  await expect(goal).toContainText("累计打卡 2 天");
  await expect(goal).toContainText("进行中");
  await fits(page);
});
