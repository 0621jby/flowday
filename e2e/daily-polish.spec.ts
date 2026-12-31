import { expect, test, type Page } from "@playwright/test";
import { seedState, type AppState } from "../src/modules/core/model";
import { STORAGE_KEY } from "../src/modules/core/repository";

test.use({
  timezoneId: "Asia/Shanghai",
  viewport: { width: 638, height: 686 },
  isMobile: true,
  hasTouch: true,
});
const date = "2026-12-29";
const clock = new Date(date + "T14:30:00+08:00");
const title = "整理参考资料与笔记链接";
function fixture() {
  const state = seedState(clock);
  state.settings = {
    ...state.settings,
    dayStart: 8,
    dayEnd: 22,
    capacity: 840,
  };
  state.tasks = state.tasks.slice(0, 3).map((task, index) => ({
    ...task,
    date,
    title: [title, "背 30 个单词", "准备小组汇报"][index],
    minutes: 30,
    notes: "",
  }));
  state.blocks = [
    { id: "morning", taskId: "t1", date, start: 600, end: 630, locked: false },
    { id: "later", taskId: "t2", date, start: 930, end: 960, locked: false },
  ];
  state.fixedTimes = [
    { id: "noon", title: "午休", date, start: 720, end: 840 },
    { id: "supper", title: "晚餐", date, start: 1080, end: 1110 },
    { id: "walk", title: "晚间散步", date, start: 1200, end: 1230 },
  ];
  return state;
}
async function open(page: Page, state = fixture()) {
  await page.clock.setFixedTime(clock);
  await page.addInitScript(
    ({ key, state }) => {
      if (!localStorage.getItem(key))
        localStorage.setItem(key, JSON.stringify(state));
    },
    { key: STORAGE_KEY, state },
  );
  await page.goto("/");
  await expect(page.locator(".task-row").first()).toBeVisible();
}
const nav = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "移动导航" })
    .getByRole("button", { name, exact: true });
const saved = (page: Page): Promise<AppState> =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), STORAGE_KEY);

test("勾选完成留在原位，返回重排，时间轴保留完成时段，重开恢复预约", async ({
  page,
}, info) => {
  await open(page);
  const rows = page.locator(".task-panel .task-row");
  const toggle = rows.first().locator(".task-check");
  await toggle.evaluate((el) =>
    el.scrollIntoView({ block: "center", behavior: "instant" }),
  );
  const previous = await toggle.boundingBox();
  for (let i = 0; i < 5; i++)
    await page.touchscreen.tap(
      previous!.x + previous!.width / 2,
      previous!.y + previous!.height / 2,
    );
  await expect(toggle).toHaveAccessibleName("重新打开 " + title);
  // Wait past the previous 600ms reorder timer and a workspace paint.
  await page.waitForTimeout(1050);
  await expect(rows.first()).toContainText(title);
  await expect(rows.first()).toContainText("10:00–10:30");
  await expect(page.locator(".mini-goal").first()).toContainText(
    "今日行动 1 / 2",
  );
  expect(Math.abs((await toggle.boundingBox())!.y - previous!.y)).toBeLessThan(
    2,
  );
  await nav(page, "计划日历").tap();
  const trace = page.locator(".calendar-trace");
  await expect(trace).toContainText(title);
  await expect(trace.getByRole("button").first()).toHaveAccessibleName(
    /10:00–10:30，已完成/,
  );
  await expect(page.locator(".mobile-segment")).toHaveCount(1);
  await expect(page.locator(".mobile-week-header")).toBeInViewport();
  await page.screenshot({
    path: info.outputPath("calendar.png"),
    animations: "disabled",
  });
  await page.getByRole("button", { name: "日程", exact: true }).tap();
  await expect(
    page.locator(".agenda-block").filter({ hasText: title }),
  ).toHaveCount(1);
  await nav(page, "我的一天").tap();
  await expect(rows.last()).toContainText(title);
  await page.reload();
  await nav(page, "计划日历").tap();
  await expect(trace).toContainText(title);
  await expect(trace.locator("small")).toBeVisible();
  await page.setViewportSize({ width: 638, height: 800 });
  await page.screenshot({
    path: info.outputPath("calendar-light.png"),
    animations: "disabled",
  });
  await nav(page, "我的一天").tap();
  await rows.last().locator(".task-check").tap();
  await expect(rows.last()).toContainText(title);
  await nav(page, "计划日历").tap();
  await expect(trace).toHaveCount(0);
  await expect(page.locator(".mobile-segment")).toHaveCount(2);
});
test("窄屏深色日历能并排操作重叠时段，也能点空余时段新建任务", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.emulateMedia({ colorScheme: "dark" });
  const state = fixture();
  state.tasks[0] = {
    ...state.tasks[0],
    status: "done",
    completedAt: clock.toISOString(),
    execution: {
      calendarHistory: [
        { date, start: 930, end: 960 },
        { date, start: 960, end: 1020 },
      ],
    },
  };
  state.blocks = state.blocks.filter((b) => b.taskId !== "t1");
  await open(page, state);
  await nav(page, "计划日历").tap();
  const shared = page.locator(".calendar-trace[data-shared]");
  const free = page.locator(".calendar-trace[data-available]");
  await expect(shared).toBeVisible();
  await expect(free).toBeVisible();
  const active = page.locator(".mobile-segment");
  await shared.evaluate((el) =>
    el.scrollIntoView({ block: "center", behavior: "instant" }),
  );
  const left = (await active.boundingBox())!;
  const right = (await shared.boundingBox())!;
  expect(left.x + left.width).toBeLessThanOrEqual(right.x);
  await expect(active).toHaveAccessibleName(/15:30–16:00/);
  await expect(active.locator("span bdi")).toBeHidden();
  expect(
    await active
      .locator("span")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath("calendar-dark.png"),
    animations: "disabled",
  });
  await shared.getByRole("button").first().tap();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  const slot = page.locator('.mobile-slot[data-start="960"]');
  const box = (await slot.boundingBox())!;
  await slot.tap({ position: { x: Math.floor(box.width - 16), y: 8 } });
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(free).toBeVisible();
});

test("三项固定时间在本次浏览保持展开，可直接编辑，关闭自动收起后刷新仍然生效", async ({
  page,
}) => {
  await open(page);
  const summary = page.locator(".fixed-fold summary");
  const list = page.getByRole("list", { name: "今日固定日程" });
  await expect(list).toBeHidden();
  await summary.tap();
  await list.getByRole("button", { name: "编辑固定日程 午休" }).tap();
  const dialog = page.getByRole("dialog", { name: "编辑固定日程" });
  await dialog.locator("input[name=title]").fill("午休和散步");
  await dialog.getByRole("button", { name: "保存日程" }).tap();
  await expect(list).toContainText("午休和散步");
  await expect(list).toBeVisible();
  await nav(page, "所有任务").tap();
  await nav(page, "我的一天").tap();
  await expect(list).toBeHidden();
  await page.getByRole("button", { name: "打开账户菜单" }).tap();
  await page.getByRole("button", { name: "基础设置" }).tap();
  await page.getByRole("checkbox", { name: /固定时间段达到/ }).uncheck();
  await page.reload();
  await expect(summary).toHaveCount(0);
  await expect(list.getByRole("button")).toHaveCount(3);
});
test("一两项固定日程直接可见，重复计划和完成归档按需查看，搜索包含折叠项", async ({
  page,
}) => {
  const state = fixture();
  state.fixedTimes = state.fixedTimes!.slice(0, 2);
  state.tasks.push({
    ...state.tasks[2],
    id: "repeat",
    title: "喝水",
    date: "2026-12-03",
    execution: {
      recurrence: { frequency: "daily", seriesId: "water", interval: 1 },
    },
  });
  for (let i = 1; i <= 36; i++)
    state.tasks.push({
      ...state.tasks[1],
      id: "closed-" + i,
      title: "旧记录第" + i + "项",
      date: "2026-12-24",
      status: "done",
      completedAt: new Date(
        Date.parse("2026-12-24T07:00:00Z") + i * 60000,
      ).toISOString(),
    });
  await open(page, state);
  await expect(page.getByRole("list", { name: "今日固定日程" })).toBeVisible();
  await nav(page, "所有任务").tap();
  const series = page
    .locator(".task-row")
    .filter({ has: page.locator(".repeat-symbol") });
  await expect(series).toContainText("每天重复");
  await expect(series).not.toContainText("↻");
  await expect(series).not.toContainText("2026-12-03");
  await page.getByRole("button", { name: "全部", exact: true }).tap();
  const done = page.locator(".task-row.is-done");
  await expect(done).toHaveCount(0);
  await page.getByRole("button", { name: /查看已完成.*36/ }).tap();
  await expect(done).toHaveCount(15);
  await expect(done.first()).toContainText("旧记录第36项");
  await page.getByRole("button", { name: /查看更多已完成/ }).tap();
  await expect(done).toHaveCount(30);
  await page.getByRole("button", { name: "全部", exact: true }).tap();
  await page.getByLabel("搜索任务").fill("旧记录第1项");
  await expect(done).toHaveCount(1);
  expect(
    (await saved(page)).tasks.filter((t) => t.status === "done"),
  ).toHaveLength(36);
});
test("后天和日号按本地时间入日历，冲突不误保存，移除时段可只留任务", async ({
  page,
}) => {
  let coachCalls = 0;
  page.on("request", (req) => {
    if (req.url().includes("/api/coach") && req.method() === "POST")
      coachCalls++;
  });
  await open(page);
  const input = page.getByLabel("快速添加任务");
  await input.fill("帮我在后天下午三点到四点安排一次复习");
  const form = page.locator(".quick-task");
  await expect(form).toContainText("2026-12-31");
  await expect(form).toContainText("15:00–16:00");
  await input.press("Enter");
  await expect(input).toHaveValue("");
  const data = await saved(page);
  const block = data.blocks.find((b) => b.date === "2026-12-31")!;
  expect(block).toMatchObject({ start: 900, end: 960 });
  expect(data.tasks.find((t) => t.id === block.taskId)?.title).toBe("复习");
  await input.fill("31号 15:15-16:00 讨论方案");
  await expect(form.getByRole("alert")).toBeVisible();
  await expect(
    form.getByRole("button", { name: "保存快速添加的任务" }),
  ).toBeDisabled();
  await form.getByRole("button", { name: "忽略 15:15–16:00" }).tap();
  await input.press("Enter");
  await expect(input).toHaveValue("");
  const after = await saved(page);
  expect(after.blocks).toHaveLength(data.blocks.length);
  expect(after.tasks.find((task) => task.title === "讨论方案")).toMatchObject({
    minutes: 45,
    date: "2026-12-31",
  });
  await input.fill("后天九点到十点校对讲稿");
  await input.press("Enter");
  await expect(input).toHaveValue("后天九点到十点校对讲稿");
  const options = form.getByRole("group", { name: "选择时段" });
  await expect(
    options.getByRole("button", { name: "09:00–10:00" }),
  ).toBeVisible();
  await options.getByRole("button", { name: "21:00–22:00" }).tap();
  await input.press("Enter");
  await expect(input).toHaveValue("");
  expect((await saved(page)).blocks).toContainEqual(
    expect.objectContaining({ date: "2026-12-31", start: 1260, end: 1320 }),
  );
  expect(coachCalls).toBe(0);
  await nav(page, "计划日历").tap();
  await page.getByRole("button", { name: /2026-12-31，/ }).tap();
  await expect(
    page.locator(".mobile-segment").filter({ hasText: "复习" }),
  ).toHaveCount(1);
});

test("教练先给一条建议，标出真实任务，折叠解释时保留提问和提醒", async ({
  page,
}, info) => {
  await page.route("**/api/coach", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const response = await route.fetch();
    const data = await response.json();
    data.proposal.advice = {
      ...data.proposal.advice,
      analysis: "今天可以从最容易启动的任务开始。".repeat(6),
      recommendation:
        "先用 20 分钟完成「" +
        title +
        "」。最后 10 分钟，只给明天要用的链接标上「优先看」。",
      hypotheses: ["可能是难以确定资料的范围。"],
      clarifications: ["还有别的材料要带上吗？"],
      cautions: ["注意预留休息时间。"],
    };
    await route.fulfill({ response, json: data });
  });
  await open(page);
  await page.getByRole("button", { name: "AI 教练", exact: true }).tap();
  const dialog = page.getByRole("dialog", { name: "AI 执行教练" });
  await dialog
    .getByLabel("给 AI 的情况说明")
    .fill("今天还有半个小时，做点什么？");
  await dialog.getByRole("button", { name: "发送", exact: true }).tap();
  const reply = dialog.getByRole("article", { name: "教练" });
  await expect(reply.locator("mark")).toHaveText("「" + title + "」");
  await expect(reply.locator("mark")).toHaveCSS("display", "inline");
  await expect(reply.getByText("还有别的材料要带上吗？")).toBeVisible();
  await expect(reply.getByText("注意预留休息时间。")).toBeVisible();
  const context = reply.getByText(/今天可以从最容易启动/);
  await expect(context).toBeHidden();
  await page.screenshot({
    path: info.outputPath("chat.png"),
    animations: "disabled",
  });
  await reply.locator(".coach-explanation summary").tap();
  await expect(context).toBeVisible();
  await expect(reply.getByText("可能是难以确定资料的范围。")).toBeVisible();
});

test("足迹的分时插画不同，分享图不带任务标题，窄屏夜间可查看", async ({
  page,
}, info) => {
  const state = fixture();
  state.events = [
    { id: "one", taskId: "t3", type: "complete", at: clock.toISOString() },
    {
      id: "two",
      taskId: "t2",
      type: "focus",
      at: date + "T02:00:00Z",
      seconds: 1200,
    },
  ];
  await open(page, state);
  await nav(page, "每日复盘").tap();
  const summary = page.locator(".journal-summary");
  const art = summary.locator("canvas");
  const snapshots = new Set<string>();
  for (const period of ["全天", "上午", "下午", "晚上"]) {
    await summary.getByRole("button", { name: period, exact: true }).tap();
    await expect(summary.locator(".journal-landscape")).toHaveAttribute(
      "data-period",
      String(snapshots.size),
    );
    await expect
      .poll(() =>
        art.evaluate(
          (canvas: HTMLCanvasElement) =>
            canvas.getContext("2d")!.getImageData(4, 4, 1, 1).data[3],
        ),
      )
      .toBe(255);
    snapshots.add(
      await art.evaluate((canvas: HTMLCanvasElement) =>
        canvas.getContext("2d")!.getImageData(4, 4, 1, 1).data.join(","),
      ),
    );
  }
  expect(snapshots.size).toBe(4);
  await page.setViewportSize({ width: 360, height: 780 });
  await page.emulateMedia({ colorScheme: "dark" });
  await summary.screenshot({
    path: info.outputPath("evening.png"),
    animations: "disabled",
  });
  await summary.getByRole("button", { name: "生成今日足迹卡" }).tap();
  const poster = page.getByRole("img", { name: date + " 足迹卡" });
  await expect(poster).toBeVisible();
  await expect(page.getByRole("dialog")).not.toContainText(title);
  await poster.screenshot({
    path: info.outputPath("footprint.png"),
    animations: "disabled",
  });
  const downloaded = page.waitForEvent("download");
  await page.getByRole("link", { name: "保存图片（PNG）" }).click();
  const png = await downloaded;
  expect(png.suggestedFilename()).toBe("FlowDay-" + date + ".png");
  await png.saveAs(info.outputPath("footprint-export.png"));
  await page.keyboard.press("Escape");
  await expect(poster).toBeHidden();
});
