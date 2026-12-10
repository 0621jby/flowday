import type { AppState, Goal, Task } from "./model";
import { removeTaskLinks } from "./execution";

export type GoalStatus = NonNullable<Goal["status"]>;
export type GoalProgress = {
  completed: number;
  total: number;
  habitDays?: number;
};

export const goalStatusLabels: Record<GoalStatus, string> = {
  active: "进行中",
  completed: "已完成",
  archived: "已结束",
};

export function goalStatus(goal: Goal): GoalStatus {
  return goal.status ?? "active";
}

export function goalMilestones(tasks: readonly Task[]) {
  const parents = new Set(tasks.map((task) => task.execution?.parentId));
  const progress = new Map<string, GoalProgress>();
  const habitDays = new Map<string, Set<string>>();
  for (const task of tasks) {
    if (!task.goalId || parents.has(task.id) || task.execution?.abandonedAt)
      continue;
    if (task.execution?.recurrence) continue;
    if (task.execution?.occurrence) {
      if (task.status === "done") {
        const dates = habitDays.get(task.goalId) ?? new Set<string>();
        dates.add(task.execution.occurrence.date);
        habitDays.set(task.goalId, dates);
      }
      continue;
    }
    const count = progress.get(task.goalId) ?? { completed: 0, total: 0 };
    count.total++;
    if (task.status === "done") count.completed++;
    progress.set(task.goalId, count);
  }
  for (const [id, dates] of habitDays)
    progress.set(id, {
      ...(progress.get(id) ?? { completed: 0, total: 0 }),
      habitDays: dates.size,
    });
  return progress;
}

export function removeGoal(
  state: AppState,
  expected: Goal,
  deleteTasks: boolean,
): AppState {
  const current = state.goals.find((g) => g.id === expected.id);
  if (JSON.stringify(current) !== JSON.stringify(expected))
    throw new Error("这个目标已在其他地方修改，请重新打开后确认删除。");
  const taskIds = new Set(
    state.tasks.filter((t) => t.goalId === expected.id).map((t) => t.id),
  );
  if (deleteTasks && state.session && taskIds.has(state.session.taskId))
    throw new Error(
      "关联任务正在专注，请先结束专注，再一起删除；也可以选择保留关联任务。",
    );
  return {
    ...state,
    goals: state.goals.filter((g) => g.id !== expected.id),
    tasks: deleteTasks
      ? removeTaskLinks(state.tasks, taskIds)
      : state.tasks.map((t) =>
          taskIds.has(t.id) ? { ...t, goalId: null } : t,
        ),
    blocks: deleteTasks
      ? state.blocks.filter((b) => !taskIds.has(b.taskId))
      : state.blocks,
    // Execution history survives deletion, matching single-task deletion.
  };
}
