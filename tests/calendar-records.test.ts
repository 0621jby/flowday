import { describe, it, expect } from "vitest";
import { buildCoachContext } from "../src/modules/coach/context";
import { seedState, stateSchema } from "../src/modules/core/model";
import {
  executionCommand,
  recordPlanChanges,
} from "../src/modules/core/execution";
import {
  calendarTraces,
  recordLabel,
} from "../src/modules/core/calendar-records";
import { calendarTasksByDay } from "../src/modules/planning/agenda";
import { selectTodayTasks } from "../src/modules/core/task-order";
import { validateWorkspace } from "../src/modules/cloud/validation";
import {
  workspaceDelta,
  mergeWorkspaceDelta,
} from "../src/modules/cloud/delta";

const date = "2026-12-29",
  tomorrow = "2026-12-30";
const now = new Date(date + "T15:00:00").getTime();
const slot = {
  taskId: "t1",
  id: "slot",
  date,
  start: 600,
  end: 630,
  locked: false,
};
function scheduled() {
  const state = seedState(new Date(now));
  state.tasks = state.tasks.slice(0, 2);
  state.blocks = [{ ...slot }];
  state.tasks[0].date = "2026-12-28";
  return state;
}

describe("日历原时段记录", () => {
  it("重排的原时间留在工作区，不进入教练的上下文", () => {
    const state = scheduled();
    state.tasks[0].execution = {
      kind: "study",
      calendarHistory: [{ date, start: 550, end: 580, moved: true }],
    };
    const context = buildCoachContext(state, {
      mode: "ask",
      text: "怎么开始？",
      taskId: null,
      goalId: null,
      timezone: "Asia/Shanghai",
      allowReplan: false,
      includeReviews: false,
    });
    expect(context.tasks.find((task) => task.id === "t1")?.execution).toEqual({
      kind: "study",
    });
    expect(JSON.stringify(context)).not.toContain("calendarHistory");
    expect(state.tasks[0].execution?.calendarHistory).toHaveLength(1);
  });
  it("完成任务后分段、锁定状态随任务持久化，取消完成还原，两次勾选不会重复", () => {
    const before = scheduled();
    before.blocks.push({
      ...slot,
      id: "two",
      start: 645,
      end: 665,
      locked: true,
    });
    const done = executionCommand(
      structuredClone(before),
      "t1",
      "complete",
      now,
    );
    const restored = validateWorkspace(
      mergeWorkspaceDelta(before, workspaceDelta(before, done)),
    );
    expect(restored.blocks).toHaveLength(0);
    const history = calendarTraces(restored.tasks).get(date)!;
    expect(history).toHaveLength(2);
    expect(recordLabel(restored.tasks[0], history[1])).toBe("已完成");
    expect(
      calendarTasksByDay(restored.tasks, []).get(date)!.get("t1")?.status,
    ).toBe("done");
    expect(selectTodayTasks(restored.tasks, [], date).at(-1)?.id).toBe("t1");
    const reopened = executionCommand(restored, "t1", "reopen", now + 1);
    expect(reopened.blocks).toEqual(before.blocks);
    expect(calendarTraces(reopened.tasks).size).toBe(0);
    executionCommand(reopened, "t1", "complete", now + 2);
    expect(calendarTraces(reopened.tasks).get(date)).toHaveLength(2);
  });
  it("取消完成遇到新安排不抢占，显式删除任务同时移除时间记录", () => {
    const done = executionCommand(scheduled(), "t1", "complete", now);
    done.blocks.push({ ...slot, id: "new", taskId: "t2" });
    const reopened = validateWorkspace(
      executionCommand(done, "t1", "reopen", now + 1),
    );
    expect(reopened.blocks.map((b) => b.taskId)).toEqual(["t2"]);
    expect(calendarTraces(reopened.tasks).get(date)?.[0]).toMatchObject({
      moved: true,
    });
    expect(
      calendarTraces(reopened.tasks.filter((t) => t.id !== "t1")).size,
    ).toBe(0);
  });
  it("只有错过后重排保留原位置，拖出取消和未过时调整不留残影", () => {
    const before = scheduled();
    const changed = { ...before, blocks: [{ ...slot, date: tomorrow }] };
    const moved = recordPlanChanges(before, structuredClone(changed), now);
    expect(moved.blocks.map((b) => b.date)).toEqual([tomorrow]);
    expect(calendarTraces(moved.tasks).get(date)?.[0]).toMatchObject({
      start: 600,
      end: 630,
      moved: true,
    });
    expect(calendarTraces(before.tasks).size).toBe(0);
    const early = recordPlanChanges(
      before,
      structuredClone(changed),
      now - 6 * 3600000,
    );
    expect(calendarTraces(early.tasks).size).toBe(0);
    const removed = recordPlanChanges(
      before,
      { ...structuredClone(before), blocks: [] },
      now,
    );
    expect(calendarTraces(removed.tasks).size).toBe(0);
    const done = executionCommand(moved, "t1", "complete", now + 1000);
    expect(calendarTraces(done.tasks).get(tomorrow)).toHaveLength(1);
    const reopened = executionCommand(done, "t1", "reopen", now + 2000);
    expect(reopened.blocks.map((b) => b.date)).toEqual([tomorrow]);
    expect(calendarTraces(reopened.tasks).get(date)).toHaveLength(1);
  });
  it("非同一天完成时，保留计划日和实际完成日，历史无时段不补造", () => {
    const state = scheduled();
    const done = executionCommand(state, "t1", "complete", now + 86400000);
    const days = calendarTasksByDay(done.tasks, []);
    expect(days.get(date)?.has("t1")).toBe(true);
    expect(days.get(tomorrow)?.has("t1")).toBe(true);
    expect(calendarTraces(done.tasks).has(tomorrow)).toBe(false);
    delete done.tasks[0].execution?.calendarHistory;
    expect(calendarTraces(done.tasks).size).toBe(0);
    expect(calendarTasksByDay(done.tasks, []).get(tomorrow)?.has("t1")).toBe(
      true,
    );
  });
  it("过期、跳过和恢复不丢原时间，拒绝无效的历史坐标", () => {
    const state = scheduled();
    expect(
      stateSchema.safeParse({
        ...state,
        tasks: [
          {
            ...state.tasks[0],
            execution: { calendarHistory: [{ date, start: 700, end: 610 }] },
          },
        ],
      }).success,
    ).toBe(false);
    executionCommand(state, "t1", "abandon", now);
    const record = calendarTraces(state.tasks).get(date)![0];
    expect(recordLabel(state.tasks[0], record)).toBe("已跳过");
    executionCommand(state, "t1", "restore", now + 1);
    expect(state.blocks).toEqual([slot]);
  });
});
