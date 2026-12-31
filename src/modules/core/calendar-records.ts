import {
  blockKey,
  localDate,
  type AppState,
  type CalendarRecord,
  type Task,
} from "./model";
import { dayAvailability } from "../planning/availability";
import { fixedTimesForDay } from "../planning/fixed-times";

type Block = AppState["blocks"][number];
const slotKey = (slot: CalendarRecord) =>
  [slot.date, slot.start, slot.end].join("/");

// Active blocks reserve time. These snapshots belong to the task and are
// never fed back to scheduling, capacity calculations or the AI prompt.
export function archiveSlots(task: Task, blocks: Block[], moved = false) {
  if (!blocks.length) return;
  const history = new Map(
    task.execution?.calendarHistory?.map((s) => [slotKey(s), s]),
  );
  for (const { taskId, ...slot } of blocks) {
    if (taskId !== task.id) continue;
    history.set(slotKey(slot), moved ? { ...slot, moved: true } : slot);
  }
  task.execution = {
    ...task.execution,
    calendarHistory: [...history.values()],
  };
}

// A quick uncheck should restore the original reservations (including locks)
// without overwriting anything added since completion.
export function restoreSlots(state: AppState, task: Task) {
  const history = task.execution?.calendarHistory;
  if (!history?.length) return;
  const remaining: CalendarRecord[] = [];
  for (const slot of history) {
    if (slot.moved) {
      remaining.push(slot);
      continue;
    }
    const { date, start, end } = slot;
    const available = dayAvailability(state, date);
    const other = state.blocks.filter((b) => b.date === date);
    const collides =
      other.some((b) => start < b.end && end > b.start) ||
      fixedTimesForDay(state, date).some((b) => start < b.end && end > b.start);
    const block = { ...slot, taskId: task.id };
    if (
      collides ||
      start < available.start ||
      end > available.end ||
      (task.execution?.dueDate && date > task.execution.dueDate) ||
      other.reduce((sum, b) => sum + b.end - b.start, end - start) >
        available.capacity ||
      state.blocks.some((b) => blockKey(b) === blockKey(block)) ||
      state.tasks.some((t) => t.execution?.parentId === task.id)
    ) {
      remaining.push({ ...slot, moved: true });
    } else state.blocks.push(block);
  }
  if (remaining.length) task.execution!.calendarHistory = remaining;
  else {
    delete task.execution!.calendarHistory;
    if (!Object.keys(task.execution!).length) delete task.execution;
  }
}

// Keep the elapsed appointment when a missed task is replanned by dragging,
// editing or an automatic plan. An explicit unschedule still removes a slot.
export function keepElapsedSlots(before: AppState, next: AppState, now: Date) {
  if (!before.blocks.length || !next.blocks.length) return next;
  const day = localDate(now),
    minute = now.getHours() * 60 + now.getMinutes();
  const key = (block: Block) => JSON.stringify([block.taskId, slotKey(block)]);
  const oldKeys = new Set(before.blocks.map(key));
  const changedTasks = new Set(
    next.blocks.filter((b) => !oldKeys.has(key(b))).map((b) => b.taskId),
  );
  if (!changedTasks.size) return next;
  const keys = new Set(next.blocks.map(key));
  const moved = new Map<string, Block[]>();
  for (const block of before.blocks) {
    if (
      !changedTasks.has(block.taskId) ||
      keys.has(key(block)) ||
      block.date > day ||
      (block.date === day && block.end > minute)
    )
      continue;
    const slots = moved.get(block.taskId) ?? [];
    slots.push(block);
    moved.set(block.taskId, slots);
  }
  if (!moved.size) return next;
  return {
    ...next,
    tasks: next.tasks.map((task) => {
      const slots = moved.get(task.id);
      if (!slots) return task;
      const updated = { ...task };
      archiveSlots(updated, slots, true);
      return updated;
    }),
  };
}

export type CalendarTrace = CalendarRecord & {
  taskId: string;
  record: true;
  id: string;
};
export function calendarTraces(tasks: readonly Task[]) {
  const days = new Map<string, CalendarTrace[]>();
  for (const task of tasks) {
    for (const slot of task.execution?.calendarHistory ?? []) {
      const list = days.get(slot.date) ?? [];
      list.push({
        ...slot,
        record: true,
        taskId: task.id,
        id: JSON.stringify(["record", task.id, slotKey(slot)]),
      });
      days.set(slot.date, list);
    }
  }
  return days;
}

export function recordLabel(task: Task, slot: CalendarRecord) {
  return slot.moved
    ? "原计划"
    : task.status === "done"
      ? "已完成"
      : task.execution?.abandonedAt
        ? "已跳过"
        : "原计划";
}
