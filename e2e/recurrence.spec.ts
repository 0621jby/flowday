import { expect, test } from "@playwright/test";
import { seedState } from "../src/modules/core/model";

test.use({ timezoneId: "Asia/Shanghai" });

test("repeated quick entry keeps each day's result and excludes yesterday's skip from overdue items", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-12-10T10:00:00+08:00"));
  const state = seedState();
  state.goals[0].title = "英语";
  state.tasks = [];
  await page.addInitScript((seed) => {
    if (!localStorage.getItem("flowday.workspace.v1"))
      localStorage.setItem("flowday.workspace.v1", JSON.stringify(seed));
  }, state);
  await page.goto("/try");
  const quick = page.getByRole("textbox", { name: "快速添加任务" });
  await quick.fill("每天 背单词 45分钟 #英语");
  await expect(page.getByRole("button", { name: "忽略 每天" })).toBeVisible();
  await quick.press("Enter");
  await page.getByRole("button", { name: "开始 背单词", exact: true }).click();
  await page.getByRole("button", { name: "完成本次打卡", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "重新打开 背单词", exact: true }),
  ).toBeVisible();
  await page.clock.setFixedTime(new Date("2026-12-11T10:00:00+08:00"));
  await page.reload();
  await page.locator(".task-main").getByText("背单词", { exact: true }).click();
  await page.getByRole("button", { name: "跳过本次", exact: true }).click();
  await expect(
    page.locator(".task-main").getByText("背单词", { exact: true }),
  ).toHaveCount(0);
  await page.clock.setFixedTime(new Date("2026-12-12T10:00:00+08:00"));
  await page.reload();
  await expect(
    page.getByRole("button", { name: "完成 背单词", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".overdue-tasks")).toHaveCount(0);
  expect(
    await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("flowday.workspace.v1")!).tasks.filter(
          (task: { execution?: { occurrence?: unknown } }) =>
            task.execution?.occurrence,
        ).length,
    ),
  ).toBe(2);
});
