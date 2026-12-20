import { describe, it, expect } from "vitest";
import { seedState, type Task } from "../src/modules/core/model";
import {
  orderTasks,
  selectOverdueTasks,
  selectTodayTasks,
  taskGroups,
} from "../src/modules/core/task-order";
import { calendarTasksByDay } from "../src/modules/planning/agenda";

function task(
  id: string,
  priority: Task["priority"],
  status: Task["status"] = "todo",
): Task {
  return { ...seedState().tasks[0], id, priority, status };
}

describe("task list priority order", () => {
  it("groups time or priority without changing the selected ordering", () => {
    const today = "2026-12-19";
    const tasks = [
      {
        ...task("due", "low"),
        date: "2026-12-22",
        execution: { dueDate: "2026-12-18" },
      },
      { ...task("today", "medium"), date: today },
      { ...task("next", "high"), date: "2026-12-21" },
      { ...task("none", "medium"), date: "" },
      { ...task("finished", "high", "done"), date: today },
    ];
    for (const order of ["time", "priority"] as const) {
      const sorted = orderTasks(tasks, order);
      const groups = taskGroups(sorted, order, today);
      expect(groups.map((g) => g.label)).toEqual(
        order === "time"
          ? ["此前计划", "今天", "接下来", "未安排日期", "已完成"]
          : ["高优先级", "中优先级", "低优先级", "已完成"],
      );
      expect(groups.flatMap((g) => g.tasks)).toEqual(sorted);
    }
  });
  it("counts a split appointment once per day and assigns completions to their actual day", () => {
    const date = "2026-12-19";
    const days = calendarTasksByDay(
      [
        { ...task("split", "high"), date },
        {
          ...task("earlier", "low", "done"),
          date,
          completedAt: new Date("2026-12-18T12:00:00").toISOString(),
        },
        {
          ...task("skip", "high"),
          date,
          execution: { abandonedAt: "2026-12-19T00:00:00Z" },
        },
        {
          ...task("series", "medium"),
          date,
          execution: {
            recurrence: { frequency: "daily", interval: 1, seriesId: "series" },
          },
        },
      ],
      [
        { taskId: "split", id: "first", date, start: 600, end: 610 },
        { taskId: "split", id: "second", date, start: 615, end: 630 },
        {
          taskId: "split",
          id: "tomorrow",
          date: "2026-12-20",
          start: 615,
          end: 630,
        },
      ],
    );
    expect([...days.get(date)!.keys()]).toEqual(["split"]);
    expect([...days.get("2026-12-18")!.keys()]).toEqual(["earlier"]);
    expect([...days.get("2026-12-20")!.keys()]).toEqual(["split"]);
  });
  it("puts a newly added high-priority task above lower priorities and all completed tasks", () => {
    const tasks = [
      task("low", "low"),
      task("done", "high", "done"),
      task("medium", "medium"),
      task("new-high", "high"),
    ];
    expect(orderTasks(tasks).map((t) => t.id)).toEqual([
      "new-high",
      "medium",
      "low",
      "done",
    ]);
  });
  it("preserves ties and source storage order without mutating tasks", () => {
    const tasks = [
      task("first", "high"),
      task("low", "low"),
      task("second", "high"),
    ];
    const original = structuredClone(tasks);
    expect(orderTasks(tasks).map((t) => t.id)).toEqual([
      "first",
      "second",
      "low",
    ]);
    expect(tasks).toEqual(original);
  });
  it("returns reopened tasks to their priority group while completed entries stay stable", () => {
    const tasks = [
      task("done-low", "low", "done"),
      task("done-high", "high", "done"),
      task("pending", "medium"),
    ];
    expect(orderTasks(tasks).map((t) => t.id)).toEqual([
      "pending",
      "done-low",
      "done-high",
    ]);
    tasks[1] = { ...tasks[1], status: "todo" };
    expect(orderTasks(tasks).map((t) => t.id)).toEqual([
      "done-high",
      "pending",
      "done-low",
    ]);
  });
  it("orders by the earlier planned date or deadline, then priority, with undated tasks last among pending", () => {
    const tasks = [
      { ...task("undated", "high"), date: "" },
      { ...task("today-low", "low"), date: "2026-12-01" },
      {
        ...task("deadline", "medium"),
        date: "2026-12-03",
        execution: { dueDate: "2026-11-30" },
      },
      { ...task("today-high", "high"), date: "2026-12-01" },
      { ...task("completed", "high", "done"), date: "2026-11-28" },
    ];
    expect(orderTasks(tasks, "time").map((t) => t.id)).toEqual([
      "deadline",
      "today-high",
      "today-low",
      "undated",
      "completed",
    ]);
  });
});

it("shows today's split children and pending reservations once, with completed tasks last", () => {
  const today = "2026-12-01";
  const yesterday = "2026-11-30";
  const tasks = [
    { ...task("parent", "high"), date: today },
    { ...task("done", "high", "done"), date: today },
    { ...task("old-done", "high", "done"), date: yesterday },
    { ...task("reserved", "high"), date: yesterday },
    { ...task("not-today", "high"), date: yesterday },
    {
      ...task("abandoned", "high"),
      date: today,
      execution: { abandonedAt: today },
    },
    {
      ...task("child", "medium"),
      date: today,
      execution: { parentId: "parent" },
    },
  ];
  const original = seedState().blocks[0];
  const blocks = [
    { ...original, taskId: "old-done", date: today },
    { ...original, taskId: "reserved", date: today },
    { ...original, taskId: "reserved", date: today, start: 660, end: 690 },
    { ...original, taskId: "not-today", date: yesterday },
  ];

  expect(selectTodayTasks(tasks, blocks, today).map((item) => item.id)).toEqual(
    ["reserved", "child", "done"],
  );
});

it("sorts overdue tasks by priority and date and excludes undated, finished, abandoned and split parents", () => {
  const today = "2026-12-10";
  const date = "2026-12-09";
  const tasks = [
    { ...task("undated", "high"), date: "" },
    { ...task("today", "high"), date: today },
    { ...task("done", "high", "done"), date },
    {
      ...task("abandoned", "high"),
      date,
      execution: { abandonedAt: "2026-12-09T09:00:00Z" },
    },
    { ...task("parent", "high"), date },
    { ...task("low", "low"), date: "2026-12-01" },
    { ...task("high-later", "high"), date },
    {
      ...task("high-child", "high"),
      date: "2026-12-08",
      execution: { parentId: "parent" },
    },
  ];
  expect(selectOverdueTasks(tasks, today).map((entry) => entry.id)).toEqual([
    "high-child",
    "high-later",
    "low",
  ]);
});
