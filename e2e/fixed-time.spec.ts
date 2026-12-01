import { expect, test } from "@playwright/test";
import { seedState } from "../src/modules/core/model";

test.use({
  viewport: { width: 390, height: 740 },
  hasTouch: true,
  isMobile: true,
  timezoneId: "Asia/Shanghai",
});

test("edit daily and multi-date fixed schedules and see their occurrences in the calendar", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-12-01T08:00:00+08:00"));
  const state = seedState();
  await page.addInitScript((seed) => {
    if (!localStorage.getItem("flowday.workspace.v1"))
      localStorage.setItem("flowday.workspace.v1", JSON.stringify(seed));
  }, state);
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "移动导航" });
  await page.getByRole("button", { name: "打开账户菜单" }).tap();
  await page.getByRole("button", { name: "基础设置", exact: true }).tap();
  await page.getByText("临时可用时间和固定日程", { exact: true }).tap();
  const fixed = page.getByRole("region", { name: "固定日程", exact: true });
  await fixed.getByRole("button", { name: "添加固定日程" }).tap();
  await fixed.getByLabel("固定日程名称").fill("每天午休");
  await fixed.getByLabel("生效方式").selectOption("daily");
  await fixed.getByLabel("固定开始").fill("12:00");
  await fixed.getByLabel("固定结束").fill("13:00");
  await fixed.getByRole("button", { name: "保存日程" }).tap();
  await expect(fixed.getByText("12:00–13:00 · 每天 · 长期")).toBeVisible();
  await fixed.getByRole("button", { name: "编辑固定日程 每天午休" }).tap();
  await fixed.getByLabel("固定开始").fill("12:30");
  await fixed.getByRole("button", { name: "保存日程" }).tap();
  await expect(fixed.getByText("12:30–13:00 · 每天 · 长期")).toBeVisible();

  await fixed.getByRole("button", { name: "添加固定日程" }).tap();
  await fixed.getByLabel("固定日程名称").fill("两天英语课");
  await fixed.getByLabel("生效方式").selectOption("dates");
  await fixed.getByLabel("固定开始").fill("10:00");
  await fixed.getByLabel("固定结束").fill("11:00");
  await fixed.getByLabel("选择固定日期").fill("2026-12-03");
  await fixed.getByRole("button", { name: "添加日期" }).tap();
  await fixed.getByRole("button", { name: "保存日程" }).tap();
  await expect(fixed.getByText("10:00–11:00 · 2 个日期")).toBeVisible();

  await page.reload();
  await nav.getByRole("button", { name: "计划日历" }).tap();
  const day = (date: string) =>
    page
      .getByRole("group", { name: "选择本周日期" })
      .getByRole("button", { name: new RegExp(date) });
  const lunch = page.locator(".calendar-fixed").filter({ hasText: "每天午休" });
  const lesson = page
    .locator(".calendar-fixed")
    .filter({ hasText: "两天英语课" });
  await expect(lunch).toHaveCount(1);
  await expect(lesson).toHaveCount(1);
  await day("2026-12-02").tap();
  await expect(lunch).toHaveCount(1);
  await expect(lesson).toHaveCount(0);
  await day("2026-12-03").tap();
  await expect(lesson).toHaveCount(1);
  await page.getByRole("button", { name: "下一周" }).tap();
  await expect(lunch).toContainText("每天午休");
  await expect(lesson).toHaveCount(0);
});
