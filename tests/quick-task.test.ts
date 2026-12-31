import { expect, test } from "vitest";
import { parseQuickTaskInput } from "../src/modules/coach/task-intent";
import { seedState } from "../src/modules/core/model";

const now = new Date(2026, 11, 10, 12);

test("parses quick entry date, duration, priority and exact or unique-prefix goals", () => {
  const state = seedState();
  state.goals = [
    { ...state.goals[0], id: "english", title: "英语" },
    { ...state.goals[0], id: "reading", title: "英语阅读" },
  ];
  expect(
    parseQuickTaskInput("明天 背单词 45分钟 高优先级 #英语", state, now),
  ).toEqual({
    title: "背单词",
    date: "2026-12-11",
    minutes: 45,
    priority: "high",
    goalId: "english",
  });
  expect(
    parseQuickTaskInput("下周一 精读 1小时半 #英语阅", state, now),
  ).toMatchObject({
    title: "精读",
    date: "2026-12-14",
    minutes: 90,
    goalId: "reading",
  });
});

test.each([
  "买牛奶",
  "明天",
  "明天 后天 买牛奶",
  "02月31日 买牛奶",
  "买牛奶 800分钟",
  "买牛奶 #不存在",
  "买牛奶 #英",
  "明天 14:30–14:00 买牛奶",
  "明天 25:30 买牛奶 30分钟",
  "每天 15:00 阅读",
])(
  "stores the original title when quick entry cannot safely interpret %s",
  (input) => {
    const state = seedState();
    state.goals = [
      { ...state.goals[0], id: "english", title: "英语" },
      { ...state.goals[0], id: "reading", title: "英语阅读" },
    ];
    expect(parseQuickTaskInput(input, state, now)).toEqual({ title: input });
  },
);

test.each([
  ["明天 14:30 买牛奶 30分钟", "2026-12-11", 870, 30, "买牛奶"],
  ["帮我在后天下午三点到四点安排一个复习", "2026-12-12", 900, 60, "复习"],
  ["31号下午3点半到4点半整理资料", "2026-12-31", 930, 60, "整理资料"],
  ["31号 15:00–16:00 阅读", "2026-12-31", 900, 60, "阅读"],
  ["在后天 14:00 开会", "2026-12-12", 840, 30, "开会"],
  ["复习 3号 09:15-10:00 高优先级", "2027-01-03", 555, 45, "复习"],
  ["后天下午3到5点看书", "2026-12-12", 900, 120, "看书"],
  ["31号 9:30 去坐2号线", "2026-12-31", 570, 30, "去坐2号线"],
  ["31号上午九点到十点开会", "2026-12-31", 540, 60, "开会"],
  [
    "我想要在后天晚上8:00到9:00做工作安排",
    "2026-12-12",
    1200,
    60,
    "做工作安排",
  ],
  [
    "在后天14:00安排一个任务「确认31号日程」",
    "2026-12-12",
    840,
    30,
    "确认31号日程",
  ],
  ["想要在三十一号下午三点到五点开会", "2026-12-31", 900, 120, "开会"],
])("quick schedules %s locally", (text, date, start, minutes, title) => {
  expect(parseQuickTaskInput(String(text), seedState(now), now)).toMatchObject({
    date,
    start,
    minutes,
    title,
  });
});

test("bare day skips absent dates without rolling into another day", () => {
  expect(
    parseQuickTaskInput("31号 开会", seedState(now), new Date(2027, 1, 4)),
  ).toMatchObject({ date: "2027-03-31", title: "开会" });
  expect(parseQuickTaskInput("坐2号线", seedState(now), now)).toEqual({
    title: "坐2号线",
  });
});

test("spoken hours keep both plausible times until the user chooses one", () => {
  const state = seedState(now);
  state.settings = {
    ...state.settings,
    dayStart: 8,
    dayEnd: 22,
    capacity: 840,
  };
  const task = parseQuickTaskInput("后天九点到十点复习", state, now);
  expect(task.start).toBeUndefined();
  expect(task).toMatchObject({
    date: "2026-12-12",
    title: "复习",
    minutes: 60,
    alternatives: [
      { start: 540, end: 600 },
      { start: 1260, end: 1320 },
    ],
  });
});
