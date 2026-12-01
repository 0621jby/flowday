import type { Task } from "./model";

const priorityRank = { high: 0, medium: 1, low: 2 } as const;
export type TaskOrder = "time" | "priority";

function nextDate(task: Task) {
  const due = task.execution?.dueDate;
  return due && (!task.date || due < task.date)
    ? due
    : task.date || "9999-12-31";
}

/** Presentation order only: never rewrites storage order or calendar blocks. */
export function orderTasks(
  tasks: readonly Task[],
  order: TaskOrder = "priority",
): Task[] {
  return [...tasks].sort((a, b) => {
    if (a.status !== b.status) return a.status === "done" ? 1 : -1;
    if (a.status === "done") return 0;
    if (order === "time") {
      const byDate = nextDate(a).localeCompare(nextDate(b));
      if (byDate) return byDate;
    }
    return priorityRank[a.priority] - priorityRank[b.priority];
  });
}
