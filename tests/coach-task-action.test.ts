import { describe, expect, it } from "vitest";
import { seedState, type AppState } from "../src/modules/core/model";
import { coachClock } from "../src/modules/coach/context";
import { compileTaskAction } from "../src/modules/coach/task-action";
import { interpretTaskIntent } from "../src/modules/coach/task-intent";

const clock = coachClock(
  "Asia/Shanghai",
  new Date("2026-12-01T09:00:00+08:00"),
);
const draft = { id: "fixture", createdAt: "2026-12-01T01:00:00.000Z" };
function state() {
  const saved = seedState();
  saved.tasks[0] = { ...saved.tasks[0], title: "背单词", date: clock.day };
  return saved;
}
function compile(saved: AppState, text: string) {
  const intent = interpretTaskIntent(saved, text, clock);
  if (!intent || !("action" in intent)) throw new Error("No task action");
  return compileTaskAction(saved, intent.action, draft, clock);
}

describe("AI Coach explicit task commands", () => {
  it("creates the supplied meeting at 17:00 without filling other slots", () => {
    const saved = state();
    const result = compile(saved, "增加会议5点开始1个小时");
    expect(result.state.tasks.at(-1)).toMatchObject({
      title: "会议",
      date: clock.day,
      minutes: 60,
    });
    expect(result.state.blocks).toEqual([
      expect.objectContaining({
        taskId: "ai-fixture-0",
        start: 1020,
        end: 1080,
      }),
    ]);
    expect(saved.blocks).toEqual([]);
    expect(
      compile(saved, "添加英语会，明天 17:00–18:00").state.tasks.at(-1)?.title,
    ).toBe("英语会");
  });
  it("asks for clarification instead of guessing between two valid 5 o'clock times", () => {
    const saved = state();
    saved.settings.dayStart = 0;
    expect(interpretTaskIntent(saved, "增加会议5点开始1个小时", clock)).toEqual(
      {
        question: expect.stringContaining("24 小时制"),
      },
    );
    expect(
      interpretTaskIntent(saved, "优先安排临近截止的任务", clock),
    ).toBeNull();
  });
  it("keeps exact times and refuses to overwrite meetings, protected blocks or dates after the limit", () => {
    const saved = state();
    saved.fixedTimes = [
      { id: "fixed", date: clock.day, title: "课程", start: 1020, end: 1080 },
    ];
    expect(() => compile(saved, "增加会议5点开始1个小时")).toThrow(
      /与固定时段「课程」冲突/,
    );
    expect(saved.tasks).toHaveLength(4);
    saved.blocks = [
      { taskId: "t1", date: clock.day, start: 720, end: 750, locked: true },
    ];
    expect(() => compile(saved, "把背单词改到明天17:00")).toThrow(/锁定/);
    expect(() => compile(saved, "删除任务背单词")).toThrow(/锁定/);
    expect(() =>
      compileTaskAction(
        saved,
        { kind: "create", title: "会议", date: "2026-12-02" },
        { ...draft, latestDate: clock.day },
        clock,
      ),
    ).toThrow(/最晚安排日期/);
  });
  it("changes the specified task and removes a unique task without discarding its history", () => {
    const saved = state();
    saved.events = [
      {
        id: "focus",
        taskId: "t1",
        type: "focus",
        at: draft.createdAt,
        seconds: 60,
      },
    ];
    const renamed = compile(saved, "把背单词改成复习英语");
    expect(renamed.state.tasks[0]).toMatchObject({
      id: "t1",
      title: "复习英语",
    });
    expect(
      compile(saved, "把背单词的优先级改为低").state.tasks[0],
    ).toMatchObject({ title: "背单词", priority: "low" });
    expect(
      interpretTaskIntent(saved, "把背单词的时长改为很短", clock),
    ).toMatchObject({ question: expect.stringContaining("时长") });
    const moved = compile(
      renamed.state,
      "把复习英语改到明天下午5点，持续1小时",
    );
    expect(moved.state.blocks[0]).toMatchObject({
      taskId: "t1",
      date: "2026-12-02",
      start: 1020,
      end: 1080,
    });
    const deleted = compile(moved.state, "删除任务「复习英语」");
    expect(deleted.state.tasks.some((task) => task.id === "t1")).toBe(false);
    expect(deleted.state.blocks).toEqual([]);
    expect(deleted.state.events).toEqual(saved.events);
    saved.tasks.push({ ...saved.tasks[0], id: "same-title" });
    expect(interpretTaskIntent(saved, "删除背单词", clock)).toMatchObject({
      question: expect.stringContaining("2 项"),
    });
  });
});
