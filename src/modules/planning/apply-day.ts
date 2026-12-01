import { isPending } from "../core/execution";
import {
  blockKey,
  localDate,
  taskKinds,
  type AppState,
  type Task,
} from "../core/model";
import { orderTasks } from "../core/task-order";
import { applyCalendarChange, assertCalendarSlot, parseDay } from "./calendar";

export const maxApplyDays = 14;

export type DayApplyEdits = Record<
  string,
  { start?: number; taskId?: string | null }
>;
type DayApplyRow = {
  id: string;
  date: string;
  label: string;
  start: number;
  end: number;
  taskId?: string;
  options: Task[];
  issue?: string;
};

export function previewDayApply(
  state: AppState,
  source: string,
  dates: string[],
  edits: DayApplyEdits = {},
  now = new Date(),
) {
  parseDay(source);
  const today = localDate(now);
  const days = [...new Set(dates)].sort();
  if (!days.length || days.length > maxApplyDays)
    throw new Error(`请选择 1–${maxApplyDays} 个日期。`);
  for (const date of days) {
    parseDay(date);
    if (date < today || date === source)
      throw new Error("请选择今天或之后的其他日期。");
  }

  const tasks = new Map(state.tasks.map((task) => [task.id, task]));
  const goals = new Map(state.goals.map((goal) => [goal.id, goal.title]));
  const slots = state.blocks
    .filter((block) => block.date === source && tasks.has(block.taskId))
    .sort((a, b) => a.start - b.start);
  if (!slots.length) throw new Error("这一天还没有可套用的任务时间块。");

  const occupiedTasks = new Set(state.blocks.map((block) => block.taskId));
  const parentIds = new Set(
    state.tasks.map((task) => task.execution?.parentId),
  );
  const eligible = orderTasks(
    state.tasks.filter(
      (task) =>
        isPending(task) &&
        task.id !== state.session?.taskId &&
        !occupiedTasks.has(task.id) &&
        !parentIds.has(task.id),
    ),
  );
  const chosenManually = new Set(
    Object.values(edits).map((edit) => edit.taskId),
  );
  const used = new Set<string>();
  let working = state;
  const rows: DayApplyRow[] = [];
  for (const date of days) {
    const daySlots = slots
      .map((slot) => {
        const id = `${date}:${blockKey(slot)}`;
        return { id, slot, start: edits[id]?.start ?? slot.start };
      })
      .sort((a, b) => a.start - b.start);
    for (const { slot, id, start } of daySlots) {
      const origin = tasks.get(slot.taskId)!;
      const kind = origin.execution?.kind;
      const label =
        (origin.goalId && goals.get(origin.goalId)) ||
        (kind && taskKinds[kind]) ||
        origin.title;
      const end = start + slot.end - slot.start;
      const chosen = edits[id]?.taskId;
      const sameGroup = eligible.filter(
        (task) =>
          !used.has(task.id) &&
          (chosen === task.id || !chosenManually.has(task.id)) &&
          (origin.goalId
            ? task.goalId === origin.goalId
            : !!kind && !task.goalId && task.execution?.kind === kind) &&
          (!task.date || task.date === date || task.date < today) &&
          (!task.execution?.dueDate || task.execution.dueDate >= date),
      );
      const options = sameGroup
        .filter((task) => task.minutes <= end - start)
        .sort(
          (a, b) =>
            Number(b.date === date) - Number(a.date === date) ||
            (a.execution?.dueDate || "9999-12-31").localeCompare(
              b.execution?.dueDate || "9999-12-31",
            ),
        );
      const row: DayApplyRow = { id, date, label, start, end, options };
      rows.push(row);
      if (chosen === null) {
        row.issue = "已跳过";
        continue;
      }
      try {
        assertCalendarSlot(working, row, now);
      } catch (error) {
        row.issue = (error as Error).message;
        continue;
      }
      const candidates = chosen
        ? options.filter((task) => task.id === chosen)
        : options;
      for (const task of candidates) {
        try {
          working = applyCalendarChange(
            working,
            { type: "schedule", taskId: task.id, date, start, end },
            now,
          );
          row.taskId = task.id;
          row.issue = undefined;
          used.add(task.id);
          break;
        } catch (error) {
          row.issue = (error as Error).message;
        }
      }
      if (!row.taskId && !row.issue)
        row.issue = chosen
          ? "所选任务已不可用，请重选。"
          : sameGroup.length
            ? "任务时长超过这个时段。"
            : "暂无合适的待办。";
    }
  }
  return { revision: state.revision, rows };
}

export type DayApplyPreview = ReturnType<typeof previewDayApply>;

export function confirmDayApply(
  state: AppState,
  preview: DayApplyPreview,
  now = new Date(),
) {
  if (state.revision !== preview.revision)
    throw new Error("日历已更新，请重新预览后再确认。");
  let next = state;
  const assigned = new Set(state.blocks.map((block) => block.taskId));
  for (const row of preview.rows) {
    if (!row.taskId) continue;
    if (assigned.has(row.taskId))
      throw new Error("有任务已被安排，请重新预览。");
    next = applyCalendarChange(
      next,
      {
        type: "schedule",
        taskId: row.taskId,
        date: row.date,
        start: row.start,
        end: row.end,
      },
      now,
    );
    assigned.add(row.taskId);
  }
  return next;
}
