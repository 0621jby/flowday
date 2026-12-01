import { isPending } from "../core/execution";
import { localDate, type AppState } from "../core/model";
import { calendarBlockElapsed, weekDays } from "./calendar";

export type CalendarTaskScope = "day" | "week" | "all";

export function calendarTaskPool(state: AppState, now: Date) {
  const today = localDate(now);
  const minute = now.getHours() * 60 + now.getMinutes();
  const parents = new Set(state.tasks.map((task) => task.execution?.parentId));
  const blocks = new Map<string, AppState["blocks"]>();
  for (const block of state.blocks) {
    const existing = blocks.get(block.taskId);
    if (existing) existing.push(block);
    else blocks.set(block.taskId, [block]);
  }
  return state.tasks.flatMap((task) => {
    if (
      !isPending(task) ||
      parents.has(task.id) ||
      task.id === state.session?.taskId
    )
      return [];
    const segments = blocks.get(task.id) ?? [];
    const unallocated =
      task.minutes -
      segments.reduce((total, block) => total + block.end - block.start, 0);
    const missed = segments.filter((block) =>
      calendarBlockElapsed(block, today, minute),
    );
    const toMove =
      unallocated >= 5
        ? undefined
        : missed
            .filter((block) => !block.locked)
            .sort(
              (a, b) => a.date.localeCompare(b.date) || a.start - b.start,
            )[0];
    const minutes = toMove ? toMove.end - toMove.start : unallocated;
    if (minutes < 5) return [];
    const dates = [
      task.date,
      task.execution?.dueDate,
      ...segments.map((b) => b.date),
    ].filter((day): day is string => !!day);
    return [
      {
        task,
        minutes,
        toMove,
        dates,
        overdue: missed.length > 0 || dates.some((day) => day < today),
      },
    ];
  });
}

export type CalendarTaskOption = ReturnType<typeof calendarTaskPool>[number];

export function filterCalendarTaskScope(
  options: CalendarTaskOption[],
  scope: CalendarTaskScope,
  date: string,
  today: string,
) {
  if (scope === "all") return options;
  const days = new Set(scope === "day" ? [date] : weekDays(date));
  const carriesOver = days.has(today);
  return options.filter(
    ({ dates, overdue }) =>
      ((scope === "week" || date === today) && !dates.length) ||
      dates.some((day) => days.has(day)) ||
      (carriesOver && overdue),
  );
}
