import { expect, test, type Page } from "@playwright/test";
import { type AppState, localDate } from "../src/modules/core/model";
import { STORAGE_KEY } from "../src/modules/core/repository";
import { addDays } from "../src/modules/planning/calendar";
import type { CoachInput } from "../src/modules/coach/schema";

const saved = (page: Page): Promise<AppState> =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), STORAGE_KEY);
const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "AI 执行教练" });
const launch = (page: Page) =>
  page.getByRole("button", { name: "AI 教练", exact: true });

function recordQuestions(page: Page) {
  const questions: CoachInput[] = [];
  page.on("request", (request) => {
    if (
      new URL(request.url()).pathname === "/api/coach" &&
      request.method() === "POST"
    )
      questions.push(request.postDataJSON().input);
  });
  return questions;
}

test("小花可隐藏，问答按时间展开，离开教练再回来仍能继续且不自动写任务", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.emulateMedia({ colorScheme: "dark" });
  const questions = recordQuestions(page);
  await page.goto("/");
  const account = page.getByRole("button", { name: "打开账户菜单" });
  await account.click();
  await page.getByRole("button", { name: "收起教练小花" }).click();
  await expect(launch(page)).toBeHidden();
  await page.reload();
  await expect(account).toBeVisible();
  await expect(launch(page)).toBeHidden();
  await account.click();
  await page.getByRole("button", { name: "打开 AI 教练" }).click();
  const panel = dialog(page);
  const before = await saved(page);
  await panel.getByRole("button", { name: "今天先做哪件事？" }).click();
  const editor = panel.getByLabel("给 AI 的情况说明");
  await expect(editor).toHaveValue("今天先做哪件事？");
  expect(questions).toHaveLength(0);
  await editor.press("Control+Enter");
  await expect(panel.getByRole("button", { name: "复制建议" })).toBeVisible();
  expect(questions[0].history).toBeUndefined();
  const thread = panel.getByRole("log", { name: "本次对话" });
  const messages = thread.getByRole("article", { name: "我" });
  await panel.getByRole("button", { name: "只有 5 分钟呢？" }).click();
  await panel.getByRole("button", { name: "发送", exact: true }).click();
  await expect(messages).toHaveText(["今天先做哪件事？", "只有 5 分钟呢？"]);
  await expect(
    panel.getByRole("button", { name: "只有 5 分钟呢？" }),
  ).toHaveCount(0);
  expect(questions[1].history).toMatchObject([
    {
      question: questions[0].text,
      answer: expect.stringContaining("演示范围"),
    },
  ]);
  await editor.fill("第三次追问，请再具体一点");
  await panel.getByRole("button", { name: "发送", exact: true }).click();
  await expect(thread.getByRole("article", { name: "教练" })).toHaveCount(3);
  await expect(messages.last()).toContainText("第三次追问");
  expect(questions[2].history?.map((turn) => turn.question)).toEqual([
    questions[0].text,
    questions[1].text,
  ]);
  await panel.getByRole("button", { name: "用建议整理清单" }).click();
  await expect(editor).toHaveValue(/先用 5 分钟/);
  await panel.getByRole("button", { name: "调整计划" }).click();
  await editor.fill("待编辑的计划");
  await panel.getByRole("checkbox", { name: /本次允许使用/ }).check();
  await panel.getByRole("checkbox", { name: /允许调整已有/ }).check();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await account.click();
  await page.getByRole("button", { name: "显示教练小花" }).click();
  await launch(page).click();
  await expect(editor).toHaveValue("待编辑的计划");
  await expect(
    panel.getByRole("checkbox", { name: /本次允许使用/ }),
  ).not.toBeChecked();
  await expect(
    panel.getByRole("checkbox", { name: /允许调整已有/ }),
  ).not.toBeChecked();
  await panel.getByRole("button", { name: "问教练" }).click();
  await expect(messages).toHaveCount(3);
  await expect(messages.last()).toContainText("第三次追问");
  await panel.getByRole("button", { name: "新对话" }).click();
  await expect(panel.locator(".question-bubble")).toHaveCount(0);
  expect(questions).toHaveLength(3);
  expect(await saved(page)).toEqual(before);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(
    "第三次追问",
  );
});

test("整理清单仅保存选中的编辑结果，跳过重复项，切换工具和重新打开保留预览", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  const questions = recordQuestions(page);
  await page.goto("/");
  await launch(page).click();
  const panel = dialog(page);
  const before = await saved(page);
  await panel.getByRole("button", { name: "整理清单" }).click();
  await panel
    .getByLabel("给 AI 的情况说明")
    .fill(
      [before.tasks[0].title, "明天取快递 20分钟", "打印合同 30分钟"].join(
        "\n",
      ),
    );
  await panel.getByRole("button", { name: "整理并预览" }).click();
  const rows = panel.getByRole("group", { name: /第 \d 项任务/ });
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0).getByRole("checkbox")).not.toBeChecked();
  await expect(rows.nth(0)).toContainText("同一天已有同名任务");
  await expect(rows.nth(1).getByLabel("分钟")).toHaveValue("20");
  await rows
    .nth(2)
    .getByRole("checkbox", { name: /加入任务/ })
    .uncheck();
  const chosen = rows.nth(1);
  const date = addDays(localDate(), 3);
  await chosen.getByLabel("任务名称").fill("取合同原件");
  await chosen.getByLabel("日期").fill(date);
  await chosen.getByLabel("优先级").selectOption("high");
  await chosen.getByLabel("分钟").fill("1");
  const confirm = panel.getByRole("button", { name: "添加 1 项任务" });
  await expect(confirm).toBeDisabled();
  await chosen.getByLabel("分钟").fill("35");
  await expect(chosen.getByLabel("加入日历")).toBeChecked();
  await chosen.getByLabel("开始时间").fill("10:10");
  await chosen.getByLabel("结束时间").fill("10:45");
  await panel.getByRole("button", { name: "目标拆解" }).click();
  await page.keyboard.press("Escape");
  await expect(launch(page)).toBeFocused();
  await launch(page).click();
  await panel.getByRole("button", { name: "整理清单" }).click();
  await expect(chosen.getByLabel("任务名称")).toHaveValue("取合同原件");
  await expect(confirm).toBeEnabled();
  expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  expect(await saved(page)).toEqual(before);
  await confirm.click();
  await panel.getByRole("button", { name: "查看任务" }).click();
  await expect(
    page.locator(".task-row").filter({ hasText: "取合同原件" }),
  ).toBeVisible();
  const after = await saved(page);
  expect(after.tasks.slice(0, -1)).toEqual(before.tasks);
  expect(after.tasks.at(-1)).toMatchObject({
    title: "取合同原件",
    date,
    minutes: 35,
    priority: "high",
  });
  expect(after.blocks).toEqual([
    ...before.blocks,
    expect.objectContaining({
      taskId: after.tasks.at(-1)!.id,
      date,
      start: 610,
      end: 645,
    }),
  ]);
  expect(questions).toHaveLength(1);
  expect(questions[0]).toMatchObject({
    mode: "capture",
    taskId: null,
    goalId: null,
    includeReviews: false,
  });
});

test("聊天输入框不随消息滚走，中文选字和换行不发送，追问只带最近三轮", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const questions = recordQuestions(page);
  await page.goto("/");
  await launch(page).click();
  const panel = dialog(page);
  const editor = panel.getByLabel("给 AI 的情况说明");
  const thread = panel.getByRole("log", { name: "本次对话" });
  const replies = thread.getByRole("article", { name: "教练" });
  await editor.fill("想要安排明天的复习");
  await editor.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  await editor.press("Shift+Enter");
  await expect(editor).toHaveValue("想要安排明天的复习\n");
  expect(questions).toHaveLength(0);
  for (let i = 1; i <= 5; i++) {
    await editor.fill(`第${i}轮，先做什么？`);
    await editor.press("Enter");
    await expect(replies).toHaveCount(i);
    await expect(editor).toBeInViewport();
    await expect(editor).toBeFocused();
    await expect(editor).toHaveValue("");
  }
  expect(questions[4].history?.map((turn) => turn.question)).toEqual(
    questions.slice(1, 4).map((q) => q.text),
  );
  const log = panel.getByRole("region", { name: "对话记录" });
  const top = (await editor.boundingBox())!.y;
  await log.evaluate((el) => {
    el.scrollTop = 0;
  });
  await expect(replies.first()).toBeInViewport();
  await expect(
    panel.getByRole("button", { name: "回到最新消息" }),
  ).toBeVisible();
  expect((await editor.boundingBox())!.y).toBeCloseTo(top, 0);
  await panel.getByRole("button", { name: "回到最新消息" }).click();
  await expect(replies.last()).toBeInViewport();
  await page.setViewportSize({ width: 375, height: 350 });
  await expect(editor).toBeInViewport();
  await expect(
    panel.getByRole("button", { name: "发送", exact: true }),
  ).toBeInViewport();
  await panel.getByRole("button", { name: "新对话" }).click();
  await expect(replies).toHaveCount(0);
  await editor.fill("重新开始");
  await editor.press("Enter");
  await expect(replies).toHaveCount(1);
  expect(questions[5].history).toBeUndefined();
});

test("长回复能回到底部，保留数据范围并隐藏模型和费用", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 600 });
  await page.route("**/api/coach", async (route) => {
    // Use a local mock response and exercise the connected UI without a model call.
    const service = { mode: "openai-compatible", model: "测试模型" };
    if (route.request().method() === "GET")
      return route.fulfill({ json: { ...service, ready: true } });
    const response = await route.fetch();
    const data = await response.json();
    data.proposal.advice.analysis =
      "从这里开始。\n" + "一次只做一个可以完成的小步骤。\n".repeat(36);
    await route.fulfill({ response, json: { ...data, ...service } });
  });
  await page.goto("/");
  await launch(page).click();
  const panel = dialog(page);
  const input = panel.getByLabel("给 AI 的情况说明");
  await panel.getByText(/追问附最近.*数据范围/).click();
  await expect(panel).toContainText("相关任务（最多 40 项）");
  await panel.getByText(/追问附最近.*数据范围/).click();
  await input.fill("可以详细帮我想一想吗？");
  await expect(
    panel.getByRole("button", { name: "发送", exact: true }),
  ).toBeEnabled();
  await input.press("Enter");
  const reply = panel.getByRole("article", { name: "教练" });
  const track = panel.getByRole("region", { name: "对话记录" });
  await expect(reply).toContainText("从这里开始");
  const y = (await reply.boundingBox())!.y - (await track.boundingBox())!.y;
  expect(y).toBeGreaterThanOrEqual(0);
  expect(y).toBeLessThan(24);
  await panel.getByRole("button", { name: "回到最新消息" }).click();
  await expect(panel.getByText(/模型用量与费用|测试模型/)).toHaveCount(0);
  await expect(
    reply.getByRole("button", { name: "复制建议" }),
  ).toBeInViewport();
  await expect(input).toBeInViewport();
});

test("停止等待保留问题，重新发送时仍是首轮且不会写入工作区", async ({
  page,
}) => {
  const questions = recordQuestions(page);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let hold = true;
  await page.route("**/api/coach", async (route) => {
    if (route.request().method() === "POST" && hold) {
      hold = false;
      await pending;
      return route.abort();
    }
    return route.continue();
  });
  await page.goto("/");
  await launch(page).click();
  const panel = dialog(page);
  const before = await saved(page);
  const editor = panel.getByLabel("给 AI 的情况说明");
  const send = panel.getByRole("button", { name: "发送", exact: true });
  const question = "帮我把今天的安排理清楚";
  await editor.fill(question);
  try {
    await send.click();
    await expect.poll(() => questions.length).toBe(1);
    await expect(panel.getByRole("article", { name: "我" })).toHaveText(
      question,
    );
    await expect(
      panel.getByRole("status", { name: "教练正在思考" }),
    ).toBeVisible();
    await expect(editor).toHaveValue("");
    await panel.getByRole("button", { name: "停止等待" }).click();
    await expect(panel.getByRole("alert")).toContainText("已停止等待");
    await expect(editor).toHaveValue(question);
  } finally {
    release();
  }
  await send.click();
  await expect(panel.locator(".question-bubble")).toHaveText(question);
  expect(questions).toHaveLength(2);
  expect(questions[1].history).toBeUndefined();
  expect(await saved(page)).toEqual(before);
});

test("周报使用近七天，AI 错误保留输入，重试无额外写入", async ({ page }) => {
  const questions = recordQuestions(page);
  let fail = true;
  await page.route("**/api/coach", async (route) => {
    if (route.request().method() === "POST" && fail) {
      fail = false;
      return route.fulfill({
        status: 429,
        json: { error: "本次请求过于频繁，请稍后再试。" },
      });
    }
    return route.continue();
  });
  await page.goto("/");
  await launch(page).click();
  const panel = dialog(page);
  const before = await saved(page);
  await panel.getByRole("button", { name: "执行画像" }).click();
  const editor = panel.getByLabel("给 AI 的情况说明");
  await panel.getByRole("button", { name: "生成周报" }).click();
  const generate = panel.getByRole("button", { name: "生成建议与预览" });
  await expect(generate).toBeDisabled();
  await expect(panel).toContainText("请补充本周进展");
  await editor.press("Control+Enter");
  expect(questions).toHaveLength(0);
  await editor.fill("请按完成和卡点整理");
  await generate.click();
  await expect(panel.getByRole("alert")).toContainText("过于频繁");
  await expect(editor).toHaveValue("请按完成和卡点整理");
  await generate.click();
  await expect(panel.getByRole("button", { name: "复制建议" })).toBeVisible();
  expect(questions[1].choices).toEqual(
    expect.arrayContaining(["profile-week", "profile-summary"]),
  );
  expect(questions[1].includeReviews).toBe(false);
  await expect(
    panel.getByRole("button", { name: "确认执行此方案" }),
  ).toHaveCount(0);
  expect(await saved(page)).toEqual(before);
});

test("从教练选择已有目标，预览显示归属且不新建同名目标", async ({ page }) => {
  await page.goto("/");
  await launch(page).click();
  const panel = dialog(page);
  const before = await saved(page);
  await panel.getByRole("button", { name: "目标拆解" }).click();
  await panel.getByLabel("行动归属").selectOption(before.goals[1].id);
  await expect(panel.getByLabel("给 AI 的情况说明")).toHaveValue(
    new RegExp(before.goals[1].title),
  );
  await panel.getByRole("button", { name: "生成建议与预览" }).click();
  await expect(panel).toContainText("添加到目标：" + before.goals[1].title);
  expect(await saved(page)).toEqual(before);
  await panel.getByRole("button", { name: "确认执行此方案" }).click();
  await panel.getByRole("button", { name: "查看目标" }).click();
  const after = await saved(page);
  expect(after.goals).toEqual(before.goals);
  const additions = after.tasks.slice(before.tasks.length);
  expect(additions.length).toBeGreaterThan(0);
  expect(additions.every((t) => t.goalId === before.goals[1].id)).toBe(true);
});

test("首次使用前断网仍能查看日历、写复盘，重连只打开教练不提交内容", async ({
  page,
  context,
}) => {
  const questions = recordQuestions(page);
  await page.goto("/");
  await expect(page.getByLabel("快速添加任务")).toBeVisible();
  await context.setOffline(true);
  const nav = page.getByRole("navigation", { name: "主导航" });
  await nav.getByRole("button", { name: "计划日历" }).click();
  await expect(page.locator(".calendar-layout")).toBeVisible();
  await nav.getByRole("button", { name: "每日复盘" }).click();
  const field = page.getByLabel("有什么想留给这一天？");
  await field.fill("在路上记下的草稿");
  await launch(page).click();
  await expect(dialog(page)).toContainText("当前离线");
  await context.setOffline(false);
  await expect(dialog(page).getByLabel("给 AI 的情况说明")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(field).toHaveValue("在路上记下的草稿");
  expect(questions).toHaveLength(0);
});
