import { test, expect } from "@playwright/test";
import { seedState } from "../src/modules/core/model";

test("explicit coach instructions reserve time and edit or delete only after confirmation", async ({
  page,
}) => {
  const state = seedState();
  state.settings.aiEnabled = false;
  await page.addInitScript((seed) => {
    if (!localStorage.getItem("flowday.workspace.v1"))
      localStorage.setItem("flowday.workspace.v1", JSON.stringify(seed));
  }, state);
  await page.goto("/");
  await page.getByRole("button", { name: "AI 教练", exact: true }).click();
  await page
    .getByRole("dialog", { name: "AI 执行教练" })
    .getByRole("button", { name: "调整计划", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "AI 执行教练" });
  const describe = dialog.getByLabel("给 AI 的情况说明");
  const read = () =>
    page.evaluate(() =>
      JSON.parse(localStorage.getItem("flowday.workspace.v1")!),
    );
  async function preview(text: string) {
    await describe.fill(text);
    await dialog
      .getByRole("button", { name: "生成建议与预览", exact: true })
      .click();
    await expect(
      dialog.getByRole("heading", { name: "预计影响", exact: true }),
    ).toBeVisible();
  }
  async function confirm(label = "确认执行此方案") {
    await dialog.getByRole("button", { name: label, exact: true }).click();
    await expect(
      dialog.getByText("建议已确认并保存，可回到任务或计划中查看。", {
        exact: true,
      }),
    ).toBeVisible();
  }
  await preview("增加会议，明天 17:00–18:00");
  await expect(dialog.getByText(/预约：.*17:00–18:00/)).toBeVisible();
  expect((await read()).blocks).toEqual([]);
  await confirm();
  expect((await read()).blocks[0]).toMatchObject({ start: 1020, end: 1080 });
  await preview("把会议改名为项目周会");
  await confirm();
  expect((await read()).tasks.at(-1).title).toBe("项目周会");
  await preview("删除项目周会");
  expect((await read()).tasks).toHaveLength(5);
  await confirm("确认删除任务");
  const after = await read();
  expect(after.tasks).toHaveLength(4);
  expect(after.blocks).toEqual([]);
});

test("AI plan preview preserves confirmed blocks and only defers low-priority work on confirmation", async ({
  page,
}) => {
  const state = seedState();
  state.blocks = [
    {
      taskId: "t1",
      date: state.tasks[0].date,
      start: 570,
      end: 660,
      locked: true,
    },
  ];
  await page.addInitScript((s) => {
    if (!localStorage.getItem("flowday.workspace.v1"))
      localStorage.setItem("flowday.workspace.v1", JSON.stringify(s));
  }, state);
  await page.goto("/");
  await page.getByRole("button", { name: "AI 教练", exact: true }).click();
  await page
    .getByRole("dialog", { name: "AI 执行教练" })
    .getByRole("button", { name: "调整计划", exact: true })
    .click();
  await page
    .getByLabel("给 AI 的情况说明")
    .fill("今天任务太多，请降低今天的任务负荷。");
  await page
    .getByRole("button", { name: "生成建议与预览", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "预计影响", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem("flowday.workspace.v1")!),
    ),
  ).toEqual(state);
  await page
    .getByRole("button", { name: "确认执行此方案", exact: true })
    .click();
  await expect(
    page.getByText("建议已确认并保存，可回到任务或计划中查看。", {
      exact: true,
    }),
  ).toBeVisible();
  const after = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("flowday.workspace.v1")!),
  );
  expect(
    after.blocks.find((b: { taskId: string }) => b.taskId === "t1"),
  ).toEqual(state.blocks[0]);
  expect(after.tasks.find((t: { id: string }) => t.id === "t4").date).not.toBe(
    state.tasks[3].date,
  );
  expect(after.tasks).toHaveLength(4);
});
