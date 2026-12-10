import type { AppState, Task } from "./model";
import { isPending } from "./execution";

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

export function currentTask(
  orderedPending: readonly Task[],
  blocks: AppState["blocks"],
  date: string,
  minute: number,
) {
  const block = blocks.find(
    (item) => item.date === date && item.start <= minute && minute < item.end,
  );
  const scheduled = orderedPending.find((task) => task.id === block?.taskId);
  return {
    task: scheduled ?? orderedPending[0],
    block: scheduled ? block : undefined,
  };
}

export function selectTodayTasks(
  tasks: readonly Task[],
  blocks: AppState["blocks"],
  date: string,
) {
  const scheduledIds = new Set(
    blocks.filter((block) => block.date === date).map((block) => block.taskId),
  );
  const parentIds = new Set(tasks.map((task) => task.execution?.parentId));
  return orderTasks(
    tasks.filter((task) => {
      if (parentIds.has(task.id)) return false;
      if (task.status === "done") return task.date === date;
      return (
        isPending(task) && (task.date === date || scheduledIds.has(task.id))
      );
    }),
  );
}

export function selectOverdueTasks(tasks: readonly Task[], today: string) {
  const parents = new Set(tasks.map((task) => task.execution?.parentId));
  return tasks
    .filter(
      (task) =>
        isPending(task) &&
        !task.execution?.occurrence &&
        !!task.date &&
        task.date < today &&
        !parents.has(task.id),
    )
    .sort(
      (a, b) =>
        priorityRank[a.priority] - priorityRank[b.priority] ||
        a.date.localeCompare(b.date),
    );
}
