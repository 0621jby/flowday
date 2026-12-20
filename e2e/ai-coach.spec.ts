import { test, expect } from "@playwright/test";
import { localDate } from "../src/modules/core/model";
import { addDays } from "../src/modules/planning/calendar";

test("Mock goal breakdown is preview-only until explicit confirmation, then persists", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "AI 教练", exact: true }).click();
  await page
    .getByRole("dialog", { name: "AI 执行教练" })
    .getByRole("button", { name: "目标拆解", exact: true })
    .click();
  await expect(
    page.getByText("Mock 演示 · 未连接真实 AI", { exact: true }),
  ).toBeVisible();
  await page
    .getByLabel("给 AI 的情况说明")
    .fill("两个月学会 Python 并完成 Web 项目，每天45分钟，目前零基础。");
  const before = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("flowday.workspace.v1")!),
  );
  await page
    .getByRole("button", { name: "生成建议与预览", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "预计影响", exact: true }),
  ).toBeVisible();
  const unconfirmed = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("flowday.workspace.v1")!),
  );
  expect(unconfirmed).toEqual(before);
  const stage = page.locator(".ai-stage").first();
  const slots = page
    .locator(".ai-stage")
    .getByRole("checkbox", { name: "加入日历" });
  await expect(slots.nth(1)).toBeChecked();
  await expect(slots.nth(2)).toBeChecked();
  await slots.nth(2).uncheck();
  await stage.getByRole("checkbox", { name: "加入日历" }).first().check();
  const appointmentDate = addDays(localDate(), 2);
  await stage.getByLabel("日期", { exact: true }).fill(appointmentDate);
  await stage.getByLabel("开始时间", { exact: true }).fill("10:15");
  await stage.getByLabel("结束时间", { exact: true }).fill("10:45");
  await page
    .getByRole("button", { name: "确认执行此方案", exact: true })
    .click();
  await expect(
    page.getByText("建议已确认并保存，可回到任务或计划中查看。", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "确认执行此方案", exact: true }),
  ).toHaveCount(0);
  await page.reload();
  const after = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("flowday.workspace.v1")!),
  );
  expect(after.goals.length).toBe(before.goals.length + 1);
  expect(after.tasks.length).toBe(before.tasks.length + 3);
  expect(after.blocks).toHaveLength(2);
  expect(after.blocks).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        taskId: after.tasks.at(-3).id,
        date: appointmentDate,
        start: 615,
        end: 645,
      }),
      expect.objectContaining({
        taskId: after.tasks.at(-2).id,
        date: addDays(localDate(), 1),
      }),
    ]),
  );
});

test("task details offer contextual help, retain rule fallback, and preserve original task", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "所有任务", exact: true })
    .first()
    .click();
  await page.getByText("梳理个人项目的核心功能", { exact: true }).click();
  await page
    .getByText("AI 帮我推进这项任务（基于已保存的内容）", { exact: true })
    .click();
  await page
    .getByLabel("给 AI 的情况说明")
    .fill("任务太复杂，不知道如何开始，只有15分钟。");
  await page
    .getByRole("button", { name: "生成建议与预览", exact: true })
    .click();
  await expect(
    page.getByText("原任务保持不变；新增小行动不代表原任务已经完成。", {
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "确认执行此方案", exact: true })
    .click();
  await expect(
    page.getByText("建议已确认并保存，可回到任务或计划中查看。", {
      exact: true,
    }),
  ).toBeVisible();
  const result = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("flowday.workspace.v1")!),
  );
  expect(result.tasks).toHaveLength(5);
  expect(result.tasks.find((t: { id: string }) => t.id === "t1").status).toBe(
    "todo",
  );
});

test("existing goal decomposition attaches to that goal, and profile stays read-only", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "我的目标", exact: true })
    .first()
    .click();
  await page
    .getByRole("button", {
      name: "AI 拆解目标 做出我的第一个 Web 项目",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: "生成建议与预览", exact: true })
    .click();
  await page
    .getByRole("button", { name: "确认执行此方案", exact: true })
    .click();
  await expect(
    page.getByText("建议已确认并保存，可回到任务或计划中查看。", {
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "关闭", exact: true }).click();
  const before = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("flowday.workspace.v1")!),
  );
  expect(before.goals).toHaveLength(2);
  expect(
    before.tasks.filter((t: { goalId: string }) => t.goalId === "g1"),
  ).toHaveLength(5);
  await page
    .getByRole("navigation", { name: "主导航" })
    .getByRole("button", { name: /^我的一天/ })
    .click();
  await page.getByRole("button", { name: "AI 教练", exact: true }).click();
  await page
    .getByRole("dialog", { name: "AI 执行教练" })
    .getByRole("button", { name: "执行画像", exact: true })
    .click();
  await page
    .getByRole("button", { name: "生成建议与预览", exact: true })
    .click();
  await expect(
    page.getByText("仅提供分析，不修改任务或计划。", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/完成且含专注记录的样本少于5项/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "确认执行此方案", exact: true }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem("flowday.workspace.v1")!),
    ),
  ).toEqual(before);
});
