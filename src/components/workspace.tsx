"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Bell,
  BookOpen,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Clock3,
  CloudOff,
  Flag,
  Focus,
  Leaf,
  ListTodo,
  LoaderCircle,
  MessageCircle,
  Pause,
  Play,
  Plus,
  Search,
  Settings2,
  Sparkles,
  Sun,
  Target,
  X,
} from "lucide-react";
import {
  AdaptivePanel,
  GrowthPanel,
  GrowthPreferences,
  TaskExecutionDetails,
} from "./adaptive-execution";
import {
  executionCommand,
  isPending,
  removeTaskLinks,
  taskPhase,
  taskStatusLabels,
} from "@/modules/core/execution";
import { loadForDay } from "@/modules/core/growth";
import { AiCoachPanel } from "./ai-coach";
import type { CoachInput } from "@/modules/coach/schema";
import { ReviewJournal } from "@/components/review-journal";
import { CompletionChart } from "@/components/completion-chart";
import {
  DataControls,
  FirstRun,
  HistoryList,
  useAccess,
} from "./saas-controls";
import { STORAGE_KEY } from "@/modules/core/repository";
import {
  cloudData,
  downloadBackup,
  type Account,
} from "@/modules/cloud/client";
import { CloudAccount } from "./cloud-account";
import "./cloud.css";
import { useWorkspace } from "@/modules/core/use-workspace";
import { removeGoal } from "@/modules/core/goals";
import {
  currentTask,
  orderTasks,
  selectTodayTasks,
  type TaskOrder,
} from "@/modules/core/task-order";
import {
  type AppState,
  type Task,
  type Goal,
  localDate,
  uid,
} from "@/modules/core/model";
import { PlanningCalendar } from "@/components/planning-calendar";
import { applyCalendarChange } from "@/modules/planning/calendar";
import { clockTime } from "@/modules/planning/scheduler";
import { recoverySuggestion, type Obstacle } from "@/modules/coach/coach";
import { FeedbackForm } from "./feedback-form";
import { Modal } from "./workspace/dialog";
import { TaskForm } from "./workspace/task-form";
import { GoalForm } from "./workspace/goal-form";
import { SettingsForm } from "./workspace/settings-form";
import { InstallFlowDay } from "./pwa";

type View =
  "today" | "tasks" | "plan" | "goals" | "review" | "insights" | "settings";
const navItems = [
  { id: "today", label: "我的一天", icon: Sun },
  { id: "tasks", label: "所有任务", icon: ListTodo },
  { id: "plan", label: "计划日历", icon: CalendarDays },
  { id: "goals", label: "我的目标", icon: Target },
  { id: "review", label: "每日复盘", icon: BookOpen },
  { id: "insights", label: "数据洞察", icon: BarChart3 },
] as const;
const priorityLabel = { high: "高优先级", medium: "中优先级", low: "低优先级" };
function minutesLabel(m: number) {
  return m >= 60
    ? `${Math.floor(m / 60)} 小时${m % 60 ? ` ${m % 60} 分钟` : ""}`
    : `${m} 分钟`;
}
function Empty({
  title,
  detail,
  action,
}: {
  title: string;
  detail: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <Leaf size={30} />
      <h3>{title}</h3>
      <p>{detail}</p>
      {action}
    </div>
  );
}
export function Workspace({ account }: { account?: Account }) {
  const {
    state,
    calendarState,
    calendarDraft,
    calendarSyncing,
    updateCalendar,
    update,
    error,
    setError,
    ready,
    saving,
    taskDrafts,
    taskSyncError,
    queueTask,
    flushTasks,
    refresh,
    importLocal,
    pending,
    conflict,
    online,
    syncIssue,
    retry,
    discardPending,
    hydrate,
  } = useWorkspace(account);
  const access = useAccess(account);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [localSource, setLocalSource] = useState(false);
  const [totals, setTotals] = useState<{
    completed: number;
    focusMinutes: number;
    reviews: number;
  } | null>(null);
  useEffect(() => {
    if (account) {
      try {
        setLocalSource(!!localStorage.getItem(STORAGE_KEY));
      } catch {}
    }
  }, [account]);
  const [view, setView] = useState<View>("today");
  useEffect(() => {
    if (!account || view !== "insights") return;
    let active = true;
    void cloudData<{
      completed: number;
      focusMinutes: number;
      reviews: number;
    }>(account, { kind: "totals" })
      .then((data) => {
        if (active) setTotals(data);
      })
      .catch(() => {
        if (active) setTotals(null);
      });
    return () => {
      active = false;
    };
  }, [account, view, state?.revision]);
  const [filter, setFilter] = useState("all");
  const [taskOrder, setTaskOrder] = useState<TaskOrder>("time");
  const [query, setQuery] = useState("");
  const [editor, setEditor] = useState<Task | "new" | null>(null);
  const [newTaskDate, setNewTaskDate] = useState(localDate());
  const [goalOpen, setGoalOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);
  const [deletingGoal, setDeletingGoal] = useState<Goal | null>(null);
  const [deleteGoalTasks, setDeleteGoalTasks] = useState(false);
  const [adaptiveOpen, setAdaptiveOpen] = useState(false);
  const [adaptiveTask, setAdaptiveTask] = useState<string>();
  const [coachTask, setCoachTask] = useState<Task | null>(null);
  const [aiRequest, setAiRequest] = useState<{
    mode: CoachInput["mode"];
    goalId?: string;
  } | null>(null);
  const [obstacle, setObstacle] = useState<Obstacle>("large");
  const [toast, setToast] = useState("");
  const [notifications, setNotifications] = useState(false);
  const [accountMenu, setAccountMenu] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const accountButton = useRef<HTMLButtonElement>(null);
  const [feedbackView, setFeedbackView] = useState<View | null>(null);
  useEffect(() => {
    if (!accountMenu) return;
    const dismiss = (event: PointerEvent) => {
      if (!accountMenuRef.current?.contains(event.target as Node))
        setAccountMenu(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setAccountMenu(false);
      accountButton.current?.focus();
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [accountMenu]);
  const [focusOpen, setFocusOpen] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [goalFilter, setGoalFilter] = useState<string | null>(null);
  const [deleteTask, setDeleteTask] = useState<Task | null>(null);
  const today = localDate(new Date(now));
  useEffect(() => {
    let timer: number | undefined;
    const syncClock = () => {
      window.clearInterval(timer);
      if (document.hidden) return;
      setNow(Date.now());
      timer = window.setInterval(() => setNow(Date.now()), 1000);
    };
    syncClock();
    document.addEventListener("visibilitychange", syncClock);
    window.addEventListener("pageshow", syncClock);
    window.addEventListener("focus", syncClock);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", syncClock);
      window.removeEventListener("pageshow", syncClock);
      window.removeEventListener("focus", syncClock);
    };
  }, []);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (
        event.key.toLowerCase() === "n" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !target.closest(
          'input,textarea,select,[contenteditable], [role="dialog"]',
        )
      ) {
        event.preventDefault();
        openNewTask();
      }
    };
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 3500);
    return () => clearTimeout(timer);
  }, [toast]);
  function openNewTask(date = localDate()) {
    setNewTaskDate(date);
    setEditor("new");
  }
  const notify = (message: string) => setToast(message);
  const tasks = state?.tasks;
  const blocks = state?.blocks;
  const todayTasks = useMemo(
    () => (tasks && blocks ? selectTodayTasks(tasks, blocks, today) : []),
    [tasks, blocks, today],
  );
  const { doneToday, pendingToday } = useMemo(
    () => ({
      doneToday: todayTasks.filter((task) => task.status === "done"),
      pendingToday: todayTasks.filter((task) => task.status === "todo"),
    }),
    [todayTasks],
  );
  const visibleTasks = useMemo(() => {
    if (view !== "tasks" || !tasks) return [];
    const search = query.trim().toLowerCase();
    return orderTasks(
      tasks.filter(
        (task) =>
          (filter === "all" ||
            (filter === "todo" ? isPending(task) : task.status === filter)) &&
          (!goalFilter || task.goalId === goalFilter) &&
          task.title.toLowerCase().includes(search),
      ),
      taskOrder,
    );
  }, [tasks, view, filter, goalFilter, query, taskOrder]);
  const updateBlocked =
    saving || !!pending || taskDrafts.length > 0 || !!state?.session?.running;
  if (!ready)
    return (
      <div
        className="loading"
        data-pwa-update-blocked={updateBlocked ? "" : undefined}
      >
        <span className="brand-mark">
          <Leaf />
        </span>
        <h2>FlowDay</h2>
        <p>给重要的事，留一点时间。</p>
        <LoaderCircle className="spin" />
      </div>
    );
  if (!state)
    return (
      <main
        className="loading"
        data-pwa-update-blocked={updateBlocked ? "" : undefined}
      >
        <h2>数据需要检查</h2>
        <p>{error}</p>
        <p>请保留浏览器中的 flowday.workspace.v1 数据，不要清除存储。</p>
        <button
          className="button secondary"
          onClick={() => window.location.reload()}
        >
          重新读取
        </button>
        {account && (
          <a href="/auth" className="text-button">
            重新登录
          </a>
        )}
      </main>
    );
  const pendingTaskIds = new Set(taskDrafts.map((task) => task.id));
  const clock = new Date(now);
  const recommendation = currentTask(
    pendingToday.filter((task) => !pendingTaskIds.has(task.id)),
    state.blocks,
    today,
    clock.getHours() * 60 + clock.getMinutes(),
  );
  const executionLoad = loadForDay(state, today, clock);
  const plannedMinutes = executionLoad.requested;
  const progress = todayTasks.length
    ? Math.round((doneToday.length / todayTasks.length) * 100)
    : 0;
  const session = state.session;
  const sessionTask = state.tasks.find((t) => t.id === session?.taskId);
  const topTask = sessionTask ?? recommendation.task;
  const currentReservation =
    recommendation.block?.taskId === topTask?.id
      ? recommendation.block
      : undefined;
  const elapsed = session
    ? session.accumulated +
      (session.running
        ? Math.max(0, Math.floor((now - session.startedAt) / 1000))
        : 0)
    : 0;
  const goalOf = (t: Task) => state.goals.find((g) => g.id === t.goalId);
  const focusSeconds = state.events
    .filter((e) => e.type === "focus" && localDate(new Date(e.at)) === today)
    .reduce((n, e) => n + (e.seconds ?? 0), 0);
  async function commit(
    change: (s: AppState) => AppState,
    message?: string,
    options?: Parameters<typeof update>[1],
  ) {
    if (await update(change, options)) {
      if (message) notify(message);
      return true;
    }
    return false;
  }
  function toggleTask(task: Task) {
    const command = task.execution?.abandonedAt
      ? "restore"
      : task.status === "done"
        ? "reopen"
        : "complete";
    return commit(
      (s) => executionCommand(s, task.id, command),
      command === "complete" ? "任务已完成" : "任务已重新打开",
    );
  }
  async function startTask(task: Task) {
    if (session && session.taskId !== task.id) {
      setFocusOpen(true);
      notify("请先结束当前专注，再开始另一项任务。");
      return;
    }
    if (
      !session &&
      !(await commit((s) => executionCommand(s, task.id, "start")))
    )
      return;
    setFocusOpen(true);
  }
  async function stopFocus() {
    if (
      sessionTask &&
      (await commit(
        (s) => executionCommand(s, sessionTask.id, "stop"),
        "专注时长已记录",
      ))
    )
      setFocusOpen(false);
  }
  function openAdaptive(taskId?: string) {
    setAdaptiveTask(taskId);
    setAdaptiveOpen(true);
  }
  function navigate(next: View) {
    setView(next);
    setAccountMenu(false);
    setGoalFilter(null);
    setQuery("");
  }
  const renderTaskRow = (task: Task, compact = false) => (
    <div
      key={task.id}
      className={`task-row ${task.status === "done" ? "is-done" : ""}`}
    >
      <button
        className="task-check"
        disabled={pendingTaskIds.has(task.id)}
        onClick={() => toggleTask(task)}
        aria-label={
          task.execution?.abandonedAt
            ? `恢复 ${task.title}`
            : task.status === "done"
              ? `重新打开 ${task.title}`
              : `完成 ${task.title}`
        }
      >
        {task.status === "done" ? <Check size={14} /> : null}
      </button>
      <button
        className="task-main"
        disabled={pendingTaskIds.has(task.id)}
        onClick={() => setEditor(task)}
      >
        <strong>{task.title}</strong>
        <span>
          <small>{taskStatusLabels[taskPhase(state, task, today)]}</small>
          {pendingTaskIds.has(task.id) && (
            <small>{online && !taskSyncError ? "待同步" : "保留在本机"}</small>
          )}
          {goalOf(task) && (
            <>
              <i className={`dot ${goalOf(task)?.color}`} />
              {goalOf(task)?.title}
              <b>·</b>
            </>
          )}
          <Clock3 size={12} />
          {task.minutes} 分钟
          {!compact && task.date !== today && (
            <>
              <b>·</b>
              {task.date || "未安排日期"}
            </>
          )}
        </span>
      </button>
      <span className={`priority ${task.priority}`}>
        <Flag size={12} />
        <span>{priorityLabel[task.priority]}</span>
      </span>
      {isPending(task) && (
        <button
          className="icon-btn row-play"
          disabled={pendingTaskIds.has(task.id)}
          onClick={() => startTask(task)}
          aria-label={`开始 ${task.title}`}
        >
          <Play size={15} />
        </button>
      )}
    </div>
  );
  const heading = {
    today: "我的一天",
    tasks: "所有任务",
    plan: "计划日历",
    goals: "我的目标",
    review: "每日复盘",
    insights: "数据洞察",
    settings: "个人设置",
  }[view];
  return (
    <>
      {saving && (
        <div className="cloud-saving" role="status">
          正在保存，请稍候…
        </div>
      )}
      <div
        className="app-shell"
        inert={saving}
        aria-busy={saving}
        data-pwa-update-blocked={updateBlocked ? "" : undefined}
      >
        <aside className="sidebar">
          <a
            className="brand"
            href="#"
            onClick={(e) => {
              e.preventDefault();
              navigate("today");
            }}
          >
            <span className="brand-mark">
              <Leaf size={22} />
            </span>
            FlowDay<span className="brand-period">.</span>
          </a>
          <button className="quick-add" onClick={() => openNewTask()}>
            <Plus size={18} />
            新建任务<span>N</span>
          </button>
          <div className="nav-caption">工作空间</div>
          <nav aria-label="主导航">
            {navItems.map((item) => (
              <button
                key={item.id}
                className={`nav-item ${view === item.id ? "active" : ""}`}
                onClick={() => navigate(item.id)}
              >
                <item.icon size={19} />
                {item.label}
                {item.id === "today" && (
                  <span className="nav-count">{pendingToday.length}</span>
                )}
              </button>
            ))}
          </nav>
          <div className="sidebar-bottom">
            <div className="quiet-card">
              <span className="quiet-art">✳</span>
              <strong>进步，不必匆忙。</strong>
              <p>每天一小步，也能走很远。</p>
            </div>
            <button
              className={`nav-item ${view === "settings" ? "active" : ""}`}
              onClick={() => navigate("settings")}
            >
              <Settings2 size={18} />
              个人设置
            </button>
            <button className="profile" onClick={() => navigate("settings")}>
              <span className="avatar">{state.settings.name.slice(0, 1)}</span>
              <span>
                <strong>{state.settings.name}</strong>
                <small>{account ? "云端账户" : "本地体验版"}</small>
              </span>
              <ChevronDown size={15} />
            </button>
          </div>
        </aside>
        <div className="main-shell">
          <header className="topbar">
            <div className="breadcrumb">
              <span className="breadcrumb-root">工作空间</span>
              <ChevronRight size={13} aria-hidden="true" />
              <span>{heading}</span>
            </div>
            <button
              className="topbar-feedback text-button"
              type="button"
              onClick={() => {
                setNotifications(false);
                setFeedbackView(view);
              }}
            >
              <MessageCircle size={15} aria-hidden="true" /> 反馈
            </button>
            <div className="topbar-actions">
              <span
                className="local-badge"
                data-calendar-sync={calendarDraft || undefined}
              >
                <span aria-hidden="true" />
                <span className="sync-label">
                  {saving
                    ? "正在保存…"
                    : account && !online
                      ? "离线 · 未同步"
                      : error || syncIssue
                        ? "请检查保存状态"
                        : calendarSyncing
                          ? "同步中…"
                          : calendarDraft
                            ? "安排待同步"
                            : pending
                              ? "请检查保存状态"
                              : account
                                ? taskDrafts.length
                                  ? online && !taskSyncError
                                    ? "同步任务中…"
                                    : "有任务待同步"
                                  : "云端已同步"
                                : "本地已保存"}
                </span>
              </span>
              <button
                className="icon-btn notification-button"
                aria-label="查看通知"
                onClick={() => {
                  setAccountMenu(false);
                  setNotifications(!notifications);
                }}
              >
                <Bell size={19} />
                <i />
              </button>
              <div className="topbar-account" ref={accountMenuRef}>
                <button
                  type="button"
                  className="avatar small"
                  ref={accountButton}
                  aria-label="打开账户菜单"
                  aria-expanded={accountMenu}
                  aria-controls="topbar-account-menu"
                  onClick={() => {
                    setNotifications(false);
                    setAccountMenu(!accountMenu);
                  }}
                >
                  {state.settings.name.slice(0, 1)}
                </button>
                {accountMenu && (
                  <div className="topbar-account-menu" id="topbar-account-menu">
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => {
                        navigate("settings");
                        window.scrollTo(0, 0);
                      }}
                    >
                      <Settings2 size={16} /> 基础设置
                    </button>
                  </div>
                )}
              </div>
            </div>
            {notifications && (
              <div className="notification-popover">
                <h3>通知中心</h3>
                <p>
                  <CloudOff size={16} />
                  {account
                    ? "当前使用云端账户，数据按账户隔离保存。"
                    : "当前为本地版本，数据保存在此浏览器。"}
                </p>
                <p>
                  AI
                  教练提供预览后确认的建议，真实模型连接状态见教练面板；规则教练仍可直接使用。
                </p>
                <button
                  className="text-button"
                  onClick={() => {
                    navigate("settings");
                    setNotifications(false);
                  }}
                >
                  查看数据与设置 <ArrowRight size={14} />
                </button>
              </div>
            )}
          </header>
          <main className="workspace-content" id="main">
            {account && taskDrafts.length > 0 && (!online || taskSyncError) && (
              <section
                className="soft-note execution-load"
                aria-label="待同步任务"
              >
                <span role="status">
                  {taskDrafts.length} 条任务已保留在本机。
                  {online ? taskSyncError : "联网后自动同步。"}
                </span>
                <button
                  className="button secondary"
                  disabled={!online}
                  onClick={() => void flushTasks()}
                >
                  重试同步
                </button>
                <button
                  className="text-button"
                  onClick={() =>
                    downloadBackup(
                      JSON.stringify(taskDrafts, null, 2),
                      "flowday-task-drafts.json",
                    )
                  }
                >
                  导出待同步任务
                </button>
              </section>
            )}
            {account &&
              (syncIssue ||
                (pending && (!calendarDraft || !online || error))) && (
                <section
                  className="soft-note execution-load"
                  aria-label="云端保存状态"
                >
                  <span role="status">
                    {conflict
                      ? "检测到云端版本冲突。可以导出未保存变更，再同步云端。"
                      : pending
                        ? online
                          ? "有一笔保存尚待确认。"
                          : "待保存的更改已保留在此窗口，联网后会重试。"
                        : "自动同步暂未连接，当前保留最近一次读取的数据。"}
                  </span>
                  {!pending && online && syncIssue && (
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() => void refresh()}
                    >
                      重试同步
                    </button>
                  )}
                  {pending && (
                    <>
                      <button
                        type="button"
                        className="button secondary"
                        disabled={!online || conflict || calendarSyncing}
                        onClick={() => void retry()}
                      >
                        重试这笔保存
                      </button>
                      <button
                        type="button"
                        className="text-button"
                        onClick={() =>
                          downloadBackup(
                            JSON.stringify(pending, null, 2),
                            "flowday-pending-change.json",
                          )
                        }
                      >
                        导出待保存变更
                      </button>
                      <button
                        type="button"
                        className="text-button"
                        disabled={calendarSyncing}
                        onClick={() => {
                          if (
                            window.confirm(
                              "放弃本标签待保存的变更并读取最新数据？建议先导出。",
                            )
                          ) {
                            discardPending();
                            void refresh();
                          }
                        }}
                      >
                        放弃并同步
                      </button>
                    </>
                  )}
                </section>
              )}
            {account &&
              view === "today" &&
              !state.settings.onboardingComplete &&
              !state.tasks.length &&
              !state.goals.length && (
                <section className="panel cloud-panel">
                  <h2>开始你的第一个计划</h2>
                  <p>
                    {localSource
                      ? "发现此浏览器已有 FlowDay 本地数据。建议先迁移，再建立新的计划。"
                      : "设置可用时间，再试着安排今天第一件要做的事。"}
                  </p>
                  <div className="execution-actions">
                    {localSource && (
                      <button
                        type="button"
                        className="button primary"
                        onClick={() => navigate("settings")}
                      >
                        查看本地数据迁移
                      </button>
                    )}
                    <button
                      type="button"
                      className={
                        localSource ? "button secondary" : "button primary"
                      }
                      onClick={() => setOnboardingOpen(true)}
                    >
                      开始设置
                    </button>
                    {!localSource && (
                      <button
                        type="button"
                        className="text-button"
                        onClick={() =>
                          void commit((s) => ({
                            ...s,
                            settings: {
                              ...s.settings,
                              onboardingComplete: true,
                            },
                          }))
                        }
                      >
                        跳过引导
                      </button>
                    )}
                  </div>
                </section>
              )}
            {error && (
              <div className="error-banner" role="alert">
                {error}
                <button onClick={() => setError("")} aria-label="关闭提示">
                  <X size={16} />
                </button>
              </div>
            )}
            {state.tasks.some((t) =>
              ["t1", "t2", "t3", "t4"].includes(t.id),
            ) && (
              <div className="sample-banner">
                <Leaf size={13} />
                <span>
                  这里有几件示例任务，帮你感受
                  FlowDay。你可以编辑它们，或添加自己的第一件事。
                </span>
                <button onClick={() => openNewTask()}>
                  添加我的任务 <ArrowRight size={13} />
                </button>
              </div>
            )}
            {view === "today" && (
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
                      setView("plan");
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
                            ? session?.running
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
                            {topTask && goalOf(topTask) && (
                              <span>
                                <Target size={14} />
                                {goalOf(topTask)?.title}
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
                                  setCoachTask(topTask);
                                  setObstacle("large");
                                }}
                              >
                                有点难开始？
                                <ArrowUpRight size={14} />
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="hero-visual" aria-hidden="true">
                          <div className="orbit one" />
                          <div className="orbit two" />
                          <div className="plant-stem" />
                          <div className="plant-leaf leaf-one" />
                          <div className="plant-leaf leaf-two" />
                          <div className="plant-leaf leaf-three" />
                          <div className="plant-pot" />
                          <span className="star s1">✧</span>
                          <span className="star s2">✦</span>
                        </div>
                      </div>
                    </section>
                    <section className="panel task-panel">
                      <div className="section-heading">
                        <h2>
                          今日任务{" "}
                          <span className="count-badge">
                            {todayTasks.length}
                          </span>
                        </h2>
                        <button
                          className="text-button"
                          onClick={() => openNewTask()}
                        >
                          <Plus size={15} />
                          添加任务
                        </button>
                      </div>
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
                      <div>
                        {todayTasks
                          .filter(
                            (t) => filter === "all" || t.status === filter,
                          )
                          .map((task) => renderTaskRow(task, true))}
                      </div>
                      {todayTasks.filter(
                        (t) => filter === "all" || t.status === filter,
                      ).length === 0 && (
                        <Empty
                          title={
                            filter === "done"
                              ? "每一步，都值得记录"
                              : "这里留着一点空白"
                          }
                          detail={
                            filter === "done"
                              ? "完成一项任务后，它会出现在这里。"
                              : "添加一件今天想推进的小事吧。"
                          }
                        />
                      )}
                      <button
                        className="inline-add"
                        onClick={() => openNewTask()}
                      >
                        <Plus size={16} />
                        添加一个小小的行动…
                      </button>
                    </section>
                    <section className="review-nudge">
                      <span className="review-icon">
                        <BookOpen size={21} />
                      </span>
                      <div>
                        <h3>给今天留一个小结</h3>
                        <p>看见自己的进步，比追赶待办更重要。</p>
                      </div>
                      <button
                        className="text-button"
                        onClick={() => setView("review")}
                      >
                        去复盘 <ArrowRight size={16} />
                      </button>
                    </section>
                  </div>
                  <aside className="right-column">
                    <section className="panel rhythm-panel">
                      <div className="section-heading">
                        <h2>今天的节奏</h2>
                        <span className="muted-label">一步一步来</span>
                      </div>
                      <div className="progress-area">
                        <div
                          className="progress-ring"
                          style={{
                            background: `conic-gradient(var(--green) ${progress}%, #edf0e9 0)`,
                          }}
                        >
                          <div>
                            <strong>
                              {doneToday.length}
                              <span> / {todayTasks.length}</span>
                            </strong>
                            <small>任务已完成</small>
                          </div>
                        </div>
                        <div className="progress-caption">
                          {progress === 100 && todayTasks.length
                            ? "今天也很棒！"
                            : "每一个开始，都算数。"}
                        </div>
                      </div>
                      <div className="rhythm-stats">
                        <div>
                          <span>
                            <Clock3 size={14} />
                            预计投入
                          </span>
                          <strong>{minutesLabel(plannedMinutes)}</strong>
                        </div>
                        <div>
                          <span>
                            <Focus size={14} />
                            已专注
                          </span>
                          <strong>
                            {Math.floor(focusSeconds / 60)} <small>分钟</small>
                          </strong>
                        </div>
                      </div>
                      <div className="capacity-line">
                        <span>今天的可用时间</span>
                        <strong>{minutesLabel(state.settings.capacity)}</strong>
                      </div>
                      <div className="capacity-track">
                        <span
                          style={{
                            width: `${Math.min(100, (plannedMinutes / state.settings.capacity) * 100)}%`,
                            background:
                              plannedMinutes > state.settings.capacity
                                ? "#c1814c"
                                : undefined,
                          }}
                        />
                      </div>
                      <p className="capacity-note">
                        {plannedMinutes > state.settings.capacity
                          ? "任务有些多，试着把一件事留给明天。"
                          : "留一点缓冲，让计划更从容。"}
                      </p>
                    </section>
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
                            setCoachTask(topTask);
                            setObstacle("large");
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
                          {(executionLoad.high > 0 ||
                            executionLoad.over > 0) && (
                            <p>
                              {executionLoad.high > 0 &&
                                `高优先级 ${executionLoad.high} 项`}
                              {executionLoad.high > 0 &&
                                executionLoad.over > 0 &&
                                " · "}
                              {executionLoad.over > 0 && "建议留出缓冲"}
                            </p>
                          )}
                          <button
                            className="button secondary"
                            type="button"
                            onClick={() => openAdaptive()}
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
                          onClick={() => setView("goals")}
                        >
                          <ArrowUpRight size={16} />
                        </button>
                      </div>
                      {state.goals.slice(0, 2).map((goal) => {
                        const tasks = state.tasks.filter(
                          (t) => t.goalId === goal.id,
                        );
                        const done = tasks.filter(
                          (t) => t.status === "done",
                        ).length;
                        return (
                          <button
                            className="mini-goal"
                            key={goal.id}
                            onClick={() => {
                              setView("tasks");
                              setGoalFilter(goal.id);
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
            )}
            {view === "tasks" && (
              <>
                <PageHeading
                  title={
                    goalFilter
                      ? (state.goals.find((g) => g.id === goalFilter)?.title ??
                        "目标任务")
                      : "所有任务"
                  }
                  action={
                    <button
                      className="button primary"
                      onClick={() => openNewTask()}
                    >
                      <Plus size={16} />
                      新建任务
                    </button>
                  }
                />
                <section className="panel">
                  <div className="list-toolbar">
                    <div className="tabs">
                      <button
                        className={filter === "all" ? "selected" : ""}
                        onClick={() => setFilter("all")}
                      >
                        全部
                      </button>
                      <button
                        className={filter === "todo" ? "selected" : ""}
                        onClick={() => setFilter("todo")}
                      >
                        待完成
                      </button>
                      <button
                        className={filter === "done" ? "selected" : ""}
                        onClick={() => setFilter("done")}
                      >
                        已完成
                      </button>
                    </div>
                    <label className="search-input">
                      <Search size={16} />
                      <input
                        aria-label="搜索任务"
                        placeholder="搜索任务…"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                      />
                    </label>
                    <select
                      className="task-order-select"
                      aria-label="任务排序"
                      value={taskOrder}
                      onChange={(e) =>
                        setTaskOrder(
                          e.target.value === "time" ? "time" : "priority",
                        )
                      }
                    >
                      <option value="time">按时间</option>
                      <option value="priority">按优先级</option>
                    </select>
                  </div>
                  {visibleTasks.map((task) => renderTaskRow(task))}
                  {!visibleTasks.length && (
                    <Empty
                      title="没有找到任务"
                      detail="试试其他关键词，或者添加一件新的小事。"
                    />
                  )}
                </section>
              </>
            )}
            {account && view === "tasks" && !goalFilter && (
              <section className="panel cloud-panel">
                <h2>已完成任务历史</h2>
                <HistoryList<Task>
                  account={account}
                  kind="tasks"
                  revision={state.revision}
                  render={(task, loadedRevision) => (
                    <>
                      <span>
                        {task.title} · {task.completedAt?.slice(0, 10)}
                      </span>{" "}
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => {
                          if (hydrate({ tasks: [task] }, loadedRevision))
                            setEditor(task);
                          else
                            setError(
                              "历史结果已过期，请刷新历史记录后再打开。",
                            );
                        }}
                      >
                        查看详情
                      </button>
                    </>
                  )}
                />
              </section>
            )}
            {view === "plan" && (
              <PlanningCalendar
                state={calendarState ?? state}
                accountMode={!!account}
                update={updateCalendar}
                onAdd={(date) => openNewTask(date)}
                onEditTask={setEditor}
                onDeleteTask={setDeleteTask}
                onSettings={() => navigate("settings")}
                notify={notify}
              />
            )}
            {view === "goals" && (
              <>
                <PageHeading
                  title="我的目标"
                  action={
                    <button
                      className="button primary"
                      onClick={() => setGoalOpen(true)}
                    >
                      <Plus size={16} />
                      新建目标
                    </button>
                  }
                />
                <div className="goals-grid">
                  {state.goals.map((goal) => {
                    const tasks = state.tasks.filter(
                      (t) => t.goalId === goal.id,
                    );
                    const done = tasks.filter(
                      (t) => t.status === "done",
                    ).length;
                    return (
                      <article className="panel goal-card" key={goal.id}>
                        <button
                          className="goal-card-main"
                          aria-label={`查看目标 ${goal.title}`}
                          onClick={() => {
                            setView("tasks");
                            setGoalFilter(goal.id);
                            setFilter("all");
                          }}
                        >
                          <span className={`goal-icon ${goal.color}`}>
                            <Target size={23} />
                          </span>
                          <ArrowUpRight className="goal-arrow" size={19} />
                          <h2>{goal.title}</h2>
                          <p>{goal.description}</p>
                          <div className="goal-meta">
                            <span>行动进度</span>
                            <strong>
                              {done} / {tasks.length}
                            </strong>
                          </div>
                          <div className="capacity-track">
                            <span
                              style={{
                                width: `${tasks.length ? (done / tasks.length) * 100 : 0}%`,
                              }}
                            />
                          </div>
                          <small>
                            {goal.targetDate
                              ? `目标日期 ${goal.targetDate}`
                              : "按照自己的节奏，持续前进"}
                          </small>
                        </button>
                        <div className="goal-card-actions">
                          <button
                            className="text-button"
                            aria-label={`编辑目标 ${goal.title}`}
                            onClick={() => setEditingGoal(goal)}
                          >
                            编辑目标
                          </button>
                          <button
                            className="text-button"
                            aria-label={`AI 拆解目标 ${goal.title}`}
                            onClick={() =>
                              setAiRequest({ mode: "goal", goalId: goal.id })
                            }
                          >
                            <Sparkles size={14} /> AI 拆解
                          </button>
                        </div>
                      </article>
                    );
                  })}
                  <button
                    className="new-goal"
                    onClick={() => setGoalOpen(true)}
                  >
                    <Plus size={26} />
                    <strong>种下一个新目标</strong>
                    <span>你想让什么慢慢发生？</span>
                  </button>
                </div>
              </>
            )}
            <div hidden={view !== "review"}>
              <ReviewJournal
                cloud={!!account}
                account={account}
                historyVisible={view === "review"}
                hydrate={hydrate}
                state={state}
                update={update}
                notify={notify}
              />
            </div>
            {view === "insights" && (
              <>
                <PageHeading title="数据洞察" />
                <div className="metric-grid">
                  <Metric
                    title="累计已完成"
                    value={
                      account
                        ? (totals?.completed ?? "—")
                        : state.tasks.filter((t) => t.status === "done").length
                    }
                    unit="个任务"
                    icon={<CheckCheck />}
                  />
                  <Metric
                    title="累计专注"
                    value={
                      account
                        ? (totals?.focusMinutes ?? "—")
                        : Math.floor(
                            state.events
                              .filter((e) => e.type === "focus")
                              .reduce((n, e) => n + (e.seconds ?? 0), 0) / 60,
                          )
                    }
                    unit="分钟"
                    icon={<Focus />}
                  />
                  <Metric
                    title="留下的回顾"
                    value={
                      account ? (totals?.reviews ?? "—") : state.reviews.length
                    }
                    unit="天"
                    icon={<BookOpen />}
                  />
                </div>
                <CompletionChart tasks={state.tasks} />
                <GrowthPanel
                  account={account}
                  advanced={access?.advancedGrowth}
                  state={state}
                  onCoach={() => setAiRequest({ mode: "profile" })}
                />
                <div className="soft-note">
                  <Leaf size={18} />
                  <p>
                    数据还在慢慢积累。完成次数不等于个人价值；计时也不等于全部的有效工作。
                  </p>
                </div>
              </>
            )}
            {view === "settings" && (
              <>
                <PageHeading
                  title="个人设置"
                  description={
                    account
                      ? "偏好与业务数据保存在当前云端账户。"
                      : "当前为本地体验。你的数据仅保存在这个浏览器中。"
                  }
                />
                <InstallFlowDay />
                {account && (
                  <CloudAccount
                    account={account}
                    revision={state.revision}
                    saving={saving}
                    refresh={refresh}
                    importLocal={importLocal}
                  />
                )}
                <DataControls
                  account={account}
                  revision={state.revision}
                  access={access}
                  hasPending={!!pending || taskDrafts.length > 0}
                  onClear={refresh}
                />
                <GrowthPreferences
                  state={state}
                  update={update}
                  personalization={access?.personalization}
                />
                <SettingsForm
                  state={state}
                  onSave={(settings) =>
                    commit((s) => ({ ...s, settings }), "偏好已保存")
                  }
                />
                <section className="panel integration-panel">
                  <h2>回顾与进步</h2>
                  <div>
                    <button
                      className="text-button"
                      onClick={() => navigate("review")}
                    >
                      <BookOpen size={17} />
                      每日复盘 <ArrowRight size={14} />
                    </button>
                  </div>
                  <div>
                    <button
                      className="text-button"
                      onClick={() => navigate("insights")}
                    >
                      <BarChart3 size={17} />
                      数据洞察 <ArrowRight size={14} />
                    </button>
                  </div>
                </section>
              </>
            )}
            {view === "plan" && (
              <div className="soft-note execution-load">
                <Clock3 size={17} />
                <span>
                  今日可用 {executionLoad.available} 分钟 · 待执行{" "}
                  {Math.round(plannedMinutes)} 分钟 · 高优先级{" "}
                  {executionLoad.high} 项
                  {executionLoad.over > 0 && " · 建议留出缓冲"}
                </span>
                <button
                  className="button secondary"
                  onClick={() => openAdaptive()}
                >
                  自适应排程
                </button>
              </div>
            )}
            {(view === "today" || view === "goals") && (
              <div className="ai-entry" aria-label="AI 教练入口">
                <span className="muted">
                  <Sparkles size={14} /> AI 执行教练
                </span>
                <button
                  className="button secondary"
                  onClick={() =>
                    setAiRequest({
                      mode: "goal",
                      ...(goalFilter ? { goalId: goalFilter } : {}),
                    })
                  }
                >
                  AI 拆解新目标
                </button>
                {view === "today" && (
                  <>
                    <button
                      className="button secondary"
                      onClick={() => setAiRequest({ mode: "plan" })}
                    >
                      AI 调整今日计划
                    </button>
                    <button
                      className="text-button"
                      onClick={() => setAiRequest({ mode: "profile" })}
                    >
                      查看执行画像
                    </button>
                  </>
                )}
              </div>
            )}
          </main>
        </div>
        <nav className="mobile-nav" aria-label="移动导航">
          {navItems.slice(0, 5).map((item) => (
            <button
              key={item.id}
              className={view === item.id ? "active" : ""}
              onClick={() => navigate(item.id)}
            >
              <item.icon size={20} />
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
        {session && sessionTask && !focusOpen && (
          <button
            className="floating-session"
            onClick={() => setFocusOpen(true)}
          >
            <span className="pulse-dot" />
            <span>{sessionTask.title}</span>
            <strong>{formatSeconds(elapsed)}</strong>
            <Focus size={18} />
          </button>
        )}
        {toast && (
          <div className="toast" role="status">
            <Check size={17} />
            {toast}
          </div>
        )}
        {feedbackView && (
          <Modal title="试用反馈" onClose={() => setFeedbackView(null)}>
            <FeedbackForm
              account={account}
              view={feedbackView}
              onSaved={(message) => {
                setFeedbackView(null);
                notify(message);
              }}
            />
          </Modal>
        )}
        {editor && (
          <Modal
            title={editor === "new" ? "添加一件想做的事" : "任务详情"}
            onClose={() => {
              if (!saving) setEditor(null);
            }}
          >
            {editor === "new" && account && error && (
              <p role="alert" className="delete-text">
                {error}
              </p>
            )}
            <TaskForm
              workspace={state}
              task={editor === "new" ? null : editor}
              goals={state.goals}
              date={newTaskDate}
              onSave={async (task) => {
                if (editor === "new" && account) {
                  if (queueTask(task)) setEditor(null);
                  return;
                }
                if (
                  await commit(
                    (s) => {
                      const existing = s.tasks.find((t) => t.id === task.id);
                      if (
                        editor !== "new" &&
                        JSON.stringify(existing) !== JSON.stringify(editor)
                      )
                        throw new Error(
                          "这项任务已在其他地方修改，请复制草稿后重新打开任务。",
                        );
                      if (existing && existing.date !== task.date) {
                        if (s.session?.taskId === task.id)
                          throw new Error("请先结束专注再修改日期");
                        if (
                          s.blocks.filter((b) => b.taskId === task.id)
                            .length === 1
                        )
                          s = applyCalendarChange(
                            s,
                            task.date
                              ? {
                                  type: "date",
                                  taskId: task.id,
                                  date: task.date,
                                }
                              : { type: "unschedule", taskId: task.id },
                          );
                      }
                      return {
                        ...s,
                        tasks:
                          editor === "new"
                            ? [...s.tasks, task]
                            : s.tasks.map((t) => (t.id === task.id ? task : t)),
                      };
                    },
                    editor === "new"
                      ? "新任务已添加"
                      : "任务已保存，时间安排已保留",
                  )
                )
                  setEditor(null);
              }}
              onDelete={
                editor !== "new"
                  ? () => {
                      setDeleteTask(editor);
                      setEditor(null);
                    }
                  : undefined
              }
            />
            {editor !== "new" && (
              <TaskExecutionDetails
                account={account}
                state={state}
                task={state.tasks.find((t) => t.id === editor.id) ?? editor}
                update={update}
                onPlan={() => {
                  setEditor(null);
                  openAdaptive(editor.id);
                }}
              />
            )}
            {editor !== "new" && (
              <details className="ai-rule-fallback">
                <summary>AI 帮我推进这项任务（基于已保存的内容）</summary>
                <AiCoachPanel
                  key={editor.id}
                  state={state}
                  update={update}
                  account={account}
                  initialMode="help"
                  taskId={editor.id}
                />
              </details>
            )}
          </Modal>
        )}
        {editingGoal && (
          <Modal
            title={deletingGoal ? "删除这个目标？" : "编辑目标"}
            onClose={() => {
              if (saving) return;
              if (deletingGoal) setDeletingGoal(null);
              else setEditingGoal(null);
            }}
          >
            <div hidden={!!deletingGoal}>
              <GoalForm
                goal={editingGoal}
                onDelete={() => {
                  setDeleteGoalTasks(false);
                  setDeletingGoal(editingGoal);
                }}
                onSave={async (title, description, targetDate) => {
                  if (
                    await commit((s) => {
                      const current = s.goals.find(
                        (g) => g.id === editingGoal.id,
                      );
                      if (
                        JSON.stringify(current) !== JSON.stringify(editingGoal)
                      )
                        throw new Error(
                          "这个目标已在其他地方修改，请保留草稿并重新打开。",
                        );
                      return {
                        ...s,
                        goals: s.goals.map((g) =>
                          g.id === editingGoal.id
                            ? { ...g, title, description, targetDate }
                            : g,
                        ),
                      };
                    }, "目标已保存")
                  )
                    setEditingGoal(null);
                }}
              />
            </div>
            {deletingGoal && (
              <>
                <p className="dialog-description">
                  确认删除「{deletingGoal.title}
                  」？此操作无法撤销。请选择如何处理关联的{" "}
                  {
                    state.tasks.filter((t) => t.goalId === deletingGoal.id)
                      .length
                  }{" "}
                  项任务（含已完成任务）。
                </p>
                <fieldset className="goal-delete-options">
                  <legend>关联任务如何处理？</legend>
                  <label>
                    <input
                      type="radio"
                      name="goal-delete-mode"
                      checked={!deleteGoalTasks}
                      onChange={() => setDeleteGoalTasks(false)}
                    />
                    保留关联任务，改为独立任务
                  </label>
                  <label>
                    <input
                      type="radio"
                      name="goal-delete-mode"
                      checked={deleteGoalTasks}
                      onChange={() => setDeleteGoalTasks(true)}
                    />
                    同时删除关联任务和它们的时间安排
                  </label>
                </fieldset>
                <p className="dialog-description">
                  {deleteGoalTasks
                    ? "关联任务和时间块将一并删除，历史执行记录仍保留。"
                    : "只删除目标，任务、日期、时间安排和执行记录都会保留。"}
                </p>
                <div className="form-footer">
                  <button
                    autoFocus
                    className="button secondary"
                    onClick={() => setDeletingGoal(null)}
                  >
                    返回编辑
                  </button>
                  <button
                    className="button danger"
                    onClick={async () => {
                      if (
                        await commit(
                          (s) => removeGoal(s, deletingGoal, deleteGoalTasks),
                          deleteGoalTasks
                            ? "目标及关联任务已删除，历史执行记录已保留"
                            : "目标已删除，关联任务已保留",
                          deleteGoalTasks
                            ? { removeGoalsWithTasks: [deletingGoal.id] }
                            : undefined,
                        )
                      ) {
                        if (goalFilter === deletingGoal.id) setGoalFilter(null);
                        setDeletingGoal(null);
                        setEditingGoal(null);
                      }
                    }}
                  >
                    {deleteGoalTasks
                      ? "确认删除目标及关联任务"
                      : "确认删除目标"}
                  </button>
                </div>
              </>
            )}
          </Modal>
        )}
        {goalOpen && (
          <Modal
            title="种下一个新目标"
            onClose={() => {
              if (!saving) setGoalOpen(false);
            }}
          >
            <GoalForm
              onSave={async (title, description, targetDate) => {
                if (
                  await commit(
                    (s) => ({
                      ...s,
                      goals: [
                        ...s.goals,
                        {
                          id: uid(),
                          title,
                          description,
                          targetDate,
                          color: "green",
                        },
                      ],
                    }),
                    "目标已创建",
                  )
                )
                  setGoalOpen(false);
              }}
            />
          </Modal>
        )}
        {deleteTask && (
          <Modal
            title="删除这项任务？"
            onClose={() => {
              if (!saving) setDeleteTask(null);
            }}
          >
            <p className="dialog-description">
              「{deleteTask.title}
              」将从任务列表和计划中移除。历史执行事件会保留，其他任务和拆分步骤不会随之删除。
            </p>
            <div className="form-footer">
              <button
                className="button secondary"
                onClick={() => setDeleteTask(null)}
              >
                保留任务
              </button>
              <button
                className="button danger"
                onClick={async () => {
                  if (session?.taskId === deleteTask.id) {
                    notify("请先结束这项任务的专注");
                    return;
                  }
                  if (
                    await commit(
                      (s) => ({
                        ...s,
                        tasks: removeTaskLinks(
                          s.tasks,
                          new Set([deleteTask.id]),
                        ),
                        blocks: s.blocks.filter(
                          (b) => b.taskId !== deleteTask.id,
                        ),
                      }),
                      "任务已删除",
                    )
                  )
                    setDeleteTask(null);
                }}
              >
                确认删除
              </button>
            </div>
          </Modal>
        )}
        {aiRequest && (
          <Modal
            title="AI 执行教练"
            onClose={() => {
              if (!saving) setAiRequest(null);
            }}
          >
            <AiCoachPanel
              state={state}
              update={update}
              account={account}
              initialMode={aiRequest.mode}
              goalId={aiRequest.goalId ?? null}
            />
          </Modal>
        )}
        {coachTask && (
          <Modal
            title="一起找到更容易的开始"
            onClose={() => {
              if (!saving) setCoachTask(null);
            }}
          >
            <AiCoachPanel
              state={state}
              update={update}
              account={account}
              initialMode="help"
              taskId={coachTask.id}
            />
            <details className="ai-rule-fallback">
              <summary>使用原规则教练（不调用模型）</summary>
              <div className="coach-context">
                <Sparkles size={19} />
                <div>
                  <strong>{coachTask.title}</strong>
                  <span>规则教练 · 选择你此刻的感受</span>
                </div>
              </div>
              <div className="obstacle-options">
                {(
                  [
                    { id: "large", label: "任务太大了" },
                    { id: "unclear", label: "不知道从哪开始" },
                    { id: "tired", label: "有点累了" },
                  ] as const
                ).map((item) => (
                  <button
                    className={obstacle === item.id ? "chosen" : ""}
                    key={item.id}
                    onClick={() => setObstacle(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <div className="suggestion">
                <span className="eyebrow">
                  建议的下一步 ·{" "}
                  {recoverySuggestion(coachTask.title, obstacle).minutes} 分钟
                </span>
                <h3>{recoverySuggestion(coachTask.title, obstacle).step}</h3>
                <p>{recoverySuggestion(coachTask.title, obstacle).detail}</p>
              </div>
              <p className="dialog-description">
                确认后添加一项小任务，原任务会保留，不会自动改期或完成。
              </p>
              <div className="form-footer">
                <button
                  className="button secondary"
                  onClick={() => setCoachTask(null)}
                >
                  先不调整
                </button>
                <button
                  className="button primary"
                  onClick={async () => {
                    const suggestion = recoverySuggestion(
                      coachTask.title,
                      obstacle,
                    );
                    if (
                      await commit(
                        (s) => ({
                          ...s,
                          tasks: [
                            ...s.tasks,
                            {
                              ...coachTask,
                              id: uid(),
                              title: suggestion.step.slice(0, 200),
                              notes: suggestion.detail,
                              minutes: suggestion.minutes,
                              status: "todo",
                              completedAt: null,
                              createdAt: new Date().toISOString(),
                              date: today,
                            },
                          ],
                        }),
                        "小行动已添加，由你决定何时开始",
                      )
                    )
                      setCoachTask(null);
                  }}
                >
                  <Plus size={16} />
                  添加这个小行动
                </button>
              </div>
            </details>
          </Modal>
        )}
        {onboardingOpen && (
          <Modal
            title="初次设置"
            onClose={() => {
              if (!saving) setOnboardingOpen(false);
            }}
          >
            <FirstRun
              state={state}
              update={update}
              onClose={() => setOnboardingOpen(false)}
            />
          </Modal>
        )}
        {adaptiveOpen && (
          <Modal
            title="自适应排程"
            onClose={() => {
              if (!saving) setAdaptiveOpen(false);
            }}
          >
            <AdaptivePanel
              state={state}
              account={account}
              taskId={adaptiveTask}
              update={update}
              onSaved={() => {
                setAdaptiveOpen(false);
                notify("调整后的计划已保存");
              }}
            />
          </Modal>
        )}
        {focusOpen && sessionTask && session && (
          <Modal
            title="此刻，只做这一件事"
            onClose={() => {
              if (!saving) setFocusOpen(false);
            }}
          >
            <div className="focus-dialog">
              <span className="focus-flower">✳</span>
              <h2>{sessionTask.title}</h2>
              <p>{sessionTask.notes || "不用做得完美，只需向前一点。"}</p>
              <div className="timer">{formatSeconds(elapsed)}</div>
              <span className="muted">
                {session.running
                  ? "正在专注 · 切换页面后仍会计时"
                  : "已暂停 · 休息一下也很好"}
              </span>
              <div className="focus-controls">
                <button
                  className="button secondary"
                  onClick={() =>
                    commit((s) =>
                      executionCommand(
                        s,
                        sessionTask.id,
                        session.running ? "pause" : "resume",
                      ),
                    )
                  }
                >
                  {session.running ? <Pause size={17} /> : <Play size={17} />}{" "}
                  {session.running ? "暂停" : "继续"}
                </button>
                <button
                  className="button primary"
                  onClick={async () => {
                    if (await toggleTask(sessionTask)) setFocusOpen(false);
                  }}
                >
                  <Check size={17} />
                  完成任务
                </button>
              </div>
              <button className="text-button" onClick={stopFocus}>
                结束本次专注，保留任务
              </button>
              <small>
                有效专注表只累计运行时间，暂停期间计入经过时间。计时仍依赖手动暂停。
              </small>
              {elapsed > sessionTask.minutes * 60 && (
                <p role="status">
                  这一项已超过估时。结束专注后可在自适应排程里补留时间。
                </p>
              )}
            </div>
          </Modal>
        )}
      </div>
    </>
  );
}
function PageHeading({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <section className="page-heading">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {action}
    </section>
  );
}
function Metric({
  title,
  value,
  unit,
  icon,
}: {
  title: string;
  value: number | string;
  unit: string;
  icon: ReactNode;
}) {
  return (
    <section className="panel metric">
      <span className="goal-icon green">{icon}</span>
      <p>{title}</p>
      <strong>
        {value}
        <small>{unit}</small>
      </strong>
    </section>
  );
}
function formatSeconds(seconds: number) {
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}
