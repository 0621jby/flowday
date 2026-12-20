import { stateSchema, type AppState } from "../core/model";
import { validateWorkspace } from "../cloud/validation";
import {
  addDays,
  applyCalendarChange,
  fillDay,
  parseDay,
} from "../planning/calendar";
import { clockTime } from "../planning/scheduler";
import { coachClock } from "./context";
import { isPending } from "../core/execution";
import { goalStatus } from "../core/goals";
import { materializeOccurrence } from "../core/recurrence";
import { planBudget } from "./guidance";
import { compileTaskAction } from "./task-action";
import {
  captureRowsSchema,
  proposalSchema,
  type CoachProposal,
  type CoachAdvice,
  type CoachInput,
} from "./schema";

export function selectCaptureRows(
  proposal: CoachProposal,
  input: unknown,
): CoachProposal {
  if (proposal.input.mode !== "capture") {
    if (input !== undefined) throw new Error("只有整理清单可以选择新增任务。");
    return proposal;
  }
  const parsed = captureRowsSchema.safeParse(input);
  if (!parsed.success)
    throw new Error("请勾选需要添加的任务，检查标题、日期和时长。");
  const seen = new Set<number>();
  const steps = parsed.data.map(({ index, date, ...fields }) => {
    const source = proposal.advice.steps[index];
    if (!source || seen.has(index))
      throw new Error("清单内容已变化，请重新整理。");
    seen.add(index);
    const dayOffset = (Date.parse(date) - Date.parse(proposal.day)) / 86400000;
    if (dayOffset < 0 || dayOffset > 60)
      throw new Error("任务日期请选今天到 60 天内。");
    return { ...source, ...fields, dayOffset };
  });
  return { ...proposal, advice: { ...proposal.advice, steps } };
}

export function compileProposal(
  state: AppState,
  proposal: CoachProposal,
  now = new Date(),
) {
  const p = proposalSchema.parse(proposal);
  const advice = p.advice;
  const input = p.input;
  if (p.revision !== state.revision)
    throw new Error("数据已变化，请重新生成建议，避免覆盖已有更改。");
  if (now.getTime() > p.expiresAt) throw new Error("建议已过期，请重新生成。");
  const currentClock = coachClock(input.timezone, now);
  if (input.latestDate) {
    parseDay(input.latestDate);
    if (input.latestDate < currentClock.day)
      throw new Error("本次最晚安排日期已过去，请重新选择。");
  }
  const clock = coachClock(input.timezone, new Date(p.createdAt));
  if (currentClock.day !== p.day)
    throw new Error("日期已变化，请重新生成今天的建议。");
  if (p.taskAction) {
    if (input.mode !== "plan") throw new Error("任务操作仅在调整计划中可用。");
    return compileTaskAction(
      state,
      p.taskAction,
      { ...p, latestDate: input.latestDate },
      currentClock,
    );
  }
  if (
    (input.mode === "profile" || input.mode === "ask") &&
    (advice.stages.length ||
      advice.steps.length ||
      advice.moves.length ||
      advice.scheduleTaskIds.length ||
      advice.goalTitle ||
      advice.goalDescription ||
      advice.adjustPlan)
  )
    throw new Error(
      input.mode === "ask"
        ? "教练问答不能修改工作区。"
        : "执行画像不能修改工作区。",
    );
  if (input.mode === "profile" || input.mode === "ask")
    return { state, impact: [], hasChanges: false };
  if (input.mode === "capture" && (advice.adjustPlan || advice.goalDescription))
    throw new Error("整理清单只能新增待办任务。");
  if (input.mode !== "goal" && (advice.goalTitle || advice.stages.length))
    throw new Error("当前求助不能额外创建目标。");
  if (
    input.mode !== "plan" &&
    (advice.moves.length || advice.scheduleTaskIds.length)
  )
    throw new Error("改期和排程仅能在计划调整中预览确认。");
  if (
    input.mode === "goal" &&
    (advice.steps.length || (!advice.goalTitle && advice.stages.length))
  )
    throw new Error("目标拆解格式不完整。");
  let next = structuredClone(state);
  const impact: string[] = [];
  let index = 0;
  const goalId =
    input.goalId ??
    (advice.goalTitle
      ? `ai-${p.id}-goal`
      : (state.tasks.find((t) => t.id === input.taskId)?.goalId ?? null));
  if (input.goalId) {
    const target = state.goals.find((g) => g.id === input.goalId);
    if (!target) throw new Error("目标已不存在。");
    if (input.mode === "goal" && advice.stages.length) {
      if (goalStatus(target) !== "active")
        throw new Error("目标已结束，请选择进行中的目标。");
      impact.push(`添加到目标：${target.title}`);
    }
  }
  const allTasks = [
    ...advice.stages.flatMap((stage) =>
      stage.tasks.map((t) => ({
        ...t,
        notes: `阶段：${stage.title}\n${t.notes}`,
      })),
    ),
    ...advice.steps,
  ];
  if (allTasks.length > 16) throw new Error("建议任务过多，请缩小目标范围。");
  if (advice.goalTitle && !input.goalId) {
    next.goals.push({
      id: goalId!,
      title: advice.goalTitle,
      description: advice.goalDescription ?? "",
      color: "green",
      targetDate: allTasks.length
        ? addDays(p.day, Math.max(...allTasks.map((t) => t.dayOffset)))
        : "",
    });
    impact.push(`新建目标：${advice.goalTitle}`);
  }
  const newIds: string[] = [];
  for (const task of allTasks) {
    const id = `ai-${p.id}-${index++}`;
    newIds.push(id);
    const date = addDays(p.day, task.dayOffset);
    if (task.recurrence && input.mode !== "goal")
      throw new Error("只在目标拆解中创建重复规则。");
    next.tasks.push({
      id,
      title: task.title,
      notes: task.notes,
      minutes: task.minutes,
      priority: task.priority,
      date,
      goalId,
      createdAt: p.createdAt,
      completedAt: null,
      status: "todo",
      ...(task.recurrence && {
        execution: {
          recurrence: { frequency: "daily", interval: 1, seriesId: id },
        },
      }),
    });
    impact.push(
      `新增：${task.title} · ${task.minutes}分钟 · ${date}${task.recurrence ? "起每天重复" : " · 一次性行动"}`,
    );
  }
  if (input.mode === "help" && allTasks.length)
    impact.push("原任务保持不变；新增小行动不代表原任务已经完成。");
  if (input.mode === "capture") {
    return {
      state: validateWorkspace(next),
      impact,
      hasChanges: allTasks.length > 0,
    };
  }
  const moveIds = new Set<string>();
  for (const move of advice.moves) {
    if (moveIds.has(move.taskId)) throw new Error("同一任务存在重复改期建议。");
    moveIds.add(move.taskId);
    next = materializeOccurrence(next, move.taskId, p.day);
    const task = next.tasks.find((t) => t.id === move.taskId);
    if (!task || !isPending(task))
      throw new Error("AI 引用了不存在或已完成的任务。");
    if (next.session?.taskId === task.id)
      throw new Error("正在专注的任务不能改期。");
    if (next.blocks.some((b) => b.taskId === task.id)) {
      const existing = next.blocks.find((b) => b.taskId === task.id)!;
      if (
        existing.date < clock.day ||
        (existing.date === clock.day && existing.start <= clock.minute)
      )
        throw new Error("已开始或过去的时间块不能由 AI 改期，请手动处理。");
      if (!input.allowReplan)
        throw new Error("建议涉及已有时间块，请允许调整已有计划后重新生成。");
      next = applyCalendarChange(
        next,
        { type: "unschedule", taskId: task.id },
        clock.wall,
      );
      impact.push(`移出原时间块：${task.title}`);
    }
    const date = addDays(p.day, move.dayOffset);
    next = applyCalendarChange(
      next,
      { type: "date", taskId: task.id, date },
      clock.wall,
    );
    impact.push(`改期：${task.title} · ${task.date || "未定日期"} → ${date}`);
  }
  const selected = new Set([
    ...advice.scheduleTaskIds,
    ...(input.mode === "plan"
      ? newIds.filter(
          (id) => next.tasks.find((t) => t.id === id)?.date === p.day,
        )
      : []),
  ]);
  const rebook = new Set<string>();
  for (const id of selected) {
    const projected = materializeOccurrence(next, id, p.day);
    const task = projected.tasks.find((t) => t.id === id);
    if (!task || !isPending(task)) throw new Error("AI 排程引用无效任务。");
    if (task.date !== p.day)
      throw new Error("排程任务不属于今天，请先提出明确的改期建议。");
    const existing = next.blocks.find((b) => b.taskId === id);
    if (existing) {
      if (
        !input.allowReplan ||
        existing.locked ||
        next.session?.taskId === id ||
        existing.start <= clock.minute
      )
        continue;
      next = applyCalendarChange(
        next,
        { type: "unschedule", taskId: id },
        clock.wall,
      );
      rebook.add(id);
      impact.push(`重新安排：${task.title}`);
    }
  }
  const budget = input.mode === "plan" ? planBudget(input.choices) : undefined;
  const result = fillDay(next, p.day, clock.wall, selected, budget);
  if (
    [...rebook].some(
      (id) => !result.blocks.some((block) => block.taskId === id),
    )
  )
    throw new Error(
      "已有预约缺少可替代时段。原计划保留，请缩小调整范围后重试。",
    );
  for (const block of result.blocks) {
    next = applyCalendarChange(
      next,
      { type: "schedule", ...block, date: p.day },
      clock.wall,
    );
    impact.push(
      `预约：${next.tasks.find((t) => t.id === block.taskId)!.title} · ${clockTime(block.start)}–${clockTime(block.end)}`,
    );
  }
  for (const deferred of result.deferred)
    impact.push(
      `未预约：${materializeOccurrence(next, deferred.taskId, p.day).tasks.find((t) => t.id === deferred.taskId)?.title ?? deferred.taskId}（${deferred.reason}，保留待办）`,
    );
  if (budget !== undefined)
    impact.push(
      `本次预约与缓冲使用 ${result.used} / ${budget} 分钟，已保留的时间块不计入本次额度。`,
    );
  validateWorkspace(next);
  if (
    state.blocks.some(
      (old) =>
        old.date === p.day &&
        old.start <= currentClock.minute &&
        !next.blocks.some(
          (block) =>
            block.taskId === old.taskId &&
            block.date === old.date &&
            block.start === old.start &&
            block.end === old.end,
        ),
    )
  )
    throw new Error("已有预约已经开始，请重新生成建议。");
  if (input.latestDate) {
    const affected = new Set([
      ...newIds,
      ...advice.moves.map((m) => m.taskId),
      ...advice.scheduleTaskIds,
    ]);
    if (
      next.tasks.some((t) => affected.has(t.id) && t.date > input.latestDate!)
    )
      throw new Error(
        "建议超出你指定的最晚安排日期，请减少范围或补充可用时间后重新生成。",
      );
  }
  if (
    next.blocks.some(
      (b) =>
        b.date === p.day &&
        b.start <= currentClock.minute &&
        !state.blocks.some((old) => JSON.stringify(old) === JSON.stringify(b)),
    )
  )
    throw new Error("建议预约的开始时间已过去，请重新生成，不会静默更换时间。");
  return {
    state: stateSchema.parse(next),
    impact,
    hasChanges: JSON.stringify(next) !== JSON.stringify(state),
  };
}
export function makeProposal(
  state: AppState,
  input: CoachInput,
  advice: CoachAdvice,
  now = new Date(),
): CoachProposal {
  // A follow-up needs history only for generation. Do not repeat earlier
  // questions in every signed response or its cached copy.
  const { history: _history, ...request } = input;
  return {
    id: crypto.randomUUID(),
    revision: state.revision,
    createdAt: now.toISOString(),
    expiresAt: now.getTime() + 10 * 60 * 1000,
    day: coachClock(input.timezone, now).day,
    input: request,
    advice,
  };
}
