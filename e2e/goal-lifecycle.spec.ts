import { expect, test } from "@playwright/test";
import { seedState, type AppState } from "../src/modules/core/model";
import { STORAGE_KEY } from "../src/modules/core/repository";

test.use({ timezoneId: "Asia/Shanghai" });

test("goal progress and lifecycle stay separate from completing and repeating an action", async ({
  page,
}) => {
  const now = new Date("2026-12-10T10:00:00+08:00");
  const today = "2026-12-10";
  await page.clock.setFixedTime(now);
  const state = seedState();
  state.goals[0].title = "通过英语考试";
  state.goals[0].targetDate = "2026-12-09";
  state.tasks = state.tasks
    .slice(0, 1)
    .map((task) => ({ ...task, date: today, title: "做练习题" }));
  await page.addInitScript(
    ({ key, seed }) => {
      if (!localStorage.getItem(key))
        localStorage.setItem(key, JSON.stringify(seed));
    },
    { key: STORAGE_KEY, seed: state },
  );
  const stored = (): Promise<AppState> =>
    page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), STORAGE_KEY);
  await page.goto("/try");
  const nav = page.getByRole("navigation", { name: "主导航" });
  const goals = nav.getByRole("button", { name: "我的目标", exact: true });
  const card = page.locator(".goal-card").filter({
    has: page.getByRole("heading", { name: "通过英语考试", exact: true }),
  });
  await goals.click();
  await expect(card).toContainText("已到期");
  await card.getByRole("button", { name: "为 通过英语考试 添加行动" }).click();
  let dialog = page.getByRole("dialog", { name: "添加一件想做的事" });
  await expect(dialog.getByLabel("关联目标")).toHaveValue(state.goals[0].id);
  await dialog.getByLabel("想做什么？").fill("整理考试资料");
  await dialog.getByRole("button", { name: "添加任务" }).click();
  await expect(card).toContainText("0 / 2");
  await card.getByRole("button", { name: "查看目标 通过英语考试" }).click();
  await page
    .getByRole("button", { name: "完成 做练习题", exact: true })
    .click();
  await goals.click();
  await expect(card).toContainText("进行中");
  await expect(card).toContainText("1 / 2");
  await card.getByRole("button", { name: "查看目标 通过英语考试" }).click();
  await page
    .getByRole("button", { name: /做练习题/ })
    .filter({ hasText: "做练习题" })
    .click();
  await page.getByRole("button", { name: "再安排一次", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "添加一件想做的事" });
  await expect(dialog.getByLabel("想做什么？")).toHaveValue("做练习题");
  await dialog.getByLabel("安排日期").fill("2026-12-11");
  await dialog.getByRole("button", { name: "添加任务" }).click();
  await expect
    .poll(async () =>
      (await stored()).tasks
        .filter((task) => task.title === "做练习题")
        .map((task) => [task.status, task.date]),
    )
    .toEqual([
      ["done", today],
      ["todo", "2026-12-11"],
    ]);
  await goals.click();
  await card.getByRole("button", { name: "编辑目标 通过英语考试" }).click();
  await page.getByLabel("目标状态").selectOption("completed");
  await page.getByRole("button", { name: "保存目标修改" }).click();
  await expect(card).toBeHidden();
  await page.reload();
  await goals.click();
  await page.getByText("已完成或结束的目标（1）", { exact: true }).click();
  await expect(card).toContainText("已完成");
  await expect(card).toContainText("1 / 3");
  expect((await stored()).tasks).toHaveLength(3);
  await card.getByRole("button", { name: "编辑目标 通过英语考试" }).click();
  await page.getByLabel("目标状态").selectOption("active");
  await page.getByRole("button", { name: "保存目标修改" }).click();
  await expect(card).toContainText("进行中");
});
