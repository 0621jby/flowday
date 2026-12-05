import { describe, expect, it } from "vitest";
import { seedState } from "../src/modules/core/model";
import {
  confirmDayApply,
  previewDayApply,
} from "../src/modules/planning/apply-day";

const now = new Date(2026, 11, 1, 8);
const source = "2026-12-01";
const wednesday = "2026-12-02";
const thursday = "2026-12-03";

function fixture() {
  const state = seedState();
  const task = state.tasks[0];
  state.tasks = [
    { ...task, date: source },
    { ...task, id: "a", title: "界面流程", date: wednesday, minutes: 60 },
    { ...task, id: "b", title: "验证交互", date: "", minutes: 45 },
    { ...task, id: "c", title: "同日备用任务", date: wednesday, minutes: 60 },
    { ...task, id: "other", goalId: "g2", date: "", minutes: 30 },
  ];
  state.blocks = [
    { taskId: task.id, date: source, start: 540, end: 630, locked: true },
  ];
  return state;
}

describe("one-time multi-day schedule application", () => {
  it("matches distinct tasks by goal, favors the target date, and preserves the source", () => {
    const state = fixture();
    const preview = previewDayApply(
      state,
      source,
      [thursday, wednesday],
      {},
      now,
    );
    expect(
      preview.rows.map((row) => [row.date, row.taskId, row.start, row.end]),
    ).toEqual([
      [wednesday, "a", 540, 630],
      [thursday, "b", 540, 630],
    ]);
    expect(state.blocks).toHaveLength(1);
    const saved = confirmDayApply(state, preview, now);
    expect(saved.blocks[0]).toEqual(state.blocks[0]);
    expect(saved.blocks).toHaveLength(3);
    expect(saved.tasks.find((task) => task.id === "b")?.date).toBe(thursday);
    expect(saved.tasks.find((task) => task.id === "c")?.date).toBe(wednesday);
  });

  it("reports conflicts, allows another task and start time, and leaves a skipped row alone", () => {
    const state = fixture();
    state.fixedTimes = [
      { id: "fixed", date: wednesday, title: "固定会议", start: 540, end: 600 },
    ];
    const before = previewDayApply(
      state,
      source,
      [wednesday, thursday],
      {},
      now,
    );
    expect(before.rows[0].issue).toContain("固定会议");
    expect(before.rows[0].taskId).toBeUndefined();
    const changed = previewDayApply(
      state,
      source,
      [wednesday, thursday],
      {
        [before.rows[0].id]: { start: 600, taskId: "c" },
        [before.rows[1].id]: { taskId: null },
      },
      now,
    );
    expect(changed.rows[0]).toMatchObject({
      taskId: "c",
      start: 600,
      end: 690,
    });
    expect(changed.rows[1].issue).toBe("已跳过");
    expect(confirmDayApply(state, changed, now).blocks).toHaveLength(2);
  });

  it("rejects a stale preview and uses a one-time task at most once", () => {
    const state = fixture();
    state.tasks = state.tasks.filter(
      (task) => task.id === "t1" || task.id === "b" || task.id === "other",
    );
    const preview = previewDayApply(
      state,
      source,
      [wednesday, thursday],
      {},
      now,
    );
    expect(preview.rows.map((row) => row.taskId)).toEqual(["b", undefined]);
    expect(() =>
      confirmDayApply({ ...state, revision: 1 }, preview, now),
    ).toThrow("重新预览");
    expect(() => previewDayApply(state, source, [source], {}, now)).toThrow(
      "其他日期",
    );
    expect(state.blocks).toHaveLength(1);
  });

  it("copies a source task with multiple time blocks once per target date when no match exists", () => {
    const state = fixture();
    state.tasks = [
      { ...state.tasks[0], status: "done", completedAt: now.toISOString() },
    ];
    state.blocks.push({
      id: "source-afternoon",
      taskId: "t1",
      date: source,
      start: 840,
      end: 900,
    });
    const preview = previewDayApply(
      state,
      source,
      [wednesday, thursday],
      {},
      now,
      true,
    );
    expect(preview.rows.every((row) => !!row.copy)).toBe(true);
    const applied = confirmDayApply(state, preview, now);
    for (const date of [wednesday, thursday]) {
      const copies = applied.tasks.filter((task) => task.date === date);
      expect(copies).toHaveLength(1);
      expect(copies[0]).toMatchObject({
        title: state.tasks[0].title,
        status: "todo",
        completedAt: null,
      });
      expect(
        applied.blocks
          .filter((block) => block.taskId === copies[0].id)
          .map((block) => block.start),
      ).toEqual([540, 840]);
    }
    expect(applied.blocks.slice(0, 2)).toEqual(state.blocks);
  });
});
