import { validateWorkspace } from "../cloud/validation";
import {
  executionCommand,
  isPending,
  removeTaskLinks,
} from "../core/execution";
import { materializeOccurrence } from "../core/recurrence";
import { blockKey, type AppState, type Task } from "../core/model";
import { applyCalendarChange } from "../planning/calendar";
import { clockTime } from "../planning/scheduler";
import type { coachClock } from "./context";
import type { TaskAction } from "./schema";

export function compileTaskAction(
  state: AppState,
  action: TaskAction,
  proposal: { id: string; createdAt: string; latestDate?: string },
  clock: ReturnType<typeof coachClock>,
) {
  const impact: string[] = [];
  let next: AppState;
  if (action.kind === "create") {
    const task: Task = {
      id: `ai-${proposal.id}-0`,
      title: action.title,
      notes: "",
      date: action.date ?? clock.day,
      minutes: action.minutes ?? 30,
      priority: action.priority ?? "medium",
      goalId: null,
      status: "todo",
      completedAt: null,
      createdAt: proposal.createdAt,
    };
    next = { ...state, tasks: [...state.tasks, task] };
    impact.push(`新增：${task.title} · ${task.minutes} 分钟`);
    if (action.start === undefined) impact.push(`计划日期：${task.date}`);
    else {
      const end = action.start + (action.duration ?? task.minutes);
      next = applyCalendarChange(
        next,
        {
          type: "schedule",
          taskId: task.id,
          date: task.date,
          start: action.start,
          end,
        },
        clock.wall,
      );
      impact.push(
        `预约：${task.date} ${clockTime(action.start)}–${clockTime(end)}`,
      );
    }
  } else {
    state = materializeOccurrence(state, action.taskId, clock.day);
    const task = state.tasks.find((item) => item.id === action.taskId);
    if (!task || !isPending(task))
      throw new Error("这项任务已结束或不存在，请在所有任务里处理。");
    if (state.session?.taskId === task.id)
      throw new Error("请先结束这项任务的专注。");
    const blocks = state.blocks.filter((block) => block.taskId === task.id);
    const changesCalendar =
      action.kind === "delete" ||
      action.date !== undefined ||
      action.start !== undefined;
    if (
      changesCalendar &&
      blocks.some(
        (block) =>
          block.locked ||
          block.date < clock.day ||
          (block.date === clock.day && block.start <= clock.minute),
      )
    )
      throw new Error(
        "这项任务含有锁定、已开始或已过的预约，请在任务详情里处理。",
      );
    if (action.kind === "delete") {
      if (task.execution?.occurrence) {
        next = executionCommand(
          structuredClone(state),
          task.id,
          "abandon",
          Date.parse(proposal.createdAt),
        );
        next.executionLog!.at(-1)!.id = `ai-${proposal.id}-skip`;
        validateWorkspace(next);
        return {
          state: next,
          impact: [`跳过本次：${task.title} · ${task.date}`],
          hasChanges: true,
        };
      }
      const related = state.tasks.filter(
        (item) =>
          item.execution?.parentId === task.id ||
          item.execution?.dependencies?.includes(task.id),
      ).length;
      next = {
        ...state,
        tasks: removeTaskLinks(state.tasks, new Set([task.id])),
        blocks: state.blocks.filter((block) => block.taskId !== task.id),
      };
      impact.push(`删除：${task.title}。执行记录保留。`);
      if (blocks.length) impact.push(`移除该任务的 ${blocks.length} 段预约。`);
      if (related)
        impact.push(`解除与 ${related} 项任务的关联，保留这些任务。`);
    } else {
      if (changesCalendar && blocks.length > 1)
        throw new Error("这项任务有多段预约，请在日历选择要修改的那一段。");
      const revised: Task = {
        ...task,
        title: action.title ?? task.title,
        minutes: action.minutes ?? task.minutes,
        priority: action.priority ?? task.priority,
      };
      next = {
        ...state,
        tasks: state.tasks.map((item) =>
          item.id === task.id ? revised : item,
        ),
      };
      if (revised.title !== task.title)
        impact.push(`改名：${task.title} → ${revised.title}`);
      if (revised.minutes !== task.minutes)
        impact.push(`估时：${task.minutes} → ${revised.minutes} 分钟`);
      if (revised.priority !== task.priority) {
        const priority = { high: "高", medium: "中", low: "低" };
        impact.push(
          `优先级：${priority[task.priority]} → ${priority[revised.priority]}`,
        );
      }
      if (changesCalendar) {
        const block = blocks[0];
        const date = action.date ?? block?.date ?? (task.date || clock.day);
        const start = action.start;
        if (start === undefined) {
          next = applyCalendarChange(
            next,
            { type: "date", taskId: task.id, date },
            clock.wall,
          );
          if (date !== (block?.date ?? task.date))
            impact.push(
              `改期：${block?.date ?? (task.date || "未定日期")} → ${date}`,
            );
        } else {
          const end =
            start +
            (action.duration ??
              action.minutes ??
              (block ? block.end - block.start : task.minutes));
          next = applyCalendarChange(
            next,
            {
              type: "schedule",
              taskId: task.id,
              date,
              start,
              end,
              blockId: block && blockKey(block),
            },
            clock.wall,
          );
          if (
            !block ||
            block.date !== date ||
            block.start !== start ||
            block.end !== end
          )
            impact.push(
              `调整预约：${date} ${clockTime(start)}–${clockTime(end)}`,
            );
        }
      }
    }
  }
  const latestDate = proposal.latestDate;
  if (action.kind !== "delete" && action.date && action.date < clock.day)
    throw new Error("请选择今天或之后的日期。");
  if (
    action.kind !== "delete" &&
    latestDate &&
    next.tasks.some(
      (task) =>
        task.id ===
          (action.kind === "create" ? `ai-${proposal.id}-0` : action.taskId) &&
        task.date > latestDate,
    )
  )
    throw new Error("建议超出你指定的最晚安排日期。");
  const checked = validateWorkspace(next);
  return {
    state: impact.length ? checked : state,
    impact,
    hasChanges: impact.length > 0,
  };
}
