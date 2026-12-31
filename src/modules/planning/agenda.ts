import { localDate, type AppState, type Task } from "../core/model";

// Count a task once per day. A time record stays on its planned date,
// while the completion itself belongs to the actual completion date.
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
    if (task.execution?.recurrence) continue;
    for (const slot of task.execution?.calendarHistory ?? [])
      add(slot.date, task);
    if (task.execution?.abandonedAt) continue;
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
