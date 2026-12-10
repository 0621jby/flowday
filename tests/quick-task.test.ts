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
  "明天 14:30 买牛奶 30分钟",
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
