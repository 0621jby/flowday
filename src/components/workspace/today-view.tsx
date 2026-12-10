import { useMemo, type ReactNode } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  ChevronRight,
  Clock3,
  Leaf,
  Play,
  Plus,
  Sparkles,
  Sun,
  Target,
} from "lucide-react";
import {
  localDate,
  type AppState,
  type Goal,
  type Task,
} from "@/modules/core/model";
import type { loadForDay } from "@/modules/core/growth";
import type { parseQuickTaskInput } from "@/modules/coach/task-intent";
import { derivePlantStage } from "@/modules/core/rhythm-plant";
import { goalStatus } from "@/modules/core/goals";
import { fixedTimesForDay } from "@/modules/planning/fixed-times";
import { addDays } from "@/modules/planning/calendar";
import { clockTime } from "@/modules/planning/scheduler";
import { DailyRhythm } from "./daily-rhythm";
import { QuickTask } from "./quick-task";
import { OverdueTasks } from "./overdue-tasks";
import { RhythmPlant } from "./rhythm-plant";
import { WorkspaceEmpty } from "./workspace-empty";

export function TodayView({
  state,
  now,
  today,
  todayTasks,
  pendingToday,
  doneToday,
  topTask,
  topGoal,
  sessionTask,
  sessionRunning,
  currentReservation,
  executionLoad,
  focusMinutes,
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
  todayTasks: Task[];
  pendingToday: Task[];
  doneToday: Task[];
  topTask?: Task;
  topGoal?: Goal;
  sessionTask?: Task;
  sessionRunning?: boolean;
  currentReservation?: AppState["blocks"][number];
  executionLoad: ReturnType<typeof loadForDay>;
  focusMinutes: number;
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
  const recent7DaysDone = useMemo(() => {
    const counts = new Map<string, number>(
      Array.from({ length: 7 }, (_, index) => [addDays(today, -index - 1), 0]),
    );
    for (const event of state.events) {
      if (event.type !== "complete") continue;
      const date = localDate(new Date(event.at));
      const count = counts.get(date);
      if (count !== undefined) counts.set(date, count + 1);
    }
    return [...counts.values()];
  }, [state.events, today]);
  const plantStage = derivePlantStage({
    todayDone: doneToday.length,
    todayTotal: todayTasks.length,
    todayFocusMinutes: focusMinutes,
    recent7DaysDone,
  });
  const fixed = fixedTimesForDay(state, today);
  const filteredTasks = todayTasks.filter(
    (task) => filter === "all" || task.status === filter,
  );
  return (
    <>
      <section className="page-heading">
        <div>
          <div className="eyebrow">
            <Sun size={15} />
            {new Date(now).toLocaleDateString("zh-CN", {
              month: "long",
              day: "numeric",
              weekday: "long",
            })}
          </div>
          <h1>
            我的一天<span className="sun-doodle">☀</span>
          </h1>
        </div>
        <button
          className="button secondary"
          onClick={() => {
            onPlan();
          }}
        >
          <CalendarDays size={16} />
          规划今天
        </button>
      </section>
      <div className="dashboard-grid">
        <div className="main-column">
          <section className="focus-hero">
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
                <h2>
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
                      {topGoal?.title}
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
              <h2>
                今日任务{" "}
                <span className="count-badge">{todayTasks.length}</span>
              </h2>
              <button className="text-button" onClick={() => openNewTask()}>
                <Plus size={15} />
                添加任务
              </button>
            </div>
            {fixed.length > 0 && (
              <ul className="fixed-time-list" aria-label="今日固定日程">
                {fixed.map((entry) => (
                  <li key={entry.id}>
                    <span>{entry.title}</span>
                    <time>
                      {clockTime(entry.start)}–{clockTime(entry.end)}
                    </time>
                  </li>
                ))}
              </ul>
            )}
            <div className="tabs">
              <button
                className={filter === "all" ? "selected" : ""}
                onClick={() => setFilter("all")}
              >
                全部 <span>{todayTasks.length}</span>
              </button>
              <button
                className={filter === "todo" ? "selected" : ""}
                onClick={() => setFilter("todo")}
              >
                待完成 <span>{pendingToday.length}</span>
              </button>
              <button
                className={filter === "done" ? "selected" : ""}
                onClick={() => setFilter("done")}
              >
                已完成 <span>{doneToday.length}</span>
              </button>
            </div>
            <div>{filteredTasks.map(renderTask)}</div>
            {filteredTasks.length === 0 && (
              <WorkspaceEmpty
                title={
                  filter === "done" ? "每一步，都值得记录" : "这里留着一点空白"
                }
                detail={
                  filter === "done"
                    ? "完成一项任务后，它会出现在这里。"
                    : "添加一件今天想推进的小事吧。"
                }
              />
            )}
            <QuickTask
              state={state}
              now={now}
              busy={saving}
              onAdd={onQuickAdd}
            />
            {overdue.length > 0 && (
              <OverdueTasks
                key={today}
                tasks={overdue}
                emptyToday={!todayTasks.length}
                busy={saving}
                onMove={onMoveOverdue}
              />
            )}
          </section>
          <section className="review-nudge">
            <span className="review-icon">
              <BookOpen size={21} />
            </span>
            <div>
              <h3>给今天留一个小结</h3>
              <p>看见自己的进步，比追赶待办更重要。</p>
            </div>
            <button className="text-button" onClick={() => onReview()}>
              去复盘 <ArrowRight size={16} />
            </button>
          </section>
        </div>
        <aside className="right-column">
          <DailyRhythm
            capacity={state.settings.capacity}
            completed={doneToday.length}
            focusMinutes={focusMinutes}
            plannedMinutes={plannedMinutes}
            taskCount={todayTasks.length}
          />
          <section className="coach-card">
            <div className="coach-title">
              <span className="coach-icon">
                <Sparkles size={18} />
              </span>
              <h2>Flow 教练</h2>
              <span className="tiny-tag">规则版</span>
            </div>
            <h3>
              {plannedMinutes > state.settings.capacity
                ? "今天，试着做少一点。"
                : "先开始，再慢慢进入状态。"}
            </h3>
            <p>
              {plannedMinutes > state.settings.capacity
                ? "你的待办超过了可用时间。挑出真正重要的事，其他的可以晚一点。"
                : "如果一项任务让你迟迟无法开始，不妨把它变成一个 10 分钟就能做的小行动。"}
            </p>
            <button
              className="coach-action"
              onClick={() => {
                if (topTask) {
                  onCoach(topTask);
                } else openNewTask();
              }}
            >
              帮我迈出第一步 <ArrowRight size={16} />
            </button>
            {pendingToday.length > 0 && (
              <footer className="coach-plan-tools">
                <p>
                  可用 {executionLoad.available} 分钟 · 待做{" "}
                  {Math.round(plannedMinutes)} 分钟
                </p>
                {(executionLoad.high > 0 || executionLoad.over > 0) && (
                  <p>
                    {executionLoad.high > 0 &&
                      `高优先级 ${executionLoad.high} 项`}
                    {executionLoad.high > 0 && executionLoad.over > 0 && " · "}
                    {executionLoad.over > 0 && "建议留出缓冲"}
                  </p>
                )}
                <button
                  className="button secondary"
                  type="button"
                  onClick={() => onAdaptive()}
                >
                  自适应排程
                </button>
              </footer>
            )}
          </section>
          <section className="goal-peek">
            <div className="section-heading">
              <h2>持续向前</h2>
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
                const tasks = state.tasks.filter((t) => t.goalId === goal.id);
                const done = tasks.filter((t) => t.status === "done").length;
                return (
                  <button
                    className="mini-goal"
                    key={goal.id}
                    onClick={() => {
                      onGoalTasks(goal.id);
                    }}
                  >
                    <span className={`goal-icon ${goal.color}`}>
                      <Target size={17} />
                    </span>
                    <div>
                      <strong>{goal.title}</strong>
                      <span>
                        {done} / {tasks.length} 个行动已完成
                      </span>
                    </div>
                    <ChevronRight size={14} />
                  </button>
                );
              })}
          </section>
        </aside>
      </div>
      <footer className="page-footer">
        <Leaf size={12} />
        用自己的节奏，做重要的事。
        <span>FLOWDAY · YOUR DAY, YOUR PACE</span>
      </footer>
    </>
  );
}
