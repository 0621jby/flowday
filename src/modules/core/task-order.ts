import { localDate, type AppState, type Task } from "./model";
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
    if (a.status === "done")
      return (b.completedAt ?? "").localeCompare(a.completedAt ?? "");
    if (order === "time") {
      const series =
        Number(!!a.execution?.recurrence) - Number(!!b.execution?.recurrence);
      if (series) return series;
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

export const priorityLabel = {
  high: "高优先级",
  medium: "中优先级",
  low: "低优先级",
};

/** Add headings without moving tasks out of the user's chosen sort order. */
export function taskGroups(
  ordered: readonly Task[],
  order: TaskOrder,
  today: string,
) {
  const groups: { label: string; tasks: Task[] }[] = [];
  for (const task of ordered) {
    const date = nextDate(task);
    const label =
      task.status === "done"
        ? "已完成"
        : order === "priority"
          ? priorityLabel[task.priority]
          : task.execution?.recurrence
            ? "重复计划"
            : date === "9999-12-31"
              ? "未安排日期"
              : date < today
                ? "此前计划"
                : date === today
                  ? "今天"
                  : "接下来";
    if (groups.at(-1)?.label !== label) groups.push({ label, tasks: [] });
    groups.at(-1)!.tasks.push(task);
  }
  return groups;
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
      if (task.status === "done")
        return (
          task.date === date ||
          (!!task.completedAt && localDate(new Date(task.completedAt)) === date)
        );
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
