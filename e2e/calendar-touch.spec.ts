import { expect, test, type Locator, type Page } from "@playwright/test";
import { seedState, type AppState } from "../src/modules/core/model";

const title = "120 分钟的项目任务";
async function prepare(page: Page, customize?: (state: AppState) => void) {
  await page.clock.setFixedTime(new Date("2026-11-26T08:00:00+08:00"));
  const state = seedState();
  state.tasks[0] = {
    ...state.tasks[0],
    title,
    minutes: 120,
    date: "2026-11-26",
  };
  state.settings.dayEnd = 20;
  customize?.(state);
  await page.addInitScript((seed) => {
    if (!localStorage.getItem("flowday.workspace.v1"))
      localStorage.setItem("flowday.workspace.v1", JSON.stringify(seed));
  }, state);
  await page.goto("/");
}
const day = (page: Page, date: string) =>
  page
    .getByRole("group", { name: "选择本周日期" })
    .getByRole("button", { name: new RegExp(date) });
async function openTime(page: Page, date: string, time: string) {
  const slot = page.getByRole("button", {
    name: `${date} ${time} 安排任务`,
    exact: true,
  });
  await slot.tap({ position: { x: 12, y: 2 } });
  return page.getByRole("dialog", { name: "安排时间" });
}

test.describe("mobile calendar", () => {
  test.use({
    viewport: { width: 390, height: 740 },
    hasTouch: true,
    isMobile: true,
    timezoneId: "Asia/Shanghai",
  });

  test("点空白时间新建，校验冲突，任务与时间块一起保存", async ({ page }) => {
    await prepare(page, (state) => {
      state.blocks = [
        {
          taskId: "t1",
          date: "2026-11-27",
          start: 10 * 60,
          end: 11 * 60,
          locked: true,
        },
      ];
    });
    const calendar = page
      .getByRole("navigation", { name: "移动导航" })
      .getByRole("button", { name: "计划日历" });
    const saved = () =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("flowday.workspace.v1")!) as AppState,
      );
    await calendar.tap();
    const date = "2026-11-27";
    await day(page, date).tap();
    const slot = page.getByRole("button", { name: date + " 09:00 新建任务" });
    const form = page.getByRole("dialog", { name: "新建任务" });
    const before = await saved();
    await slot.tap({ position: { x: 35, y: 50 } });
    await expect(form.getByLabel("任务名称")).toBeFocused();
    await expect(form.getByLabel("日期", { exact: true })).toHaveValue(date);
    await expect(form.getByLabel("开始时间")).toHaveValue("09:45");
    await expect(form.getByLabel("持续分钟")).toHaveValue("15");
    await form.getByLabel("任务名称").fill("不保存的草稿");
    await form.getByRole("button", { name: "关闭安排" }).tap();
    expect(await saved()).toEqual(before);

    await slot.tap({ position: { x: 35, y: 50 } });
    const save = form.getByRole("button", { name: "添加到日历" });
    await expect(save).toBeDisabled();
    await form.getByLabel("任务名称").fill("  看项目进度  ");
    await form.getByLabel("优先级").selectOption("high");
    await form.getByLabel("持续分钟").fill("30");
    await save.tap();
    await expect(form.getByRole("alert")).toContainText("时间冲突");
    expect(await saved()).toEqual(before);
    await form.getByLabel("开始时间").fill("09:25");
    await save.tap();
    await expect(form).not.toBeVisible();
    const after = await saved();
    expect(after.tasks).toHaveLength(before.tasks.length + 1);
    const created = after.tasks.find((t) => t.title === "看项目进度")!;
    expect(created).toMatchObject({ date, minutes: 30, priority: "high" });
    expect(after.blocks).toContainEqual(
      expect.objectContaining({
        taskId: created.id,
        date,
        start: 565,
        end: 595,
      }),
    );
    await page.reload();
    await calendar.tap();
    await day(page, date).tap();
    await expect(
      page.locator(".mobile-segment").filter({ hasText: "看项目进度" }),
    ).toContainText("09:25–09:55");
    await day(page, date).tap();
    await expect(
      page
        .getByRole("dialog", { name: "添加一件想做的事" })
        .getByLabel("安排日期"),
    ).toHaveValue(date);
  });

  test("短任务显示完整，后面的空档仍能按准确时间点选，撤销只移除预约", async ({
    page,
  }) => {
    await prepare(page);
    await page
      .getByRole("navigation", { name: "移动导航" })
      .getByRole("button", { name: "计划日历" })
      .tap();
    const slot = (time: string) =>
      page.getByRole("button", { name: "2026-11-26 " + time + " 新建任务" });
    await slot("09:00").tap({ position: { x: 10, y: 2 } });
    const form = page.getByRole("dialog", { name: "新建任务" });
    await form.getByLabel("任务名称").fill("浇花");
    await form.getByLabel("持续分钟").fill("5");
    await form.getByRole("button", { name: "添加到日历" }).tap();
    const block = page.getByRole("button", { name: "浇花，09:00–09:05" });
    await expect(block).toContainText("5 分");
    expect(
      await block.evaluate(
        (b) => b.scrollHeight <= b.clientHeight && b.clientHeight >= 24,
      ),
    ).toBe(true);
    await slot("09:05").tap({ position: { x: 14, y: 29 } });
    await expect(form.getByLabel("开始时间")).toHaveValue("09:30");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "撤销上次安排" }).tap();
    await expect(block).toHaveCount(0);
    await page.getByRole("button", { name: "日程", exact: true }).tap();
    await expect(
      page.locator(".agenda-task").filter({ hasText: "浇花" }),
    ).toHaveCount(1);
  });

  test("the right task rail stays beside the timeline while scheduling across dates", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await prepare(page);
    await page
      .getByRole("navigation", { name: "移动导航" })
      .getByRole("button", { name: "计划日历" })
      .tap();
    await expect(
      page.getByRole("group", { name: "选择本周日期" }).getByRole("button"),
    ).toHaveCount(7);
    await expect(page.locator(".queue-scroll,.calendar-scroll")).toHaveCount(0);
    const rail = page.getByRole("complementary", { name: "待安排任务" });
    await expect(rail).toBeVisible();
    await expect(
      rail.getByRole("button", { name: "全部", exact: true }),
    ).toHaveCSS("white-space", "nowrap");
    await expect(page.locator(".mobile-timeline")).toBeVisible();
    expect((await rail.boundingBox())!.x).toBeGreaterThan(
      (await page.locator(".mobile-timeline").boundingBox())!.x,
    );
    await rail.getByRole("button", { name: "日", exact: true }).tap();
    await expect(
      rail.getByRole("button", { name: "日", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.screenshot({
      path: "test-results/flowday-mobile-task-picker.png",
      fullPage: true,
    });
    await page.getByRole("button", { name: new RegExp(title) }).tap();
    const first = await openTime(page, "2026-11-26", "09:00");
    await first.getByLabel("持续分钟").fill("60");
    await first.getByRole("button", { name: "确认安排" }).tap();
    await expect(
      page.locator(".mobile-segment").filter({ hasText: title }),
    ).toContainText("09:00–10:00");
    await expect(
      page.getByRole("status").filter({ hasText: /剩余 60/ }),
    ).toBeVisible();
    await day(page, "2026-11-27").tap();
    await expect(day(page, "2026-11-27")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const second = await openTime(page, "2026-11-27", "14:00");
    await expect(second.getByLabel("持续分钟")).toHaveValue("60");
    await second.getByRole("button", { name: "确认安排" }).tap();
    await expect(
      page.locator(".mobile-segment").filter({ hasText: title }),
    ).toContainText("14:00–15:00");
    await page.screenshot({
      path: "test-results/flowday-mobile-calendar.png",
      fullPage: true,
    });
    await page.locator(".mobile-segment").filter({ hasText: title }).tap();
    await second.getByLabel("开始时间").fill("15:00");
    await second.getByRole("button", { name: "确认安排" }).tap();
    await expect(
      page.locator(".mobile-segment").filter({ hasText: title }),
    ).toContainText("15:00–16:00");
    await day(page, "2026-11-26").tap();
    await expect(
      page.locator(".mobile-segment").filter({ hasText: title }),
    ).toContainText("09:00–10:00");
    await page.locator(".mobile-segment").filter({ hasText: title }).tap();
    await first.getByRole("button", { name: "取消时段，保留任务" }).tap();
    await expect(
      page.locator(".mobile-segment").filter({ hasText: title }),
    ).toHaveCount(0);
    await day(page, "2026-11-27").tap();
    await expect(
      page.locator(".mobile-segment").filter({ hasText: title }),
    ).toContainText("15:00–16:00");
  });

  test("canceling today's time slot keeps an overdue task in My Day", async ({
    page,
  }) => {
    await prepare(page, (state) => {
      state.tasks[0].date = "2026-11-24";
      state.blocks = [
        {
          id: "today-slot",
          taskId: state.tasks[0].id,
          date: "2026-11-26",
          start: 540,
          end: 600,
          locked: false,
        },
        {
          id: "tomorrow-slot",
          taskId: state.tasks[0].id,
          date: "2026-11-27",
          start: 900,
          end: 960,
          locked: false,
        },
      ];
    });
    const nav = page.getByRole("navigation", { name: "移动导航" });
    await nav.getByRole("button", { name: "计划日历" }).tap();
    const segment = page.getByRole("button", {
      name: `${title}，09:00–10:00`,
    });
    await segment.tap();
    await page
      .getByRole("dialog", { name: "安排时间" })
      .getByRole("button", { name: "取消时段，保留任务" })
      .tap();
    await expect(segment).toHaveCount(0);
    await expect(
      page.getByRole("complementary", { name: "待安排任务" }).getByText(title),
    ).toBeVisible();
    await day(page, "2026-11-27").tap();
    await expect(
      page.getByRole("button", { name: `${title}，15:00–16:00` }),
    ).toBeVisible();

    await nav.getByRole("button", { name: "我的一天" }).tap();
    await expect(
      page.locator(".task-panel").getByText(title, { exact: true }),
    ).toBeVisible();
  });

  test("conflict preserves the chosen task and values, then saves a valid 19:00 slot", async ({
    page,
  }) => {
    await prepare(page);
    await page
      .getByRole("navigation", { name: "移动导航" })
      .getByRole("button", { name: "计划日历" })
      .tap();
    await page.getByRole("button", { name: new RegExp(title) }).tap();
    const first = await openTime(page, "2026-11-26", "09:00");
    await first.getByLabel("持续分钟").fill("60");
    await first.getByRole("button", { name: "确认安排" }).tap();
    await expect(first).toBeHidden();
    const second = await openTime(page, "2026-11-26", "19:00");
    await second.getByLabel("开始时间").fill("09:30");
    await second.getByRole("button", { name: "确认安排" }).tap();
    await expect(second.getByRole("alert")).toContainText("时间冲突");
    await expect(second.getByLabel("开始时间")).toHaveValue("09:30");
    await second.getByLabel("开始时间").fill("19:00");
    await second.getByRole("button", { name: "确认安排" }).tap();
    await expect(
      page.locator(".mobile-segment").filter({ hasText: "19:00–20:00" }),
    ).toBeVisible();
  });

  test("the day rail carries unfinished tasks forward and the full pool filters by goal", async ({
    page,
  }) => {
    const deferred = "昨天没有排时间的任务";
    const missed = "错过的旧预约";
    const nextWeek = "下周的英语练习";
    await prepare(page, (state) => {
      state.goals[0].title = "英语";
      state.tasks = [
        {
          ...state.tasks[0],
          id: "carry",
          title: deferred,
          date: "2026-11-25",
          minutes: 30,
        },
        {
          ...state.tasks[0],
          id: "missed",
          title: missed,
          date: "2026-11-22",
          minutes: 30,
        },
        {
          ...state.tasks[0],
          id: "later",
          title: nextWeek,
          date: "2026-12-01",
          minutes: 30,
        },
        {
          ...state.tasks[0],
          id: "unrelated",
          title: "另一个目标的任务",
          date: "",
          goalId: state.goals[1].id,
        },
      ];
      state.blocks = [
        {
          id: "missed-block",
          taskId: "missed",
          date: "2026-11-22",
          start: 540,
          end: 570,
        },
      ];
    });
    await page
      .getByRole("navigation", { name: "移动导航" })
      .getByRole("button", { name: "计划日历" })
      .tap();
    const rail = page.getByRole("complementary", { name: "待安排任务" });
    await rail.getByRole("button", { name: "日", exact: true }).tap();
    await expect(
      rail.getByRole("button", { name: new RegExp(deferred) }),
    ).toBeVisible();
    await rail.getByRole("button", { name: new RegExp(missed) }).tap();
    const dialog = await openTime(page, "2026-11-26", "09:00");
    await dialog.getByRole("button", { name: "确认重排" }).tap();
    await expect(
      page.locator(".mobile-segment").filter({ hasText: missed }),
    ).toContainText("09:00–09:30");
    const saved = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("flowday.workspace.v1")!),
    );
    expect(saved.blocks).toHaveLength(1);
    expect(saved.blocks[0]).toMatchObject({
      id: "missed-block",
      taskId: "missed",
      date: "2026-11-26",
    });
    await rail.getByRole("button", { name: "全部", exact: true }).tap();
    await rail.getByLabel("按目标筛选任务").selectOption({ label: "英语" });
    await expect(
      rail.getByRole("button", { name: new RegExp(deferred) }),
    ).toBeVisible();
    await expect(
      rail.getByRole("button", { name: new RegExp(nextWeek) }),
    ).toBeVisible();
    await expect(
      rail.getByRole("button", { name: /另一个目标的任务/ }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "上一周", exact: true }).tap();
    await page.getByRole("button", { name: /2026-11-22，/ }).tap();
    const original = page
      .locator(".calendar-trace")
      .filter({ hasText: missed });
    await expect(original).toBeVisible();
    await expect(original.locator("button").first()).toHaveAccessibleName(
      /09:00–09:30，原计划/,
    );
  });

  test("applies one day's arrangement with existing tasks and a copied task", async ({
    page,
  }) => {
    await prepare(page, (state) => {
      const task = state.tasks[0];
      state.tasks = [
        task,
        {
          ...task,
          id: "next-a",
          title: "周五项目任务",
          minutes: 45,
          date: "2026-11-27",
        },
        {
          ...task,
          id: "next-b",
          title: "周六项目任务",
          minutes: 45,
          date: "2026-11-28",
        },
      ];
      state.blocks = [
        { taskId: task.id, date: "2026-11-26", start: 540, end: 600 },
      ];
      state.fixedTimes = [
        {
          id: "fixed",
          title: "固定课程",
          date: "2026-11-27",
          start: 540,
          end: 600,
        },
      ];
    });
    await page
      .getByRole("navigation", { name: "移动导航" })
      .getByRole("button", { name: "计划日历" })
      .tap();
    await page.getByRole("button", { name: "套用到其他日期" }).tap();
    const dialog = page.getByRole("dialog", { name: "套用日历安排" });
    await dialog.getByRole("button", { name: "2026-11-27", exact: true }).tap();
    await dialog.getByRole("button", { name: "2026-11-28", exact: true }).tap();
    await dialog.getByLabel("选择其他日期").fill("2026-12-08");
    await dialog.getByRole("button", { name: "预览 3 天安排" }).tap();
    await expect(dialog.getByLabel(/2026-12-08.*任务/)).toHaveValue("copy");
    await expect(dialog.getByText(/与固定时段「固定课程」冲突/)).toBeVisible();
    await dialog.getByLabel(/2026-11-27.*开始时间/).fill("10:00");
    await expect(dialog.getByText(/与固定时段「固定课程」冲突/)).toHaveCount(0);
    const readBlocks = () =>
      page.evaluate(
        () => JSON.parse(localStorage.getItem("flowday.workspace.v1")!).blocks,
      );
    expect(await readBlocks()).toHaveLength(1);
    await dialog.getByRole("button", { name: "确认安排 3 项" }).tap();
    await expect(dialog).toBeHidden();
    expect(await readBlocks()).toEqual([
      expect.objectContaining({
        taskId: "t1",
        date: "2026-11-26",
        start: 540,
        end: 600,
      }),
      expect.objectContaining({
        taskId: "next-a",
        date: "2026-11-27",
        start: 600,
        end: 660,
      }),
      expect.objectContaining({
        taskId: "next-b",
        date: "2026-11-28",
        start: 540,
        end: 600,
      }),
      expect.objectContaining({
        taskId: expect.any(String),
        date: "2026-12-08",
        start: 540,
        end: 600,
      }),
    ]);
    await day(page, "2026-11-28").tap();
    await expect(
      page.locator(".mobile-segment").filter({ hasText: "周六项目任务" }),
    ).toContainText("09:00–10:00");
  });

  test("直接拖入、平移、改时长和移回待安排，只操作抓住的时段", async ({
    page,
    context,
  }) => {
    await prepare(page, (state) => {
      state.tasks = [
        { ...state.tasks[0], minutes: 90 },
        { ...state.tasks[1], title: "保留的预约", date: "2026-11-26" },
      ];
      state.blocks = [
        {
          id: "first",
          taskId: state.tasks[0].id,
          date: "2026-11-26",
          start: 540,
          end: 600,
        },
        {
          id: "fixed",
          taskId: state.tasks[1].id,
          date: "2026-11-26",
          start: 720,
          end: 750,
          locked: true,
        },
      ];
    });
    const nav = page.getByRole("navigation", { name: "移动导航" });
    await nav.getByRole("button", { name: "计划日历" }).tap();
    const row = page
      .locator(".mobile-rail .task-pool-list button")
      .filter({ hasText: title });
    const block = (time: string) =>
      page.locator(".mobile-segment").filter({ hasText: time });
    const client = await context.newCDPSession(page);
    const point = async (locator: Locator, offset?: number) => {
      const rect = (await locator.boundingBox())!;
      return {
        x: rect.x + rect.width / 2,
        y: rect.y + (offset ?? rect.height / 2),
      };
    };
    const drag = async (
      from: { x: number; y: number },
      to: typeof from,
      cancel = false,
    ) => {
      await client.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [from],
      });
      await client.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [to],
      });
      await client.send("Input.dispatchTouchEvent", {
        type: cancel ? "touchCancel" : "touchEnd",
        touchPoints: [],
      });
    };
    const shift = async (locator: Locator, dy: number, cancel = false) => {
      const p = await point(locator);
      await drag(p, { x: p.x, y: p.y + dy }, cancel);
    };
    await expect(row).toContainText("剩 30 分");
    const slot = page.getByRole("button", {
      name: "2026-11-26 10:00 新建任务",
    });
    await drag(await point(row), await point(slot, 2));
    await expect(block("10:00–10:30")).toBeVisible();
    await expect(row).toHaveCount(0);
    await shift(block("10:00–10:30"), 16);
    await expect(block("10:15–10:45")).toBeVisible();
    await shift(block("10:15–10:45").locator(".mobile-resize"), 16);
    const moved = block("10:15–11:00");
    await expect(moved).toBeVisible();
    await shift(moved, 64, true);
    await expect(page.locator(".mobile-drop-target")).toHaveCount(0);
    await expect(moved).toBeVisible();
    await shift(moved, 96);
    await expect(
      page.getByRole("status").filter({ hasText: "时间冲突" }),
    ).toBeVisible();
    await expect(moved).toBeVisible();
    const rail = page.locator(".mobile-rail h2");
    const locked = await point(block("12:00–12:30"));
    await drag(locked, { x: (await point(rail)).x, y: locked.y });
    await expect(block("12:00–12:30")).toBeVisible();
    await moved.scrollIntoViewIfNeeded();
    await drag(await point(moved), await point(rail));
    await expect(row).toContainText("剩 30 分");
    await expect(moved).toHaveCount(0);
    await expect(block("09:00–10:00")).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("button", { name: "撤销上次安排" }).tap();
    await expect(moved).toBeVisible();
    await drag(await point(moved), await point(rail));
    await expect(moved).toHaveCount(0);
    await drag(await point(block("09:00–10:00")), await point(rail));
    await expect(row).toContainText("剩 90 分");
    await page.reload();
    await expect(
      page.locator(".task-row").filter({ hasText: title }),
    ).toHaveCount(1);
    await nav.getByRole("button", { name: "计划日历" }).tap();
    await expect(row).toContainText("剩 90 分");
    await expect(page.locator(".mobile-segment")).toHaveCount(1);
  });

  test("the selected task stays visible during page scroll and its handle drops on the left timeline", async ({
    page,
    context,
  }) => {
    await prepare(page);
    await page
      .getByRole("navigation", { name: "移动导航" })
      .getByRole("button", { name: "计划日历" })
      .tap();
    const rail = page.getByRole("complementary", { name: "待安排任务" });
    await rail.getByRole("button", { name: new RegExp(title) }).tap();
    const slot = page.getByRole("button", {
      name: "2026-11-26 15:00 安排任务",
      exact: true,
    });
    await slot.evaluate((el) =>
      el.scrollIntoView({ block: "center", behavior: "instant" }),
    );
    const grip = rail.getByRole("button", { name: "拖动选中任务" });
    await expect(grip).toBeInViewport();
    const [handle, time] = await Promise.all([
      grip.boundingBox(),
      slot.boundingBox(),
    ]);
    const client = await context.newCDPSession(page);
    await client.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: handle!.x + 10, y: handle!.y + 10 }],
    });
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: time!.x + 12, y: time!.y + 3 }],
    });
    await expect(page.locator(".mobile-drop-target")).toHaveText("15:00");
    await client.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    const confirmation = page.getByRole("dialog", { name: "安排时间" });
    await expect(confirmation.getByLabel("开始时间")).toHaveValue("15:00");
    const confirmButton = confirmation.getByRole("button", {
      name: "确认安排",
    });
    const confirmBox = (await confirmButton.boundingBox())!;
    await client.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [
        {
          x: confirmBox.x + confirmBox.width / 2,
          y: confirmBox.y + confirmBox.height / 2,
        },
      ],
    });
    await client.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect(confirmation).toBeHidden();
    await expect(
      page.locator(".mobile-segment").filter({ hasText: title }),
    ).toContainText("15:00–17:00");
  });

  test("an elapsed block is muted and labeled while an ongoing block keeps its normal style", async ({
    page,
  }) => {
    await prepare(page, (state) => {
      const task = state.tasks[0];
      state.tasks = [task, { ...task, id: "current", title: "当前时间块" }];
      state.blocks = [
        { taskId: task.id, date: "2026-11-26", start: 540, end: 600 },
        { taskId: "current", date: "2026-11-26", start: 600, end: 660 },
      ];
    });
    await page.clock.setFixedTime(new Date("2026-11-26T10:20:00+08:00"));
    await page
      .getByRole("navigation", { name: "移动导航" })
      .getByRole("button", { name: "计划日历" })
      .tap();
    const past = page.locator(".mobile-segment").filter({ hasText: title });
    const active = page
      .locator(".mobile-segment")
      .filter({ hasText: "当前时间块" });
    await expect(past).toHaveClass(/is-elapsed/);
    await expect(past).toContainText("已过");
    await expect(active).not.toHaveClass(/is-elapsed/);
    await expect(page.locator(".now-line")).toContainText("10:20");
  });

  test("task sorting switches between calendar time and priority, and settings accept a 15-hour window", async ({
    page,
  }) => {
    await prepare(page, (state) => {
      state.tasks = [
        {
          ...state.tasks[0],
          id: "later",
          title: "优先级较高的任务",
          priority: "high",
          date: "2026-11-28",
        },
        {
          ...state.tasks[0],
          id: "earlier",
          title: "日期在前的任务",
          priority: "low",
          date: "2026-11-26",
        },
      ];
    });
    const nav = page.getByRole("navigation", { name: "移动导航" });
    await nav.getByRole("button", { name: "所有任务" }).tap();
    const firstTask = page.locator(".task-row").first();
    await expect(firstTask).toContainText("日期在前的任务");
    await page.getByLabel("任务排序").selectOption("priority");
    await expect(firstTask).toContainText("优先级较高的任务");

    await page.getByRole("button", { name: "打开账户菜单" }).tap();
    await page.getByRole("button", { name: "基础设置", exact: true }).tap();
    await page.getByLabel("默认开始").selectOption("8");
    await page.getByLabel("默认结束").selectOption("23");
    await page.getByLabel("每日可用分钟").fill("901");
    await page.getByRole("button", { name: "保存偏好" }).tap();
    await expect(page.getByText(/不能超过所选时段的 900 分钟/)).toBeVisible();
    await page.getByLabel("每日可用分钟").fill("900");
    await page.getByRole("button", { name: "保存偏好" }).tap();
    await page.reload();
    await page.getByRole("button", { name: "打开账户菜单" }).tap();
    await page.getByRole("button", { name: "基础设置", exact: true }).tap();
    await expect(page.getByLabel("每日可用分钟")).toHaveValue("900");
  });
});

test("desktop keeps the seven-column week and drag-to-schedule", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1480, height: 1050 });
  await prepare(page);
  await page
    .getByRole("button", { name: "计划日历", exact: true })
    .first()
    .click();
  await expect(page.locator(".day-header")).toHaveCount(7);
  const source = page
    .locator(".calendar-queue-task")
    .filter({ hasText: title });
  const lane = page.getByTestId("calendar-day-2026-11-27");
  await source.dragTo(lane, { targetPosition: { x: 20, y: 64 } });
  await expect(
    lane.locator(".event-content").filter({ hasText: title }),
  ).toContainText("10:00–12:00");
  await page.screenshot({
    path: "test-results/flowday-desktop-week.png",
    fullPage: true,
  });
});

test.describe("desktop week viewport", () => {
  test.use({ timezoneId: "Asia/Shanghai" });

  test("the week uses the full row at 900px and the sidebar fits at 1280×800", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 900, height: 800 });
    await prepare(page);
    await page.getByRole("button", { name: "计划日历", exact: true }).click();
    const board = page.locator(".calendar-board");
    const side = page.locator(".calendar-side");
    await expect(board).toBeVisible();
    const stackedBoard = (await board.boundingBox())!;
    const stackedSide = (await side.boundingBox())!;
    expect(stackedBoard.x).toBeCloseTo(stackedSide.x);
    expect(stackedBoard.width).toBeCloseTo(stackedSide.width);
    expect(stackedBoard.y + stackedBoard.height).toBeLessThan(stackedSide.y);

    for (const [width, height] of [
      [1280, 800],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height });
      const wideBoard = (await board.boundingBox())!;
      const wideSide = (await side.boundingBox())!;
      expect(wideBoard.y).toBeCloseTo(wideSide.y);
      expect(wideBoard.x + wideBoard.width).toBeLessThan(wideSide.x);
      await expect(
        page.getByRole("button", { name: "个人设置", exact: true }),
      ).toBeInViewport({ ratio: 1 });
      await expect(page.locator(".sidebar .profile")).toBeInViewport({
        ratio: 1,
      });
    }
  });

  test("opens around yesterday and today and pins the time rail while scrolling", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 980, height: 850 });
    await prepare(page);
    await page
      .getByRole("button", { name: "计划日历", exact: true })
      .first()
      .click();
    const viewport = page.locator(".calendar-scroll");
    const measure = () =>
      viewport.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const rectFor = (selector: string) =>
          element.querySelector(selector)!.getBoundingClientRect();
        return {
          scroll: element.scrollLeft,
          left: rect.left,
          right: rect.left + element.clientWidth,
          corner: rectFor(".time-corner").left,
          axis: rectFor(".hour-axis").left,
          axisRight: rectFor(".hour-axis").right,
          yesterday: rectFor('[data-calendar-date="2026-11-25"]').left,
          todayRight: rectFor('[aria-current="date"]').right,
        };
      });
    const initial = await measure();
    expect(initial.scroll).toBeGreaterThan(0);
    expect(initial.yesterday).toBeCloseTo(initial.axisRight, 0);
    expect(initial.todayRight).toBeLessThan(initial.right);

    for (const offset of [0, 10000]) {
      await viewport.evaluate(
        (element, left) => (element.scrollLeft = left),
        offset,
      );
      const scrolled = await measure();
      expect(scrolled.axis).toBeCloseTo(scrolled.left, 0);
      expect(scrolled.corner).toBeCloseTo(scrolled.left, 0);
    }
    await page.getByRole("button", { name: "今天", exact: true }).click();
    expect((await measure()).scroll).toBe(initial.scroll);
    await page.screenshot({
      path: "test-results/flowday-desktop-week-anchor.png",
    });
  });

  test("includes the previous Sunday as context on Monday", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 850 });
    await page.clock.setFixedTime(new Date("2026-11-30T08:00:00+08:00"));
    await page.goto("/");
    await page
      .getByRole("button", { name: "计划日历", exact: true })
      .first()
      .click();
    const headers = page.locator(".day-header");
    await expect(headers.first()).toHaveAttribute(
      "data-calendar-date",
      "2026-11-29",
    );
    await expect(headers.nth(1)).toHaveAttribute("aria-current", "date");
    await expect(page.getByLabel("跳转日期")).toHaveValue("2026-11-30");
    await expect(page.locator(".calendar-navigation strong")).toContainText(
      "11 / 30 — 12 / 06",
    );
    await page.getByRole("button", { name: "下一段日期" }).click();
    await expect(headers).toHaveCount(7);
    await expect(headers.first()).toHaveAttribute(
      "data-calendar-date",
      "2026-12-07",
    );
  });
});

test("desktop task pool shares mobile filters and drag adds remaining time without moving the prior segment", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1480, height: 1050 });
  await prepare(page, (state) => {
    const task = state.tasks[0];
    state.tasks = [
      task,
      {
        ...task,
        id: "later",
        title: "下周阅读任务",
        goalId: "g2",
        date: "2026-12-01",
      },
      {
        ...task,
        id: "missed",
        title: "错过的阅读预约",
        goalId: "g2",
        date: "2026-11-25",
        minutes: 30,
      },
    ];
    state.blocks = [
      {
        id: "protected",
        taskId: task.id,
        date: "2026-11-26",
        start: 540,
        end: 600,
        locked: true,
      },
      {
        id: "missed-booking",
        taskId: "missed",
        date: "2026-11-25",
        start: 540,
        end: 570,
      },
    ];
  });
  await page
    .getByRole("button", { name: "计划日历", exact: true })
    .first()
    .click();
  const pool = page.getByRole("region", { name: "待安排任务" });
  await expect(
    pool.getByRole("button", { name: "周", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await pool.getByRole("button", { name: "日", exact: true }).click();
  await expect(pool.getByText("错过的阅读预约")).toBeVisible();
  await expect(pool.getByText("下周阅读任务")).toHaveCount(0);
  await expect(
    page.getByTestId("calendar-day-2026-11-25").locator(".calendar-event"),
  ).toHaveClass(/is-elapsed/);

  await pool.getByRole("button", { name: "全部", exact: true }).click();
  const goal = pool.getByLabel("按目标筛选任务");
  await goal.selectOption("g2");
  await expect(pool.getByText("下周阅读任务")).toBeVisible();
  await expect(pool.getByText(title)).toHaveCount(0);
  await goal.selectOption("");
  const row = pool.getByRole("button", { name: new RegExp(title) });
  await expect(row).toContainText("剩 60 分");
  await row.dragTo(page.getByTestId("calendar-day-2026-11-27"), {
    targetPosition: { x: 20, y: 64 },
  });
  const saved = await page.evaluate(
    () => JSON.parse(localStorage.getItem("flowday.workspace.v1")!).blocks,
  );
  expect(
    saved.filter((block: { taskId: string }) => block.taskId === "t1"),
  ).toEqual([
    expect.objectContaining({
      id: "protected",
      date: "2026-11-26",
      start: 540,
      end: 600,
      locked: true,
    }),
    expect.objectContaining({ date: "2026-11-27", start: 600, end: 660 }),
  ]);
  await pool
    .getByRole("button", { name: /错过的阅读预约/ })
    .dragTo(page.getByTestId("calendar-day-2026-11-27"), {
      targetPosition: { x: 20, y: 128 },
    });
  await expect(
    page
      .getByTestId("calendar-day-2026-11-27")
      .locator(".event-content")
      .filter({ hasText: "错过的阅读预约" }),
  ).toContainText("11:00–11:30");
  await expect(
    page.getByTestId("calendar-day-2026-11-25").locator(".calendar-event"),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "撤销", exact: true }),
  ).toBeDisabled();
});
