import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, Plus, Sparkles, Target } from "lucide-react";
import { GoalBadge } from "./goal-badge";
import { cloudData, type Account } from "@/modules/cloud/client";
import {
  goalMilestones,
  goalStatus,
  goalStatusLabels,
  type GoalProgress,
} from "@/modules/core/goals";
import type { AppState, Goal, Task } from "@/modules/core/model";
import { InkCheck } from "./paper-art";

const noMilestones: GoalProgress = { completed: 0, total: 0 };
// Reuse the last confirmed counts only while this account and revision are mounted.
// Revalidate on entry as usual without flashing an empty bar on every tab change.
const progressCache = new WeakMap<
  Account,
  {
    revision: number;
    counts: Record<string, GoalProgress>;
  }
>();

export function GoalsView({
  state,
  today,
  todayTasks,
  onCheck,
  pendingTaskIds,
  account,
  onCreate,
  onOpen,
  onEdit,
  onAdd,
  onCoach,
}: {
  state: AppState;
  today: string;
  todayTasks: Task[];
  onCheck: (task: Task) => void;
  pendingTaskIds: Set<string>;
  account?: Account;
  onCreate: () => void;
  onOpen: (goal: Goal) => void;
  onEdit: (goal: Goal) => void;
  onAdd: (goal: Goal, daily?: boolean) => void;
  onCoach?: (goal: Goal) => void;
}) {
  const localProgress = useMemo(
    () => goalMilestones(state.tasks),
    [state.tasks],
  );
  const todayRepeats = todayTasks.filter(
    (task) => task.execution?.occurrence && task.date === today,
  );
  const [remoteProgress, setRemoteProgress] = useState<
    Record<string, GoalProgress> | undefined
  >(() => {
    const last = account && progressCache.get(account);
    return last?.revision === state.revision ? last.counts : undefined;
  });
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!account) return;
    let current = true;
    setFailed(false);
    void cloudData<Record<string, GoalProgress>>(account, {
      kind: "goal-progress",
    })
      .then((counts) => {
        if (!current) return;
        progressCache.set(account, { revision: state.revision, counts });
        setRemoteProgress(counts);
      })
      .catch(() => {
        if (current) setFailed(true);
      });
    return () => {
      current = false;
    };
  }, [account, state.revision, attempt]);

  const active = state.goals.filter((goal) => goalStatus(goal) === "active");
  const closed = state.goals.filter((goal) => goalStatus(goal) !== "active");
  function card(goal: Goal) {
    const status = goalStatus(goal);
    const counts = account
      ? remoteProgress &&
        (Object.hasOwn(remoteProgress, goal.id)
          ? remoteProgress[goal.id]
          : noMilestones)
      : (localProgress.get(goal.id) ?? noMilestones);
    const due =
      status === "active" && goal.targetDate && goal.targetDate <= today;
    const repeats =
      status === "active"
        ? todayRepeats.filter((task) => task.goalId === goal.id)
        : [];
    const checked = repeats.filter((task) => task.status === "done").length;
    return (
      <article
        className="panel goal-card"
        data-color={goal.color}
        key={goal.id}
      >
        <button
          className="goal-card-main"
          aria-label={`查看目标 ${goal.title}`}
          onClick={() => onOpen(goal)}
        >
          <div className="goal-title">
            <GoalBadge color={goal.color} />
            <h2>{goal.title}</h2>
            <span className="goal-status">{goalStatusLabels[status]}</span>
            <ArrowUpRight className="goal-arrow" size={17} />
          </div>
          {goal.description && <p>{goal.description}</p>}
          {(!counts || counts.total > 0) && (
            <>
              <div className="goal-meta">
                <span>里程碑</span>
                <strong>
                  {counts ? `${counts.completed} / ${counts.total}` : "—"}
                </strong>
              </div>
              <div className="capacity-track goal-ink-track" aria-hidden="true">
                {counts && (
                  <span
                    style={{
                      width: `${(counts.completed / counts.total) * 100}%`,
                    }}
                  >
                    {!!counts?.completed && (
                      <svg viewBox="0 0 20 20" aria-hidden="true">
                        <path
                          d="M10 16V9c-6 0-7-5-7-5 4 0 7 2 7 5 1-5 4-7 8-7-1 5-3 7-8 8"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          strokeLinecap="round"
                        />
                      </svg>
                    )}
                  </span>
                )}
              </div>
            </>
          )}
          {goal.targetDate && (
            <small>
              {due
                ? goal.targetDate === today
                  ? "今天到期"
                  : "已到期"
                : "目标日期"}{" "}
              <time dateTime={goal.targetDate}>{goal.targetDate}</time>
            </small>
          )}
        </button>
        {(repeats.length > 0 || !!counts?.habitDays) && (
          <div className="goal-checkins">
            <div className="checkin-summary">
              {repeats.length > 0 && (
                <strong>
                  今日打卡 {checked} / {repeats.length}
                </strong>
              )}
              {!!counts?.habitDays && (
                <span>累计打卡 {counts.habitDays} 天</span>
              )}
            </div>
            {repeats.map((task) => (
              <button
                key={task.id}
                type="button"
                className="goal-checkin"
                disabled={
                  pendingTaskIds.has(task.id) ||
                  pendingTaskIds.has(task.execution!.occurrence!.seriesId)
                }
                aria-label={`${task.status === "done" ? "撤销打卡" : "打卡"} ${task.title}`}
                aria-pressed={task.status === "done"}
                onClick={() => onCheck(task)}
              >
                <span>{task.title}</span>
                <small>{task.minutes} 分钟</small>
                <span className="checkin-mark" aria-hidden="true">
                  {task.status === "done" && <InkCheck />}
                </span>
              </button>
            ))}
          </div>
        )}
        <div className="goal-card-actions">
          <button
            className="text-button"
            aria-label={`编辑目标 ${goal.title}`}
            onClick={() => onEdit(goal)}
          >
            编辑目标
          </button>
          {status === "active" && (
            <>
              <button
                className="text-button"
                aria-label={`为 ${goal.title} 添加行动`}
                onClick={() => onAdd(goal)}
              >
                <Plus size={14} /> 添加行动
              </button>
              <button
                type="button"
                className="text-button"
                aria-label="添加每日行动"
                onClick={() => onAdd(goal, true)}
              >
                <Plus size={14} /> 每日行动
              </button>
              {onCoach && (
                <button
                  className="text-button"
                  aria-label={`AI 拆解目标 ${goal.title}`}
                  onClick={() => onCoach(goal)}
                >
                  <Sparkles size={14} /> AI 拆解
                </button>
              )}
            </>
          )}
        </div>
      </article>
    );
  }
  return (
    <>
      <section className="page-heading">
        <h1>我的目标</h1>
        <button className="button primary" onClick={onCreate}>
          <Plus size={16} /> 新建目标
        </button>
      </section>
      {failed && (
        <p role="status" className="soft-note">
          暂时无法读取云端目标进度。{" "}
          <button
            className="text-button"
            onClick={() => setAttempt((previous) => previous + 1)}
          >
            重试
          </button>
        </p>
      )}
      <div className="goals-grid">
        {active.map(card)}
        {!active.length && (
          <div className="empty panel">
            <Target size={26} />
            <p>暂无进行中的目标</p>
          </div>
        )}
      </div>
      {closed.length > 0 && (
        <details className="closed-goals">
          <summary>已完成或结束的目标（{closed.length}）</summary>
          <div className="goals-grid">{closed.map(card)}</div>
        </details>
      )}
    </>
  );
}
