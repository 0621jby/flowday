import type { ReactNode } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  ChevronRight,
  ChevronDown,
  Pencil,
  Clock3,
  Play,
  Plus,
  Target,
} from "lucide-react";
import {
  type AppState,
  type FixedTime,
  type Goal,
  type Task,
} from "@/modules/core/model";
import type { loadForDay } from "@/modules/core/growth";
import type { parseQuickTaskInput } from "@/modules/coach/task-intent";
import type { PlantStage } from "@/modules/core/rhythm-plant";
import { goalStatus } from "@/modules/core/goals";
import { fixedTimesForDay } from "@/modules/planning/fixed-times";
import { clockTime } from "@/modules/planning/scheduler";
import { DailyRhythm } from "./daily-rhythm";
import { ForestLandscape } from "./forest-landscape";
import { GoalBadge } from "./goal-badge";
import { QuickTask } from "./quick-task";
import { OverdueTasks } from "./overdue-tasks";
import { RhythmPlant } from "./rhythm-plant";
import { WorkspaceEmpty } from "./workspace-empty";

export function TodayView({
  state,
  now,
  today,
  displayRows,
  foldFixed,
  onEditFixed,
  heroHeight,
  pendingToday,
  doneToday,
  pendingTaskIds,
  topTask,
  topGoal,
  sessionTask,
  sessionRunning,
  currentReservation,
  executionLoad,
  focusMinutes,
  plantStage,
  filter,
  setFilter,
  overdue,
  saving,
  openNewTask,
  startTask,
  renderTask,
  onPlan,
  onReview,
  onGoals,
  onGoalTasks,
  onCoach,
  onAdaptive,
  onQuickAdd,
  onMoveOverdue,
}: {
  state: AppState;
  now: number;
  today: string;
  displayRows: Task[];
  foldFixed: boolean;
  onEditFixed: (entry: FixedTime) => void;
  heroHeight?: number;
  pendingToday: Task[];
  doneToday: Task[];
  pendingTaskIds: Set<string>;
  topTask?: Task;
  topGoal?: Goal;
  sessionTask?: Task;
  sessionRunning?: boolean;
  currentReservation?: AppState["blocks"][number];
  executionLoad: ReturnType<typeof loadForDay>;
  focusMinutes: number;
  plantStage: PlantStage;
  filter: string;
  setFilter: (filter: string) => void;
  overdue: Task[];
  saving: boolean;
  openNewTask: () => void;
  startTask: (task: Task) => void;
  renderTask: (task: Task) => ReactNode;
  onPlan: () => void;
  onReview: () => void;
  onGoals: () => void;
  onGoalTasks: (id: string) => void;
  onCoach: (task: Task) => void;
  onAdaptive: () => void;
  onQuickAdd: (
    task: ReturnType<typeof parseQuickTaskInput>,
  ) => Promise<boolean>;
  onMoveOverdue: (
    tasks: Task[],
    when: "today" | "tomorrow",
  ) => Promise<boolean>;
}) {
  const plannedMinutes = executionLoad.requested;
  const fixed = fixedTimesForDay(state, today).sort(
    (a, b) => a.start - b.start,
  );
  const fixedList = (
    <ul className="fixed-time-list" aria-label="今日固定日程">
      {fixed.map((entry) => (
        <li key={entry.id}>
          <button
            type="button"
            onClick={() => onEditFixed(entry)}
            aria-label={`编辑固定日程 ${entry.title}`}
          >
            <span>{entry.title}</span>
            <time>
              {clockTime(entry.start)}–{clockTime(entry.end)}
            </time>
            <Pencil size={13} aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
  const remaining = new Set(pendingToday.map((task) => task.id));
  const minute = new Date(now).getHours() * 60 + new Date(now).getMinutes();
  const scheduled = state.blocks
    .filter(
      (block) =>
        block.date === today &&
        block.end > minute &&
        remaining.has(block.taskId),
    )
    .sort((a, b) => a.start - b.start);
  const unscheduled =
    remaining.size - new Set(scheduled.map((block) => block.taskId)).size;
  const next = scheduled[0];
  const filteredTasks = displayRows.filter(
    (task) => filter === "all" || task.status === filter,
  );
  return (
    <>
      <section className="page-heading day-heading">
        <div>
          <div className="eyebrow">
            {new Date(now).toLocaleDateString("zh-CN", {
              month: "long",
              day: "numeric",
              weekday: "long",
            })}
          </div>
          <h1>我的一天</h1>
        </div>
        <button className="button secondary" onClick={onPlan}>
          <CalendarDays size={16} />
          规划今天
        </button>
      </section>
      <div className="dashboard-grid">
        <div className="main-column">
          <section
            className="focus-hero"
            data-hold={heroHeight ? "" : undefined}
            style={{ height: heroHeight }}
          >
            <ForestLandscape />
            <div className="hero-top">
              <span>
                <span className="pulse-dot" />
                {sessionTask
                  ? sessionRunning
                    ? "专注中"
                    : "专注已暂停"
                  : "当前任务"}
              </span>
            </div>
            <div className="hero-content">
              <div className="hero-copy">
                <h2 title={topTask?.title}>
                  {topTask?.title ??
                    (pendingToday.length > 0
                      ? "今日任务待同步"
                      : doneToday.length
                        ? "今日任务已完成"
                        : "今天还没有任务")}
                </h2>
                {topTask?.notes && <p>{topTask.notes}</p>}
                <div className="hero-meta">
                  {topTask && (
                    <span>
                      <Clock3 size={14} />
                      {currentReservation
                        ? `${clockTime(currentReservation.start)}–${clockTime(currentReservation.end)}`
                        : `预计 ${topTask.minutes} 分钟`}
                    </span>
                  )}
                  {topTask && topGoal && (
                    <span>
                      <Target size={14} />
                      <span className="hero-goal">{topGoal.title}</span>
                    </span>
                  )}
                </div>
                <div className="hero-buttons">
                  <button
                    className="button light"
                    onClick={() =>
                      topTask ? startTask(topTask) : openNewTask()
                    }
                  >
                    <Play size={15} fill="currentColor" />
                    {sessionTask
                      ? "查看专注"
                      : topTask
                        ? "开始专注"
                        : "添加新的任务"}
                  </button>
                  {topTask && (
                    <button
                      className="hero-link"
                      onClick={() => {
                        onCoach(topTask);
                      }}
                    >
                      有点难开始？
                      <ArrowUpRight size={14} />
                    </button>
                  )}
                </div>
              </div>
              <RhythmPlant stage={plantStage} />
            </div>
          </section>
          <section className="panel task-panel">
            <div className="section-heading">
              <h2>今日任务</h2>
              <button className="text-button" onClick={() => openNewTask()}>
                <Plus size={15} />
                添加任务
              </button>
            </div>
            <QuickTask
              state={state}
              now={now}
              busy={saving}
              onAdd={onQuickAdd}
            />
            {fixed.length >= 3 && foldFixed ? (
              <details className="fixed-fold" key={today}>
                <summary>
                  <CalendarDays size={16} />
                  固定时间段 <span>{fixed.length} 条</span>
                  <ChevronDown size={15} />
                </summary>
                {fixedList}
              </details>
            ) : (
              fixed.length > 0 && fixedList
            )}
            <div className="tabs">
              <button
                className={filter === "all" ? "selected" : ""}
                aria-pressed={filter === "all"}
                onClick={() => setFilter("all")}
              >
                全部 <span>{pendingToday.length + doneToday.length}</span>
              </button>
              <button
                className={filter === "todo" ? "selected" : ""}
                aria-pressed={filter === "todo"}
                onClick={() => setFilter("todo")}
              >
                待完成 <span>{pendingToday.length}</span>
              </button>
              <button
                className={filter === "done" ? "selected" : ""}
                aria-pressed={filter === "done"}
                onClick={() => setFilter("done")}
              >
                已完成 <span>{doneToday.length}</span>
              </button>
            </div>
            <div>{filteredTasks.map(renderTask)}</div>
            {filteredTasks.length === 0 && (
              <WorkspaceEmpty
                title={
                  filter === "done"
                    ? "还没有已完成的任务"
                    : filter === "todo" && doneToday.length
                      ? "今天的任务都已完成"
                      : "今天还没有任务"
                }
              />
            )}
            {overdue.length > 0 && (
              <OverdueTasks
                key={today}
                tasks={overdue}
                emptyToday={!pendingToday.length && !doneToday.length}
                busy={saving}
                onMove={onMoveOverdue}
              />
            )}
          </section>
          <button type="button" className="review-nudge" onClick={onReview}>
            <BookOpen size={17} />
            {state.reviews.some((r) => r.date === today)
              ? "查看今日复盘"
              : "写今日复盘"}
            <ArrowRight size={16} />
          </button>
        </div>
        <aside className="right-column">
          <DailyRhythm
            capacity={executionLoad.capacity}
            completedTasks={doneToday}
            pendingTasks={pendingToday}
            pendingTaskIds={pendingTaskIds}
            startTask={startTask}
            sessionId={sessionTask?.id}
            focusMinutes={focusMinutes}
            plannedMinutes={plannedMinutes}
          />
          <section className="coach-card">
            <div className="coach-title">
              <span className="coach-icon">
                <CalendarDays size={18} />
              </span>
              <h2>今日排程</h2>
            </div>
            <h3>
              {unscheduled
                ? `${unscheduled} 项待安排`
                : next
                  ? "待办都已安排"
                  : doneToday.length
                    ? "今日任务已完成"
                    : "今天暂无任务"}
            </h3>
            {next && (
              <p className="schedule-next">
                {next.start <= minute ? "当前" : "接下来"} ·{" "}
                {clockTime(next.start)}–{clockTime(next.end)}
                <br />
                {pendingToday.find((task) => task.id === next.taskId)?.title}
              </p>
            )}
            {executionLoad.over > 0 && (
              <p>建议减少 {Math.ceil(executionLoad.over)} 分钟，留出缓冲。</p>
            )}
            {pendingToday.length > 0 && (
              <footer className="coach-plan-tools">
                <p className="coach-load">
                  <span>可用 {executionLoad.available} 分钟</span>
                  <span>待做 {Math.round(plannedMinutes)} 分钟</span>
                </p>
                <button
                  className="button secondary"
                  type="button"
                  onClick={onAdaptive}
                >
                  自适应排程
                </button>
              </footer>
            )}
            <button className="coach-action" onClick={onPlan}>
              查看日历 <ArrowRight size={16} />
            </button>
          </section>
          <section className="goal-peek">
            <div className="section-heading">
              <h2>我的目标</h2>
              <button
                className="icon-btn"
                aria-label="查看目标"
                onClick={() => onGoals()}
              >
                <ArrowUpRight size={16} />
              </button>
            </div>
            {state.goals
              .filter((goal) => goalStatus(goal) === "active")
              .slice(0, 2)
              .map((goal) => {
                const done = doneToday.filter(
                  (t) => t.goalId === goal.id,
                ).length;
                const total =
                  done +
                  pendingToday.filter((t) => t.goalId === goal.id).length;
                return (
                  <button
                    className="mini-goal"
                    key={goal.id}
                    onClick={() => {
                      onGoalTasks(goal.id);
                    }}
                  >
                    <GoalBadge color={goal.color} />
                    <div>
                      <strong>{goal.title}</strong>
                      <span>
                        {total ? `今日行动 ${done} / ${total}` : "今天暂无行动"}
                      </span>
                    </div>
                    <ChevronRight size={14} />
                  </button>
                );
              })}
          </section>
        </aside>
      </div>
    </>
  );
}
