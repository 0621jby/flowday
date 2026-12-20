import { localDate, type AppState, type Task } from "../core/model";

// Split appointments may refer to the same task more than once. Once complete,
// its history belongs to the actual completion day, just like CalendarCompleted.
export function calendarTasksByDay(
  tasks: readonly Task[],
  blocks: AppState["blocks"],
) {
  const days = new Map<string, Map<string, Task>>();
  const byId = new Map<string, Task>();
  const add = (day: string, task: Task) => {
    if (!day) return;
    let bucket = days.get(day);
    if (!bucket) days.set(day, (bucket = new Map()));
    bucket.set(task.id, task);
  };
  for (const task of tasks) {
    if (task.execution?.recurrence || task.execution?.abandonedAt) continue;
    if (task.status === "done") {
      add(
        task.completedAt ? localDate(new Date(task.completedAt)) : task.date,
        task,
      );
    } else {
      byId.set(task.id, task);
      add(task.date, task);
    }
  }
  for (const block of blocks) {
    const task = byId.get(block.taskId);
    if (task) add(block.date, task);
  }
  return days;
}
