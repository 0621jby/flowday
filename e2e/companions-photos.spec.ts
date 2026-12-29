import { expect, test, type Locator, type Page } from "@playwright/test";
import { seedState } from "../src/modules/core/model";
import { STORAGE_KEY } from "../src/modules/core/repository";
import { choosePhoto } from "./photo-fixture";

test.use({
  timezoneId: "Asia/Shanghai",
  viewport: { width: 594, height: 686 },
  hasTouch: true,
  isMobile: true,
});
const date = "2026-12-29";
const clock = new Date(date + "T14:30:00+08:00");
const title = "考试日程";
const nav = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "移动导航" })
    .getByRole("button", { name, exact: true });

async function prepare(page: Page, firstEstimate = 120) {
  await page.clock.setFixedTime(clock);
  const state = seedState(clock);
  for (const task of state.tasks) task.date = date;
  state.tasks[0] = { ...state.tasks[0], title, minutes: firstEstimate };
  state.tasks[1] = {
    ...state.tasks[1],
    title: "整理参考资料与笔记链接",
    minutes: 30,
  };
  state.tasks[2] = {
    ...state.tasks[2],
    title: "背 30 个单词",
    status: "done",
    completedAt: clock.toISOString(),
  };
  state.settings.dayEnd = 22;
  state.blocks = [
    { taskId: "t1", date, start: 990, end: 1110, locked: false },
    { taskId: "t2", date, start: 900, end: 930, locked: false },
  ];
  state.events = [
    { id: "complete", taskId: "t3", type: "complete", at: clock.toISOString() },
    {
      id: "morning",
      taskId: "t3",
      type: "focus",
      at: date + "T02:00:00Z",
      seconds: 20 * 60,
    },
    {
      id: "afternoon",
      taskId: "t3",
      type: "focus",
      at: date + "T05:00:00Z",
      seconds: 10 * 60,
    },
  ];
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

async function settings(page: Page) {
  await page.getByRole("button", { name: "打开账户菜单" }).click();
  await page.getByRole("button", { name: "基础设置" }).click();
}

test("里程碑直接显示进度，节奏卡可查看短任务并开始专注", async ({
  page,
}, info) => {
  // The calendar reserves 120 minutes of this 180-minute task today.
  await prepare(page, 180);
  for (let times = 0; times < 2; times++) {
    await nav(page, "我的目标").tap();
    const track = page
      .locator(".goal-card")
      .filter({ hasText: "建立持续阅读的习惯" })
      .locator(".goal-ink-track > span");
    await expect(track).toHaveCSS("transition-duration", "0s");
    await expect(track).toHaveCSS("animation-name", "none");
    expect(
      await track.evaluate(
        (el) => el.clientWidth === el.parentElement?.clientWidth,
      ),
    ).toBeTruthy();
    await nav(page, "我的一天").tap();
  }
  const ring = page.locator(".rhythm-panel .progress-ring");
  await ring.scrollIntoViewIfNeeded();
  const box = (await ring.boundingBox())!;
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  const detail = page.getByRole("dialog", { name: "今天的节奏" });
  await expect(detail).toBeVisible();
  await expect(detail).toContainText("今日预计投入 2 小时 45 分钟");
  await expect(detail.getByRole("listitem")).toHaveCount(3);
  await detail.getByRole("button", { name: /已完成/ }).tap();
  await expect(detail.getByRole("listitem")).toHaveText(/背 30 个单词/);
  await detail.getByRole("button", { name: /15 分钟内/ }).tap();
  await expect(detail).toContainText("预计共需 15 分钟");
  await expect(detail.getByRole("listitem")).toHaveCount(1);
  await page.screenshot({ path: info.outputPath("rhythm.png") });
  await detail.getByRole("button", { name: "专注于 整理工作空间" }).tap();
  await expect(detail).toHaveCount(0);
  await expect(page.locator(".focus-zen")).toContainText("整理工作空间");
});

test("小花有独立的闲置动作，盆栽轮换回应，减少动效不影响交互", async ({
  page,
}) => {
  await prepare(page);
  const flower = page.locator(".coach-float");
  await expect(flower.locator(".flower-head")).toHaveCSS(
    "animation-name",
    "flower-look",
  );
  await expect(flower.locator(".flower-visitor")).toHaveCSS(
    "animation-name",
    "flower-visit",
  );
  const plant = page.locator(".plant-trigger");
  const tip = page.getByRole("tooltip");
  await plant.tap();
  await expect(tip).toBeVisible();
  const first = await tip.textContent();
  await expect(page.locator(".plant-placement")).toHaveAttribute(
    "data-reaction",
    "water",
  );
  await plant.tap();
  await expect(tip).toBeHidden();
  await plant.tap();
  await expect(tip).not.toHaveText(first!);
  await expect(page.locator(".plant-placement")).toHaveAttribute(
    "data-reaction",
    "sparkle",
  );
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(flower.locator(".flower-head")).toHaveCSS(
    "animation-name",
    "none",
  );
  await plant.tap();
  await expect(tip).toBeVisible();
  await expect(page.locator(".plant-particles i").first()).toHaveCSS(
    "animation-name",
    "none",
  );
  await flower.tap();
  await expect(page.getByRole("dialog", { name: "AI 执行教练" })).toBeVisible();
});

test("足迹按时段查看专注和完成记录，切换日期后回到全天", async ({
  page,
}, info) => {
  await prepare(page);
  await nav(page, "每日复盘").tap();
  const summary = page.locator(".journal-summary");
  const metrics = summary.locator(".journal-metrics");
  await expect(metrics).toContainText("30 分钟");
  await summary.getByRole("button", { name: "上午" }).tap();
  await expect(metrics).toContainText("0 次");
  await expect(metrics).toContainText("20 分钟");
  await summary.getByRole("button", { name: "下午" }).tap();
  await expect(metrics).toContainText("1 次");
  await expect(metrics).toContainText("10 分钟");
  await summary.screenshot({ path: info.outputPath("journal.png") });
  await summary.getByRole("button", { name: "晚上" }).tap();
  await expect(metrics).toContainText("0 分钟");
  await summary.getByRole("button", { name: "生成今日足迹卡" }).tap();
  await expect(page.getByRole("dialog", { name: "足迹卡预览" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "前一天复盘" }).tap();
  await expect(summary.getByRole("button", { name: "全天" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(metrics).toContainText("0 次");
});

test("照片仅本机保存，任务和日历共享，关闭入口不丢图，移除不改任务", async ({
  page,
}, info) => {
  await prepare(page);
  const workspace = () =>
    page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);
  const original = await workspace();
  const add = page.getByRole("button", { name: "为 考试日程 添加照片" });
  const view = page.getByRole("button", { name: "查看 考试日程 的照片" });
  const preview = page.getByRole("dialog", { name: "任务照片" });
  await choosePhoto(page, add);
  await expect(view.locator("img")).toBeVisible();
  await expect(
    page
      .locator(".task-row")
      .filter({ hasText: title })
      .locator(".task-photo + .priority"),
  ).toBeVisible();
  await expect.poll(workspace).toBe(original);
  await page.reload();
  await view.tap();
  const img = preview.locator("img");
  await expect
    .poll(() => img.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBe(1920);
  await preview.getByRole("button", { name: "放大照片" }).tap();
  await expect(preview.getByRole("button", { name: "缩小照片" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(view).toBeFocused();
  await page.screenshot({ path: info.outputPath("today.png"), fullPage: true });
  await nav(page, "计划日历").tap();
  const segment = page.locator(".mobile-segment").filter({ hasText: title });
  await expect(segment).toBeVisible();
  await expect(page.locator(".mobile-segment + .calendar-photo")).toHaveCount(
    1,
  );
  await view.tap();
  await expect(preview).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await choosePhoto(
    page,
    preview.getByRole("button", { name: "更换照片" }),
    "#70452b",
  );
  await expect(preview).toHaveCount(0);
  await segment.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("calendar.png") });
  await segment.tap();
  await expect(
    page.getByRole("button", { name: "取消时段，保留任务" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await settings(page);
  const calendarSwitch = page.getByRole("checkbox", {
    name: "在日历中显示照片",
  });
  await calendarSwitch.uncheck();
  await page.reload();
  await expect(view).toBeVisible();
  await nav(page, "计划日历").tap();
  await expect(segment).toBeVisible();
  await expect(view).toHaveCount(0);
  await settings(page);
  await calendarSwitch.check();
  const mainSwitch = page.getByRole("checkbox", {
    name: "显示任务照片和添加入口",
  });
  await mainSwitch.uncheck();
  await nav(page, "我的一天").tap();
  await expect(page.locator(".task-photo")).toHaveCount(0);
  await settings(page);
  await mainSwitch.check();
  await nav(page, "计划日历").tap();
  await view.tap();
  await preview.getByRole("button", { name: "移除照片" }).tap();
  await preview.getByRole("button", { name: "取消" }).tap();
  await expect(img).toBeVisible();
  await preview.getByRole("button", { name: "移除照片" }).tap();
  await preview.getByRole("button", { name: "确认移除" }).tap();
  await expect(view).toHaveCount(0);
  await expect(segment).toHaveText(/考试日程/);
  await nav(page, "我的一天").tap();
  await expect(add).toBeVisible();
  expect(await workspace()).toBe(original);
});

test("深色窄屏短时段保留拖动手柄，损坏的照片不能覆盖原图", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.emulateMedia({ colorScheme: "dark" });
  await prepare(page);
  const row = page
    .locator(".task-row")
    .filter({ hasText: "整理参考资料与笔记链接" });
  await choosePhoto(page, row.locator(".task-photo"));
  await row.locator(".task-photo:has(img)").tap();
  const preview = page.getByRole("dialog", { name: "任务照片" });
  const chooser = page.waitForEvent("filechooser");
  await preview.getByRole("button", { name: "更换照片" }).tap();
  await (
    await chooser
  ).setFiles({
    name: "bad.png",
    mimeType: "image/png",
    buffer: Buffer.from("not-png"),
  });
  await expect(preview.getByRole("alert")).toContainText("无法读取");
  await expect(preview.locator("img")).toBeVisible();
  await page.keyboard.press("Escape");
  await nav(page, "计划日历").tap();
  const button = page.locator(
    ".mobile-segment.event-compact + .calendar-photo",
  );
  await button.scrollIntoViewIfNeeded();
  const photo = (await button.boundingBox())!;
  const grip = (await page
    .locator(".event-compact .mobile-resize")
    .boundingBox())!;
  expect(photo.x + photo.width).toBeLessThanOrEqual(grip.x);
  await expect(page.locator(".mobile-segment.event-compact")).toContainText(
    "15:00–15:30",
  );
  await page.screenshot({ path: info.outputPath("narrow.png") });
  await button.tap();
  await expect(preview.locator("img")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
});

test("带照片的时间块可移动、拉伸和拖回待安排，切到日程仍可查看同一张图", async ({
  page,
}) => {
  await prepare(page);
  const task = page.locator(".task-row").filter({ hasText: title });
  await choosePhoto(page, task.locator(".task-photo"));
  await expect(task.locator("img")).toBeVisible();
  await nav(page, "计划日历").tap();
  const block = page.locator(".mobile-segment").filter({ hasText: title });
  const preview = page.getByRole("button", { name: "查看 考试日程 的照片" });
  const touch = await page.context().newCDPSession(page);
  const move = async (source: Locator, dy: number, target?: Locator) => {
    await source.scrollIntoViewIfNeeded();
    const box = (await source.boundingBox())!;
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    const to = target ? (await target.boundingBox())! : null;
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y }],
    });
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [
        to
          ? { x: to.x + to.width / 2, y: to.y + to.height / 2 }
          : { x, y: y + dy },
      ],
    });
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
  };
  await move(block, 16);
  await expect(block).toContainText("16:45–18:45");
  await preview.tap();
  await expect(page.locator(".photo-preview img")).toBeVisible();
  await page.keyboard.press("Escape");
  await move(block.locator(".mobile-resize"), -16);
  await expect(block).toContainText("16:45–18:30");
  await expect(preview).toBeVisible();
  await move(block, 0, page.locator(".mobile-rail h2"));
  await expect(block).toHaveCount(0);
  await expect(preview).toHaveCount(0);
  const agenda = page.getByRole("button", { name: "日程", exact: true });
  await agenda.tap();
  await expect(agenda).toHaveAttribute("aria-pressed", "true");
  await preview.tap();
  await expect(page.locator(".photo-preview img")).toBeVisible();
  await page.keyboard.press("Escape");
  await nav(page, "我的一天").tap();
  await expect(task.locator(".task-photo img")).toBeVisible();
});

test("本机照片存储不可用时仍可勾选任务", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "indexedDB", {
      get() {
        throw new DOMException("Blocked", "SecurityError");
      },
    });
  });
  await prepare(page);
  const task = page.locator(".task-row").filter({ hasText: title });
  await task.locator(".task-photo").tap();
  await expect(
    page.getByRole("dialog", { name: "任务照片" }).getByRole("alert"),
  ).toContainText("无法访问本机照片");
  await page.keyboard.press("Escape");
  await task.locator(".task-check").tap();
  await expect(task).toHaveClass(/is-done/);
});

test("删除任务前说明照片保留，已删除任务的照片仍能从本机单独移除", async ({
  page,
  context,
}) => {
  await prepare(page);
  const row = page.locator(".task-row").filter({ hasText: title });
  const viewer = await context.newPage();
  await viewer.clock.setFixedTime(clock);
  await viewer.goto("/");
  const mirrored = viewer.locator(".task-row").filter({ hasText: title });
  await expect(mirrored.locator(".task-photo")).toBeEnabled();
  await choosePhoto(page, row.locator(".task-photo"));
  await expect(mirrored.locator(".task-photo img")).toBeVisible();
  await viewer.close();
  await row.locator(".task-main").tap();
  await page.getByRole("button", { name: "删除任务", exact: true }).tap();
  const confirm = page.getByRole("dialog", { name: "删除这项任务？" });
  await expect(confirm).toContainText("照片仍保存在此浏览器");
  await confirm.getByRole("button", { name: "确认删除" }).tap();
  await expect(row).toHaveCount(0);
  await page.reload();
  await settings(page);
  const photos = page.locator(".photo-settings");
  await photos.locator("summary").tap();
  await photos.locator(".task-photo").tap();
  await expect(page.locator(".photo-preview img")).toBeVisible();
  await page.getByRole("button", { name: "移除照片" }).tap();
  await page.getByRole("button", { name: "确认移除" }).tap();
  await expect(photos.locator("summary")).toHaveCount(0);
});

test.describe("桌面照片与盆栽", () => {
  test.use({
    viewport: { width: 1280, height: 800 },
    hasTouch: false,
    isMobile: false,
  });
  test("悬停显示不同回应，周历可打开短时段照片，设置可独立管理", async ({
    page,
  }, info) => {
    await prepare(page);
    const plant = page.locator(".plant-trigger");
    await plant.hover();
    const tip = page.getByRole("tooltip");
    await expect(tip).toBeVisible();
    const initial = await tip.textContent();
    await page.mouse.move(0, 0);
    await plant.hover();
    await expect(tip).not.toHaveText(initial!);
    const row = page
      .locator(".task-row")
      .filter({ hasText: "整理参考资料与笔记链接" });
    await choosePhoto(page, row.locator(".task-photo"));
    await expect(row.locator("img")).toBeVisible();
    await page.getByRole("button", { name: "计划日历", exact: true }).click();
    const slot = page
      .locator(".calendar-event.event-compact")
      .filter({ hasText: "整理参考资料与笔记链接" });
    await expect(slot.locator(".calendar-photo")).toBeVisible();
    await slot.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("desktop.png") });
    await slot.locator(".calendar-photo").click();
    await expect(page.locator(".photo-preview img")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "个人设置", exact: true }).click();
    const photos = page.locator(".photo-settings");
    await photos.locator("summary").click();
    await photos.locator(".task-photo").click();
    await expect(page.locator(".photo-preview img")).toBeVisible();
    await page.getByRole("button", { name: "移除照片" }).click();
    await page.getByRole("button", { name: "确认移除" }).click();
    await expect(photos.locator("summary")).toHaveCount(0);
    await page.reload();
    await expect(row.locator(".task-photo svg")).toBeVisible();
  });
});
