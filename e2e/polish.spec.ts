import { expect, test, type Page } from "@playwright/test";
import { seedState } from "../src/modules/core/model";

test.use({ timezoneId: "Asia/Shanghai" });

async function prepare(page: Page) {
  const now = new Date("2026-12-10T10:00:00+08:00");
  await page.clock.setFixedTime(now);
  const state = seedState(new Date(2026, 11, 10, 10));
  state.tasks.forEach((task) => {
    task.date = "2026-12-10";
  });
  state.events = [
    {
      id: "long-focus",
      taskId: state.tasks[0].id,
      type: "focus",
      at: "2026-12-10T01:00:00Z",
      seconds: 8716 * 60,
    },
    {
      id: "long-focus-previous",
      taskId: state.tasks[0].id,
      type: "focus",
      at: "2026-12-09T01:00:00Z",
      seconds: 8717 * 60,
    },
  ];
  await page.addInitScript((local) => {
    if (!localStorage.getItem("flowday.workspace.v1"))
      localStorage.setItem("flowday.workspace.v1", JSON.stringify(local));
  }, state);
}

test("coach is themed and narrow sidebar and long focus durations keep whole word groups", async ({
  page,
}) => {
  await prepare(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  const coach = page.locator(".coach-card");
  const background = () =>
    coach.evaluate((card) => getComputedStyle(card).backgroundImage);
  await expect.poll(background).toContain("rgb(243, 245, 235)");
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  await expect.poll(background).toContain("rgb(37, 55, 44)");
  await page.addStyleTag({
    content: ".sidebar{padding-bottom:240px;scrollbar-gutter:stable}",
  });
  await expect(page.locator(".quick-add")).toHaveCSS("white-space", "nowrap");
  expect(
    await page
      .locator(".quick-add")
      .evaluate((button) => button.scrollWidth <= button.clientWidth),
  ).toBe(true);
  await page.setViewportSize({ width: 375, height: 812 });
  const focus = page.locator(".rhythm-stats [title='8716 分钟']");
  await expect(focus).toHaveText("145 小时 16 分钟");
  await expect(focus.getByText("16 分钟", { exact: true })).toHaveCSS(
    "white-space",
    "nowrap",
  );
  await page.getByRole("button", { name: "每日复盘", exact: true }).click();
  await page.getByRole("button", { name: "前一天复盘" }).click();
  const journal = page.locator(".journal-summary [title='8717 分钟']");
  await expect(journal).toHaveText("145 小时 17 分钟");
  expect(
    await journal
      .getByText("17 分钟", { exact: true })
      .evaluate((unit) => unit.getClientRects().length),
  ).toBe(1);
});

test("footprint covers the sticky toolbar in both themes and restores focus", async ({
  page,
}) => {
  await prepare(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/try");
  await page.getByRole("button", { name: "每日复盘", exact: true }).click();
  const trigger = page.getByRole("button", { name: "生成今日足迹卡" });
  const dialog = page.getByRole("dialog", { name: "足迹卡预览" });
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await trigger.click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "关闭" })).toBeFocused();
    expect(
      await page.evaluate(() => {
        const sticky = document
          .querySelector(".journal-navigation")!
          .getBoundingClientRect();
        const hit = document.elementFromPoint(
          sticky.left + sticky.width / 2,
          sticky.top + sticky.height / 2,
        );
        const overlay = hit?.closest(".modal-backdrop");
        return overlay?.parentElement === document.body;
      }),
    ).toBe(true);
    if (theme === "light") await page.keyboard.press("Escape");
    else await page.mouse.click(2, 2);
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  }
});

test("plant status is available by hovering and tapping without covering the focus button", async ({
  page,
  browser,
}) => {
  await prepare(page);
  await page.goto("/");
  const trigger = page.getByRole("button", { name: "查看节奏盆栽状态" });
  await trigger.hover();
  await expect(page.getByRole("tooltip")).toContainText("小盆栽开花了");
  const mobile = await browser.newPage({
    viewport: { width: 375, height: 812 },
    hasTouch: true,
    isMobile: true,
    colorScheme: "dark",
    timezoneId: "Asia/Shanghai",
  });
  try {
    await prepare(mobile);
    await mobile.goto(new URL("/", page.url()).href);
    const plant = mobile.getByRole("button", { name: "查看节奏盆栽状态" });
    await plant.tap();
    await expect(mobile.getByRole("tooltip")).toBeVisible();
    await plant.tap();
    await expect(mobile.getByRole("tooltip")).toBeHidden();
    await mobile.getByRole("button", { name: "开始专注", exact: true }).tap();
    await expect(
      mobile.getByRole("dialog", { name: "此刻，只做这一件事" }),
    ).toBeVisible();
  } finally {
    await mobile.close();
  }
});
