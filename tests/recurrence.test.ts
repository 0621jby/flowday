import { expect, test } from "vitest";
import { seedState } from "../src/modules/core/model";
import { executionCommand } from "../src/modules/core/execution";
import {
  clearInactiveReservations,
  materializeOccurrence,
  occurrenceId,
  updateSeries,
  withOccurrences,
} from "../src/modules/core/recurrence";
import { selectOverdueTasks } from "../src/modules/core/task-order";
import { applyCalendarChange, fillDay } from "../src/modules/planning/calendar";
import {
  adaptivePlan,
  confirmAdaptive,
} from "../src/modules/planning/adaptive";
import { growthReport } from "../src/modules/core/growth";

const day = "2026-12-10";
const tomorrow = "2026-12-11";
const now = new Date(2026, 11, 10, 9);
function example() {
  const state = seedState();
  state.tasks = [
    {
      ...state.tasks[0],
      date: day,
      execution: {
        recurrence: { frequency: "daily", interval: 1, seriesId: "reading" },
      },
    },
  ];
  state.blocks = [];
  return state;
}

test("materializes only the requested instance, preserving completion, skips and later rules", () => {
  const original = example();
  const todayId = occurrenceId("reading", day);
  const nextId = occurrenceId("reading", tomorrow);
  const projected = withOccurrences(original, [day, day, tomorrow], day);
  expect(projected.tasks.map((task) => task.id)).toEqual([
    original.tasks[0].id,
    todayId,
    nextId,
  ]);
  expect(original.tasks).toHaveLength(1);
  const complete = executionCommand(
    structuredClone(original),
    todayId,
    "complete",
    now.getTime(),
  );
  expect(complete.tasks.find((task) => task.id === todayId)?.status).toBe(
    "done",
  );
  expect(
    withOccurrences(complete, [tomorrow], tomorrow).tasks.find(
      (task) => task.id === nextId,
    )?.status,
  ).toBe("todo");
  const skipped = executionCommand(
    complete,
    nextId,
    "abandon",
    new Date(2026, 11, 11, 10).getTime(),
  );
  expect(selectOverdueTasks(skipped.tasks, "2026-12-12")).toEqual([]);
  expect(growthReport(skipped, 7, tomorrow).current).toMatchObject({
    repeatCompleted: 1,
    repeatSkipped: 1,
    habitDays: 1,
  });
  expect(
    withOccurrences(skipped, [tomorrow], tomorrow).tasks.filter(
      (task) => task.id === nextId,
    ),
  ).toHaveLength(1);
});

test("keeps manually moved instances separate and protects each instance date in automated planning", () => {
  const state = example();
  const moved = applyCalendarChange(
    state,
    { type: "date", taskId: occurrenceId("reading", day), date: tomorrow },
    now,
  );
  expect(
    withOccurrences(moved, [tomorrow], day).tasks.filter(
      (task) => task.date === tomorrow,
    ),
  ).toHaveLength(2);
  const options = { horizon: 3, replan: false, useHistory: false } as const;
  expect(fillDay(state, tomorrow, now).blocks[0].taskId).toBe(
    occurrenceId("reading", tomorrow),
  );
  const preview = adaptivePlan(state, options, now);
  expect(
    preview.state.blocks.map((block) => [block.taskId, block.date]),
  ).toEqual([
    [occurrenceId("reading", day), day],
    [occurrenceId("reading", tomorrow), tomorrow],
    [occurrenceId("reading", "2026-12-12"), "2026-12-12"],
  ]);
  expect(confirmAdaptive(state, preview, now).tasks).toHaveLength(4);
  expect(state.tasks).toHaveLength(1);
});

test("changes future frequency without rewriting the prior instance; closes future reservations with the goal", () => {
  const state = example();
  const todayId = occurrenceId("reading", day);
  const preserved = materializeOccurrence(state, todayId, day);
  const ancestor = state.tasks[0];
  const replacement = {
    ...ancestor,
    id: "fridays",
    execution: {
      recurrence: {
        ...ancestor.execution!.recurrence!,
        frequency: "weekly" as const,
        weekdays: [5],
      },
    },
  };
  const revised = updateSeries(
    preserved,
    ancestor,
    replacement,
    tomorrow,
    "future",
    day,
  );
  expect(revised.tasks.find((task) => task.id === todayId)).toEqual(
    preserved.tasks.at(-1),
  );
  const projected = withOccurrences(
    revised,
    [day, tomorrow, "2026-12-12"],
    day,
  );
  const id = occurrenceId("reading", tomorrow);
  expect(
    projected.tasks
      .filter((task) => !!task.execution?.occurrence)
      .map((task) => task.id),
  ).toEqual([todayId, id]);
  const booked = applyCalendarChange(
    revised,
    { type: "schedule", taskId: id, date: tomorrow, start: 600, end: 645 },
    now,
  );
  booked.goals[0].status = "completed";
  expect(clearInactiveReservations(booked, day).blocks).toEqual([]);
  expect(withOccurrences(booked, ["2026-12-18"], day)).toBe(booked);
});
