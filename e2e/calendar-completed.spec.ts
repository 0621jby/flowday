import { expect, test } from "@playwright/test";
import { seedState } from "../src/modules/core/model";

test.use({
  viewport: { width: 610, height: 686 },
  timezoneId: "Asia/Shanghai",
});

test("completed history stays off the default task view and appears on the completion day", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-12-13T09:00:00+08:00"));
  const state = seedState();
  for (const task of state.tasks.slice(0, 3)) {
    task.date = "2026-12-10";
    task.status = "done";
    task.completedAt = "2026-12-11T03:00:00Z";
  }
  await page.addInitScript(
    (seed) =>
      localStorage.setItem("flowday.workspace.v1", JSON.stringify(seed)),
    state,
  );
  await page.goto("/try");
  await page.getByRole("button", { name: "所有任务", exact: true }).click();
  await expect(page.locator(".task-row.is-done")).toHaveCount(0);
  await page.getByRole("button", { name: "已完成", exact: true }).click();
  await expect(page.locator(".task-row.is-done")).toHaveCount(3);
  await page.getByRole("button", { name: "计划日历", exact: true }).click();
  await page.getByRole("button", { name: "2026-12-11，3 项任务" }).click();
  const completed = page.getByRole("region", { name: "当天已完成" });
  await expect(completed.getByRole("button")).toHaveCount(3);
  await completed.getByRole("button", { name: state.tasks[0].title }).click();
  await page.getByRole("button", { name: "从今天起设为每日行动" }).click();
  await expect(page.getByLabel("重复方式")).toHaveValue("daily");
  await page.getByRole("button", { name: "添加任务", exact: true }).click();
  await page.getByRole("button", { name: "我的一天" }).click();
  await expect(
    page.getByRole("button", {
      name: `完成 ${state.tasks[0].title}`,
      exact: true,
    }),
  ).toBeVisible();
});
