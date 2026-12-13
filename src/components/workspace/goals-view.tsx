import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, Plus, Sparkles, Target } from "lucide-react";
import { cloudData, type Account } from "@/modules/cloud/client";
import {
  goalMilestones,
  goalStatus,
  goalStatusLabels,
  type GoalProgress,
} from "@/modules/core/goals";
import type { AppState, Goal } from "@/modules/core/model";
import { withOccurrences } from "@/modules/core/recurrence";

const noMilestones: GoalProgress = { completed: 0, total: 0 };

export function GoalsView({
  state,
  today,
  account,
  onCreate,
  onOpen,
  onEdit,
  onAdd,
  onCoach,
}: {
  state: AppState;
  today: string;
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
  const todayRepeats = useMemo(
    () =>
      withOccurrences(state, [today], today).tasks.filter(
        (task) => task.execution?.occurrence && task.date === today,
      ),
    [state, today],
  );
  const [remoteProgress, setRemoteProgress] =
    useState<Record<string, GoalProgress>>();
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
        if (current) setRemoteProgress(counts);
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
    return (
      <article className="panel goal-card" key={goal.id}>
        <button
          className="goal-card-main"
          aria-label={`查看目标 ${goal.title}`}
          onClick={() => onOpen(goal)}
        >
          <span className={`goal-icon ${goal.color}`}>
            <Target size={23} />
          </span>
          <ArrowUpRight className="goal-arrow" size={19} />
          <h2>{goal.title}</h2>
          <p>{goalStatusLabels[status]}</p>
          {goal.description && <p>{goal.description}</p>}
          {(repeats.length > 0 || !!counts?.habitDays) && (
            <p>
              {repeats.length > 0 &&
                `今日打卡 ${repeats.filter((task) => task.status === "done").length} / ${repeats.length}`}
              {repeats.length > 0 && !!counts?.habitDays && " · "}
              {!!counts?.habitDays && `累计打卡 ${counts.habitDays} 天`}
            </p>
          )}
          <div className="goal-meta">
            <span>里程碑</span>
            <strong>
              {counts ? `${counts.completed} / ${counts.total}` : "—"}
            </strong>
          </div>
          <div className="capacity-track goal-ink-track" aria-hidden="true">
            <span
              style={{
                width: `${counts?.total ? (counts.completed / counts.total) * 100 : 0}%`,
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
          </div>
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
                onClick={() => onAdd(goal, true)}
              >
                添加每日行动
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
        <button className="new-goal" onClick={onCreate}>
          <Plus size={26} /> <strong>种下一个新目标</strong>
        </button>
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
