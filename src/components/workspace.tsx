"use client";
import {
  useEffect,
  useMemo,
  useCallback,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  ArrowRight,
  BarChart3,
  Bell,
  BookOpen,
  CalendarDays,
  CalendarRange,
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
  focusSeconds,
  isPending,
  removeTaskLinks,
  taskPhase,
  taskStatusLabels,
} from "@/modules/core/execution";
import { loadForDay } from "@/modules/core/growth";
import { formatDuration, wholeMinutes } from "@/modules/core/format";
import { FixedTimeSettings } from "./fixed-time-settings";
import {
  clearInactiveReservations,
  hasActiveOccurrence,
  materializeOccurrence,
  repeatLabel,
  seriesTemplate,
  updateSeries,
  visibleSeriesIds,
  withOccurrences,
} from "@/modules/core/recurrence";
import { FocusZen, SessionTime } from "./workspace/focus-zen";
import { ThemeControl } from "./workspace/theme-control";
import { TodayView } from "./workspace/today-view";
import { WorkspaceEmpty } from "./workspace/workspace-empty";
import { InkCheck } from "./workspace/paper-art";
import { CoachFlower, useCoachFlower } from "./workspace/coach-flower";
import { PlantFeedback, type PlantNotice } from "./workspace/plant-feedback";
import { stageForFocus } from "@/modules/core/rhythm-plant";
import type { parseQuickTaskInput } from "@/modules/coach/task-intent";
import type { CoachInput } from "@/modules/coach/schema";
import { AiCoachPanel } from "./coach/lazy";
import type { CoachMemory } from "./coach/use-coach";
import { CompletionChart } from "@/components/completion-chart";
import {
  DataControls,
  FirstRun,
  HistoryList,
  useAccess,
} from "./saas-controls";
import { LocalWorkspaceRepository } from "@/modules/core/repository";
import {
  cloudData,
  cloudSessionExpired,
  downloadBackup,
  subscribeCloudSession,
  type Account,
} from "@/modules/cloud/client";
import { CloudAccount } from "./cloud-account";
import "./cloud.css";
import { useWorkspace } from "@/modules/core/use-workspace";
import { goalStatus, removeGoal } from "@/modules/core/goals";
import {
  currentTask,
  orderTasks,
  priorityLabel,
  taskGroups,
  selectTodayTasks,
  selectOverdueTasks,
  type TaskOrder,
} from "@/modules/core/task-order";
import {
  type AppState,
  type Task,
  type FixedTime,
  type Goal,
  localDate,
  uid,
} from "@/modules/core/model";
import { addDays, applyCalendarChange } from "@/modules/planning/calendar";
import { clockTime } from "@/modules/planning/scheduler";
import { recoverySuggestion, type Obstacle } from "@/modules/coach/coach";
import { FeedbackForm } from "./feedback-form";
import { Modal } from "./workspace/dialog";
import { TaskForm } from "./workspace/task-form";
import { GoalForm } from "./workspace/goal-form";
import { GoalsView } from "./workspace/goals-view";
import { SettingsForm } from "./workspace/settings-form";
import {
  PhotoRetention,
  PhotoSettings,
  TaskPhoto,
  TaskPhotosProvider,
} from "./workspace/task-photos";
import { InstallFlowDay } from "./pwa";
// These views need to work even if the network drops just after opening today.
import { PlanningCalendar } from "./planning-calendar";
import { ReviewJournal } from "./review-journal";

type View =
  "today" | "tasks" | "plan" | "goals" | "review" | "insights" | "settings";
const mobileItems = [
  { id: "today", label: "我的一天", short: "今天", icon: Sun },
  { id: "tasks", label: "所有任务", short: "任务", icon: ListTodo },
  { id: "plan", label: "计划日历", short: "日历", icon: CalendarDays },
  { id: "goals", label: "我的目标", short: "目标", icon: Target },
  { id: "review", label: "每日复盘", short: "复盘", icon: BookOpen },
] as const;
const navItems = [
  ...mobileItems,
  { id: "insights", label: "数据洞察", icon: BarChart3 },
] as const;
export function Workspace({
  account,
  tryMode = false,
}: {
  account?: Account;
  tryMode?: boolean;
}) {
  const sessionExpired = useSyncExternalStore(
    subscribeCloudSession,
    () => cloudSessionExpired(account?.id),
    () => false,
  );
  const {
    state,
    calendarState,
    batch,
    batchFailure,
    syncing,
    updateCalendar,
    updateFast,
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
  } = useWorkspace(account, tryMode);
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
        setLocalSource(!!new LocalWorkspaceRepository().loadUserData());
      } catch {}
    }
  }, [account]);
  const [view, setView] = useState<View>("today");
  const [reviewOpened, setReviewOpened] = useState(false);
  const [flowerVisible, toggleFlower] = useCoachFlower();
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
  const [fixedEditor, setFixedEditor] = useState<FixedTime | "new" | null>(
    null,
  );
  const fixedPreference = "flowday.fold-fixed." + (account?.id ?? "local");
  const [foldFixed, setFoldFixed] = useState(true);
  useEffect(() => {
    try {
      setFoldFixed(localStorage.getItem(fixedPreference) !== "off");
    } catch {
      /* Keep today's default when storage is unavailable. */
    }
  }, [fixedPreference]);
  const [seriesEditDate, setSeriesEditDate] = useState<string>();
  const [newDaily, setNewDaily] = useState(false);
  const [editor, setEditor] = useState<Task | "new" | null>(null);
  const [newTask, setNewTask] = useState<{
    date: string;
    goalId?: string;
    template?: Task;
  }>({ date: localDate() });
  const [goalOpen, setGoalOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);
  const [deletingGoal, setDeletingGoal] = useState<Goal | null>(null);
  const [deleteGoalTasks, setDeleteGoalTasks] = useState(false);
  const [adaptiveOpen, setAdaptiveOpen] = useState(false);
  const [adaptiveTask, setAdaptiveTask] = useState<string>();
  const [coachTask, setCoachTask] = useState<Task | null>(null);
  const coachMemory = useRef<CoachMemory | null>(null);
  const [aiRequest, setAiRequest] = useState<{
    mode: CoachInput["mode"];
    goalId?: string;
  } | null>(null);
  const [obstacle, setObstacle] = useState<Obstacle>("large");
  const [toast, setToast] = useState<string | PlantNotice>("");
  const celebrating = typeof toast !== "string";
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
      // The workspace only reads hours and minutes. Timer seconds belong to
      // the two focus displays, including after returning from the background.
      let minute = Math.floor(Date.now() / 60000);
      setNow(Date.now());
      timer = window.setInterval(() => {
        const time = Date.now();
        if (Math.floor(time / 60000) === minute) return;
        minute = Math.floor(time / 60000);
        setNow(time);
      }, 1000);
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
  function openNewTask(
    date = localDate(),
    goalId?: string,
    template?: Task,
    daily = false,
  ) {
    setNewDaily(daily);
    setSeriesEditDate(undefined);
    setNewTask({ date, goalId, template });
    setEditor("new");
  }
  const notify = (message: string) => setToast(message);
  const tasks = state?.tasks;
  const blocks = state?.blocks;
  const events = state?.events;
  const plantHistory = useMemo(() => {
    const counts = new Map<string, number>(
      Array.from({ length: 7 }, (_, i) => [addDays(today, -i - 1), 0]),
    );
    let recordedSeconds = 0;
    for (const event of events ?? []) {
      if (event.type !== "complete" && event.type !== "focus") continue;
      const date = localDate(new Date(event.at));
      if (event.type === "focus") {
        if (date === today) recordedSeconds += event.seconds ?? 0;
      } else if (counts.has(date)) counts.set(date, counts.get(date)! + 1);
    }
    return { recordedSeconds, recent7DaysDone: [...counts.values()] };
  }, [events, today]);
  const todayTasks = useMemo(() => {
    if (!state) return [];
    const projected = withOccurrences(state, [today], today);
    return selectTodayTasks(
      projected.tasks.filter(
        (task) =>
          task.status === "done" ||
          task.id === state.session?.taskId ||
          hasActiveOccurrence(state, task, today),
      ),
      state.blocks,
      today,
    );
  }, [state, today]);
  const { doneToday, pendingToday } = useMemo(
    () => ({
      doneToday: todayTasks.filter((task) => task.status === "done"),
      pendingToday: todayTasks.filter((task) => task.status === "todo"),
    }),
    [todayTasks],
  );
  // Keep a checkmark under the pointer for this visit. The original rows
  // determine placement only. Counts, actions and content use live tasks.
  const [heldRows, setHeldRows] = useState<{
    today: Task[];
    original: Map<string, Task>;
    heroHeight?: number;
    heights: Map<string, number>;
  } | null>(null);
  const [historyLimit, setHistoryLimit] = useState(15);
  useEffect(() => {
    setHeldRows(null);
    setHistoryLimit(15);
  }, [view, filter, taskOrder, goalFilter, query, today]);
  const resetMeasurements = useCallback(() => {
    setHeldRows(
      (rows) => rows && { ...rows, heights: new Map(), heroHeight: undefined },
    );
  }, []);
  useEffect(() => {
    window.addEventListener("resize", resetMeasurements);
    return () => window.removeEventListener("resize", resetMeasurements);
  }, [resetMeasurements]);
  const visibleTasks = useMemo(() => {
    if (view !== "tasks" || !state) return [];
    const series = visibleSeriesIds(state.tasks, today);
    const search = query.trim().toLowerCase();
    return orderTasks(
      state.tasks
        .map((task) => {
          const original = heldRows?.original.get(task.id);
          return original
            ? {
                ...task,
                status: original.status,
                completedAt: original.completedAt,
              }
            : task;
        })
        .filter(
          (task) =>
            (task.execution?.recurrence
              ? filter !== "done" && series.has(task.id)
              : (filter === "all" ||
                  (filter === "todo"
                    ? isPending(task)
                    : task.status === filter)) &&
                (task.status === "done" ||
                  !task.execution?.occurrence ||
                  task.date === today)) &&
            (!goalFilter || task.goalId === goalFilter) &&
            task.title.toLowerCase().includes(search),
        ),
      taskOrder,
    );
  }, [state, today, view, filter, goalFilter, query, taskOrder, heldRows]);
  const taskSections = useMemo(
    () => taskGroups(visibleTasks, taskOrder, today),
    [visibleTasks, taskOrder, today],
  );
  const currentRows = useMemo(
    () =>
      heldRows &&
      new Map([...(tasks ?? []), ...todayTasks].map((t) => [t.id, t])),
    [heldRows, tasks, todayTasks],
  );
  const shownToday = useMemo(() => {
    if (!heldRows || !currentRows || view !== "today") return todayTasks;
    const current = new Map(todayTasks.map((t) => [t.id, t]));
    const ordered: Task[] = [];
    for (const row of heldRows.today) {
      const live = current.get(row.id);
      const original = heldRows.original.get(row.id);
      if (
        original &&
        currentRows.has(row.id) &&
        (live || currentRows.get(row.id)?.status === "done")
      )
        ordered.push(original);
      else if (live) ordered.push(live);
      current.delete(row.id);
    }
    return ordered.concat([...current.values()]);
  }, [heldRows, currentRows, todayTasks, view]);
  const goalsById = useMemo(
    () => new Map(state?.goals.map((g) => [g.id, g])),
    [state?.goals],
  );
  const timesByTask = useMemo(() => {
    const times = new Map<string, string[]>();
    const completedSlots = doneToday.flatMap((task) =>
      (task.execution?.calendarHistory ?? [])
        .filter((s) => !s.moved && s.date === today)
        .map((slot) => ({ ...slot, taskId: task.id })),
    );
    for (const block of [...(blocks ?? []), ...completedSlots]
      .filter((b) => b.date === today)
      .sort((a, b) => a.start - b.start)) {
      const ranges = times.get(block.taskId) ?? [];
      ranges.push(`${clockTime(block.start)}–${clockTime(block.end)}`);
      times.set(block.taskId, ranges);
    }
    return times;
  }, [blocks, today, doneToday]);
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
        <h2>{sessionExpired ? "登录已失效" : "数据需要检查"}</h2>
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
  const session = state.session;
  const sessionTask = state.tasks.find((t) => t.id === session?.taskId);
  const topTask = sessionTask ?? recommendation.task;
  const currentReservation =
    recommendation.block?.taskId === topTask?.id
      ? recommendation.block
      : undefined;
  const goalOf = (t: Task) => (t.goalId ? goalsById.get(t.goalId) : undefined);
  const visibleGoal = state.goals.find((goal) => goal.id === goalFilter);
  const activeGoals = state.goals.filter(
    (goal) => goalStatus(goal) === "active",
  );
  const plantDay = {
    ...plantHistory,
    todayDone: doneToday.length,
    todayTotal: todayTasks.length,
  };
  const totalFocusMinutes = account
    ? totals?.focusMinutes
    : view === "insights"
      ? wholeMinutes(
          state.events.reduce(
            (sum, event) =>
              sum + (event.type === "focus" ? (event.seconds ?? 0) : 0),
            0,
          ),
        )
      : undefined;
  const overdue = view === "today" ? overdueForToday(state) : [];
  function overdueForToday(workspace: AppState) {
    const scheduled = new Set(
      workspace.blocks
        .filter((block) => block.date === today)
        .map((block) => block.taskId),
    );
    return selectOverdueTasks(workspace.tasks, today).filter(
      (task) =>
        !scheduled.has(task.id) && task.id !== workspace.session?.taskId,
    );
  }
  async function moveOverdue(selected: Task[], when: "today" | "tomorrow") {
    const snapshot = new Map(selected.map((task) => [task.id, task.date]));
    const date = when === "today" ? today : addDays(today, 1);
    return commitFast(
      (workspace) => {
        const movable = new Set(
          overdueForToday(workspace)
            .filter((task) => snapshot.get(task.id) === task.date)
            .map((task) => task.id),
        );
        if (movable.size !== snapshot.size)
          throw new Error("这些任务已有更新，请核对后重试。");
        return {
          ...workspace,
          tasks: workspace.tasks.map((task) =>
            movable.has(task.id) ? { ...task, date } : task,
          ),
        };
      },
      when === "today" ? "已放到今天" : "已顺延到明天",
    );
  }
  async function quickAdd(input: ReturnType<typeof parseQuickTaskInput>) {
    const id = uid();
    const task: Task = {
      id,
      title: input.title,
      notes: "",
      date: input.date ?? today,
      minutes: input.minutes ?? 30,
      priority: input.priority ?? "medium",
      goalId: input.goalId ?? null,
      createdAt: new Date().toISOString(),
      status: "todo",
      completedAt: null,
      ...(input.repeat && {
        execution: { recurrence: { ...input.repeat, seriesId: id } },
      }),
    };
    if (input.start !== undefined) {
      const start = input.start;
      return commitFast(
        (workspace) =>
          applyCalendarChange(
            { ...workspace, tasks: [...workspace.tasks, task] },
            {
              type: "schedule",
              taskId: id,
              date: task.date,
              start,
              end: start + task.minutes,
            },
          ),
        "任务已加入计划日历",
      );
    }
    if (account && !navigator.onLine) return queueTask(task);
    return commitFast(
      (workspace) => ({ ...workspace, tasks: [...workspace.tasks, task] }),
      "新任务已添加",
    );
  }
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
  function commitFast(change: (s: AppState) => AppState, message?: string) {
    return updateFast(change, message ? () => notify(message) : undefined);
  }
  function finishTask(task: Task, kind: "stop" | "complete") {
    const at = Date.now();
    const seconds = session?.taskId === task.id ? focusSeconds(session, at) : 0;
    return updateFast(
      (s) => executionCommand(s, task.id, kind, at),
      () =>
        setToast({
          kind,
          seconds,
          previousStage: stageForFocus(plantDay),
          title: task.title,
          forToday:
            task.date === localDate(new Date(at)) &&
            todayTasks.some((t) => t.id === task.id),
        }),
    );
  }
  function toggleTask(task: Task) {
    // An earlier celebration should disappear immediately on a new toggle.
    setToast("");
    const command = task.execution?.abandonedAt
      ? "restore"
      : task.status === "done"
        ? "reopen"
        : "complete";
    if (command === "complete") return finishTask(task, command);
    return commitFast(
      (s) => executionCommand(s, task.id, command),
      "任务已重新打开",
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
      !(await commitFast((s) => executionCommand(s, task.id, "start")))
    )
      return;
    setFocusOpen(true);
  }
  async function stopFocus() {
    if (sessionTask && (await finishTask(sessionTask, "stop")))
      setFocusOpen(false);
  }
  function openAdaptive(taskId?: string) {
    setAdaptiveTask(taskId);
    setAdaptiveOpen(true);
  }
  function openCoach() {
    setNotifications(false);
    setAccountMenu(false);
    setAiRequest({ mode: "ask" });
  }
  function navigate(next: View) {
    if (next === "plan" && view !== "plan")
      window.scrollTo({ top: 0, behavior: "instant" });
    if (next === "review") setReviewOpened(true);
    if (next === "tasks") setFilter("todo");
    if (next === "today") setFilter("all");
    setView(next);
    setAccountMenu(false);
    setGoalFilter(null);
    setQuery("");
  }
  const renderTaskRow = (row: Task, compact = false) => {
    const task = currentRows?.get(row.id) ?? row;
    const goal = goalOf(task);
    const phase = taskPhase(state, task, today);
    const schedule = timesByTask.get(task.id);
    return (
      <div
        key={task.id}
        className={`task-row ${task.status === "done" ? "is-done" : ""}`}
        data-hold={heldRows?.heights.has(task.id) || undefined}
        style={{ height: heldRows?.heights.get(task.id) }}
      >
        {task.execution?.recurrence ? (
          <span
            className="task-check repeat-symbol"
            title="重复计划，点击标题编辑规则"
          >
            <CalendarRange size={17} aria-hidden />
          </span>
        ) : (
          <button
            className="task-check"
            disabled={pendingTaskIds.has(task.id)}
            onClick={(event) => {
              const button = event.currentTarget;
              const rowHeight =
                button.parentElement!.getBoundingClientRect().height;
              const heroHeight =
                heldRows?.heroHeight ??
                button
                  .closest(".main-column")
                  ?.querySelector(".focus-hero")
                  ?.getBoundingClientRect().height;
              setHeldRows({
                today: shownToday,
                original: new Map(heldRows?.original).set(row.id, row),
                heights: new Map(heldRows?.heights).set(task.id, rowHeight),
                heroHeight,
              });
              void toggleTask(task);
            }}
            aria-label={
              task.execution?.abandonedAt
                ? `恢复 ${task.title}`
                : task.status === "done"
                  ? `重新打开 ${task.title}`
                  : `完成 ${task.title}`
            }
          >
            {task.status === "done" && <InkCheck />}
          </button>
        )}
        <button
          className="task-main"
          disabled={pendingTaskIds.has(task.id)}
          onClick={() => {
            setSeriesEditDate(undefined);
            setEditor(task);
          }}
        >
          <strong>{task.title}</strong>
          <span className="task-details">
            <span
              className="task-time"
              data-scheduled={!!schedule || undefined}
              title={schedule?.join("、")}
            >
              <Clock3 size={12} />
              {schedule
                ? `${schedule[0]}${schedule.length > 1 ? " +" + (schedule.length - 1) : ""}`
                : `${task.minutes} 分钟`}
            </span>
            {!compact &&
              task.date &&
              task.date !== today &&
              (!task.execution?.recurrence || task.date > today) && (
                <time dateTime={task.date}>{task.date}</time>
              )}
            {task.execution?.dueDate &&
              task.execution.dueDate !== task.date && (
                <span>{task.execution.dueDate} 截止</span>
              )}
            {(task.execution?.recurrence ||
              task.execution?.occurrence ||
              (phase !== "pending" && phase !== "done")) && (
              <small data-phase={phase}>
                {task.execution?.recurrence
                  ? repeatLabel(task.execution.recurrence) + "重复"
                  : task.execution?.occurrence
                    ? task.status === "done"
                      ? "已打卡"
                      : "重复行动"
                    : taskStatusLabels[phase]}
              </small>
            )}
            {pendingTaskIds.has(task.id) && (
              <small>
                {online && !taskSyncError ? "待同步" : "保留在本机"}
              </small>
            )}
            {goal && (
              <span className="task-goal" title={goal.title}>
                <i className={`dot ${goal.color}`} />
                {goal.title}
              </span>
            )}
          </span>
        </button>
        <TaskPhoto task={task} />
        {task.status !== "done" && (
          <span
            className={`priority ${task.priority}`}
            title={priorityLabel[task.priority]}
            aria-label={priorityLabel[task.priority]}
          >
            <Flag size={12} />
            <span>{priorityLabel[task.priority]}</span>
          </span>
        )}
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
  };
  const activeTab = mobileItems.findIndex((item) => item.id === view);
  const linkedTaskIds = deletingGoal
    ? state.tasks
        .filter((t) => t.goalId === deletingGoal.id)
        .map((task) => task.id)
    : [];
  function syncLabel() {
    if (saving) return "正在保存…";
    if (account && !online) return batch ? "离线待同步" : "离线 · 未同步";
    if (batchFailure === "rejected") return "未保存";
    if (batchFailure) return "待确认";
    if (syncing) return "同步中…";
    if (batch) return batch.kind === "calendar" ? "安排待同步" : "同步中…";
    if (error || syncIssue || pending) return "请检查保存状态";
    if (!account) return "本地已保存";
    if (taskDrafts.length)
      return taskSyncError ? "有任务待同步" : "同步任务中…";
    return "云端已同步";
  }
  const heading = {
    today: "我的一天",
    tasks: "所有任务",
    plan: "计划日历",
    goals: "我的目标",
    review: "每日复盘",
    insights: "数据洞察",
    settings: "个人设置",
  }[view];
  const photoOwner = account
    ? `account:${account.id}`
    : tryMode
      ? "try"
      : "local";
  return (
    <TaskPhotosProvider key={photoOwner} owner={photoOwner} notify={notify}>
      {saving && (
        <div className="cloud-saving" role="status">
          正在保存，请稍候…
        </div>
      )}
      <div
        className="app-shell"
        data-celebrating={celebrating || undefined}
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
          <nav aria-label="主导航">
            {navItems.map((item) => (
              <button
                key={item.id}
                className={`nav-item ${view === item.id ? "active" : ""}`}
                aria-current={view === item.id ? "page" : undefined}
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
          {!tryMode && (
            <button
              className="nav-item coach-nav"
              aria-haspopup="dialog"
              onClick={openCoach}
            >
              <CoachFlower companion /> AI 教练
            </button>
          )}
          <div className="sidebar-bottom">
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
            <div className="mobile-brand">
              <Leaf size={17} aria-hidden="true" /> FlowDay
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
                data-background-sync={batch ? "" : undefined}
                data-session-expired={sessionExpired || undefined}
              >
                <span aria-hidden="true" />
                {sessionExpired ? (
                  <a
                    className="sync-label"
                    href="/auth"
                    title="重新登录"
                    aria-label="登录已失效，重新登录"
                  >
                    登录已失效
                  </a>
                ) : (
                  <span className="sync-label">{syncLabel()}</span>
                )}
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
                    {!tryMode && (
                      <>
                        <button
                          className="text-button mobile-insights-link"
                          aria-haspopup="dialog"
                          onClick={openCoach}
                        >
                          <Sparkles size={16} /> 打开 AI 教练
                        </button>
                        <button
                          className="text-button mobile-insights-link"
                          onClick={() => {
                            toggleFlower();
                            setAccountMenu(false);
                          }}
                        >
                          {flowerVisible ? "收起教练小花" : "显示教练小花"}
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="text-button mobile-insights-link"
                      onClick={() => navigate("insights")}
                    >
                      <BarChart3 size={16} /> 数据洞察
                    </button>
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
          {tryMode && (
            <div className="try-banner">
              <span>本地体验中 · 数据保存在本浏览器</span>
              <a href="/auth">
                登录同步到云端 <ArrowRight size={14} />
              </a>
            </div>
          )}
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
                (pending && (!batch || !online || batchFailure))) && (
                <section
                  className="soft-note execution-load"
                  aria-label="云端保存状态"
                >
                  <span role="status">
                    {conflict
                      ? "检测到云端版本冲突。可以导出未保存变更，再同步云端。"
                      : pending
                        ? batchFailure === "rejected"
                          ? "更改未保存，已恢复上次确认的内容。"
                          : online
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
                        disabled={!online || conflict || syncing}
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
                        disabled={syncing}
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
            {view === "today" &&
              state.tasks.some((t) =>
                ["t1", "t2", "t3", "t4"].includes(t.id),
              ) && (
                <div className="sample-banner">
                  <Leaf size={13} />
                  <span>以下含可编辑的示例任务</span>
                  <button onClick={() => openNewTask()}>
                    添加我的任务 <ArrowRight size={13} />
                  </button>
                </div>
              )}
            {view === "today" && (
              <TodayView
                state={state}
                now={now}
                today={today}
                displayRows={shownToday}
                foldFixed={foldFixed}
                onEditFixed={setFixedEditor}
                heroHeight={heldRows?.heroHeight}
                pendingToday={pendingToday}
                doneToday={doneToday}
                pendingTaskIds={pendingTaskIds}
                topTask={topTask}
                topGoal={topTask && goalOf(topTask)}
                sessionTask={sessionTask}
                sessionRunning={session?.running}
                currentReservation={currentReservation}
                executionLoad={executionLoad}
                focusMinutes={wholeMinutes(plantDay.recordedSeconds)}
                plantStage={stageForFocus(
                  plantDay,
                  session ? focusSeconds(session, now) : 0,
                )}
                filter={filter}
                setFilter={setFilter}
                overdue={overdue}
                saving={saving}
                openNewTask={openNewTask}
                startTask={startTask}
                renderTask={(task) => renderTaskRow(task, true)}
                onPlan={() => navigate("plan")}
                onReview={() => navigate("review")}
                onGoals={() => setView("goals")}
                onGoalTasks={(id) => {
                  setView("tasks");
                  setGoalFilter(id);
                }}
                onCoach={(task) => {
                  setCoachTask(task);
                  setObstacle("large");
                }}
                onAdaptive={openAdaptive}
                onQuickAdd={quickAdd}
                onMoveOverdue={moveOverdue}
              />
            )}
            {view === "tasks" && (
              <>
                <PageHeading
                  title={
                    goalFilter ? (visibleGoal?.title ?? "目标行动") : "所有任务"
                  }
                  action={
                    (!visibleGoal || goalStatus(visibleGoal) === "active") && (
                      <button
                        className="button primary"
                        onClick={() => openNewTask(today, visibleGoal?.id)}
                      >
                        <Plus size={16} />
                        新建任务
                      </button>
                    )
                  }
                />
                <section className="panel">
                  <div className="list-toolbar">
                    <div className="tabs">
                      <button
                        className={filter === "all" ? "selected" : ""}
                        aria-pressed={filter === "all"}
                        onClick={() => setFilter("all")}
                      >
                        全部
                      </button>
                      <button
                        className={filter === "todo" ? "selected" : ""}
                        aria-pressed={filter === "todo"}
                        onClick={() => setFilter("todo")}
                      >
                        待完成
                      </button>
                      <button
                        className={filter === "done" ? "selected" : ""}
                        aria-pressed={filter === "done"}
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
                  {taskSections.map((section) => {
                    const completed = section.label === "已完成";
                    const count = section.tasks.length;
                    if (
                      completed &&
                      filter === "all" &&
                      !goalFilter &&
                      !query.trim()
                    )
                      return (
                        <button
                          className="completed-archive"
                          key={section.label}
                          type="button"
                          onClick={() => setFilter("done")}
                        >
                          <CheckCheck size={17} /> 查看已完成{" "}
                          <span>{count}</span>
                          <ChevronRight size={16} />
                        </button>
                      );
                    return (
                      <div className="task-section" key={section.label}>
                        {taskSections.length > 1 && (
                          <h2>
                            {section.label}
                            <span>{count}</span>
                          </h2>
                        )}
                        {(completed
                          ? section.tasks.slice(0, historyLimit)
                          : section.tasks
                        ).map((task) => renderTaskRow(task))}
                        {completed && count > historyLimit && (
                          <button
                            type="button"
                            className="completed-archive"
                            onClick={() => setHistoryLimit((n) => n + 15)}
                          >
                            查看更多已完成任务（还有 {count - historyLimit} 项）
                            <ChevronDown size={16} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {!taskSections.length && (
                    <WorkspaceEmpty
                      title="没有找到任务"
                      detail="试试其他关键词，或者添加一件新的小事。"
                    />
                  )}
                </section>
              </>
            )}
            {account &&
              view === "tasks" &&
              filter === "done" &&
              !query.trim() && (
                <section className="panel cloud-panel">
                  <h2>已完成任务历史</h2>
                  <HistoryList<Task>
                    account={account}
                    key={goalFilter ?? "all"}
                    kind="tasks"
                    goal={goalFilter ?? undefined}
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
                account={account}
                update={updateCalendar}
                onAdd={(date) => openNewTask(date)}
                onEditTask={(task) => {
                  if (
                    account &&
                    task.status === "done" &&
                    !state.tasks.some((t) => t.id === task.id) &&
                    !hydrate({ tasks: [task] }, state.revision)
                  ) {
                    notify("同步状态已变化，请重新打开这条记录");
                    return;
                  }
                  setSeriesEditDate(undefined);
                  setEditor(task);
                }}
                onSettings={() => navigate("settings")}
                onAdaptive={() => openAdaptive()}
                notify={notify}
              />
            )}
            {view === "goals" && (
              <GoalsView
                state={state}
                today={today}
                todayTasks={todayTasks}
                onCheck={toggleTask}
                pendingTaskIds={pendingTaskIds}
                account={account}
                onCreate={() => setGoalOpen(true)}
                onOpen={(goal) => {
                  setView("tasks");
                  setGoalFilter(goal.id);
                  setFilter("all");
                  setQuery("");
                }}
                onEdit={setEditingGoal}
                onAdd={(goal, daily) =>
                  openNewTask(today, goal.id, undefined, daily)
                }
                onCoach={
                  tryMode
                    ? undefined
                    : (goal) => setAiRequest({ mode: "goal", goalId: goal.id })
                }
              />
            )}
            {reviewOpened && (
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
            )}
            {view === "insights" && (
              <>
                <PageHeading title="数据洞察" />
                <div className="metric-grid">
                  <Metric
                    title="当前已完成任务"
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
                      totalFocusMinutes === undefined
                        ? "—"
                        : formatDuration(totalFocusMinutes)
                    }
                    valueTitle={
                      totalFocusMinutes === undefined
                        ? undefined
                        : `${totalFocusMinutes} 分钟`
                    }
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
                  onCoach={
                    tryMode
                      ? undefined
                      : () => setAiRequest({ mode: "profile" })
                  }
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
                  updateSchedule={(change) => updateFast(change)}
                  personalization={access?.personalization}
                />
                <section className="panel integration-panel">
                  <ThemeControl />
                  <label className="fold-fixed-control">
                    <input
                      type="checkbox"
                      checked={foldFixed}
                      onChange={(event) => {
                        const next = event.currentTarget.checked;
                        setFoldFixed(next);
                        try {
                          localStorage.setItem(
                            fixedPreference,
                            next ? "on" : "off",
                          );
                        } catch {
                          notify("浏览器无法保存偏好，本次设置仍然生效。");
                        }
                      }}
                    />{" "}
                    今日固定时间段达到 3 条时自动收起
                  </label>
                </section>
                <PhotoSettings tasks={state.tasks} />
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
          </main>
        </div>
        <nav className="mobile-nav" aria-label="移动导航">
          <div className="mobile-tabs">
            {activeTab !== -1 && (
              <span
                aria-hidden="true"
                className="mobile-tab-marker"
                style={{ transform: `translateX(${activeTab * 100}%)` }}
              />
            )}
            {mobileItems.map((item) => (
              <button
                key={item.id}
                aria-label={item.label}
                className={view === item.id ? "active" : ""}
                aria-current={view === item.id ? "page" : undefined}
                onClick={() => navigate(item.id)}
              >
                <item.icon size={21} aria-hidden="true" />
                <span>{item.short}</span>
              </button>
            ))}
          </div>
          {!tryMode && flowerVisible && (
            <button
              className="coach-float"
              aria-label="AI 教练"
              aria-haspopup="dialog"
              title="AI 教练"
              onClick={openCoach}
            >
              <CoachFlower companion />
            </button>
          )}
        </nav>
        {session && sessionTask && !focusOpen && (
          <button
            className="floating-session"
            onClick={() => setFocusOpen(true)}
          >
            <SessionTime
              session={session}
              day={plantDay}
              title={sessionTask.title}
            />
            <Focus size={18} />
          </button>
        )}
        {celebrating ? (
          <PlantFeedback
            notice={toast}
            day={plantDay}
            anchored={!tryMode && flowerVisible && !session}
          />
        ) : (
          toast && (
            <div className="toast" role="status">
              <Check size={17} />
              {toast}
            </div>
          )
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
        {fixedEditor && (
          <Modal
            title={fixedEditor === "new" ? "添加日程事件" : "编辑固定日程"}
            onClose={() => setFixedEditor(null)}
          >
            <FixedTimeSettings
              date={fixedEditor === "new" ? newTask.date : today}
              entries={state.fixedTimes ?? []}
              update={(change) => updateFast(change)}
              single={fixedEditor}
              onClose={() => setFixedEditor(null)}
            />
          </Modal>
        )}
        {editor && (
          <Modal
            key={editor === "new" ? "new-task" : editor.id}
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
            {editor === "new" && (
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setEditor(null);
                  setFixedEditor("new");
                }}
              >
                添加日程事件
              </button>
            )}
            {editor !== "new" &&
              editor.execution?.occurrence &&
              seriesTemplate(state, editor) && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    setSeriesEditDate(
                      editor.execution!.occurrence!.date < today
                        ? today
                        : editor.execution!.occurrence!.date,
                    );
                    setEditor(seriesTemplate(state, editor)!);
                  }}
                >
                  修改重复规则
                </button>
              )}
            <TaskForm
              workspace={state}
              task={editor === "new" ? null : editor}
              goals={
                editor === "new"
                  ? activeGoals
                  : state.goals.filter(
                      (goal) =>
                        goalStatus(goal) === "active" ||
                        goal.id === editor.goalId,
                    )
              }
              date={newTask.date}
              initialGoalId={
                activeGoals.some((goal) => goal.id === newTask.goalId)
                  ? newTask.goalId
                  : undefined
              }
              template={editor === "new" ? newTask.template : undefined}
              defaultDaily={editor === "new" && newDaily}
              seriesDate={
                editor !== "new" && editor.execution?.recurrence
                  ? seriesEditDate
                  : undefined
              }
              onSave={async (task, scope) => {
                if (editor === "new" && account && !navigator.onLine) {
                  if (queueTask(task)) setEditor(null);
                  return;
                }
                // Keep an offline edit form open until the user has a receipt.
                const saveTask =
                  account && !navigator.onLine && !batch ? commit : commitFast;
                if (
                  await saveTask(
                    (s) => {
                      if (editor !== "new" && editor.execution?.occurrence)
                        s = materializeOccurrence(s, task.id, today);
                      const existing = s.tasks.find((t) => t.id === task.id);
                      if (
                        editor !== "new" &&
                        JSON.stringify(existing) !== JSON.stringify(editor)
                      )
                        throw new Error(
                          "这项任务已在其他地方修改，请复制草稿后重新打开任务。",
                        );
                      if (editor !== "new" && editor.execution?.recurrence) {
                        const rule =
                          scope === "future" ? { ...task, id: uid() } : task;
                        return updateSeries(
                          s,
                          editor,
                          rule,
                          seriesEditDate ?? today,
                          scope,
                          today,
                        );
                      }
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
                ) {
                  resetMeasurements();
                  setEditor(null);
                }
              }}
              onDelete={
                editor !== "new" &&
                !editor.execution?.recurrence &&
                !editor.execution?.occurrence
                  ? () => {
                      setDeleteTask(editor);
                      setEditor(null);
                    }
                  : undefined
              }
            />
            {editor !== "new" &&
              editor.status === "done" &&
              !editor.execution?.occurrence &&
              activeGoals.some((goal) => goal.id === editor.goalId) && (
                <button
                  type="button"
                  className="button secondary"
                  onClick={() =>
                    openNewTask(today, editor.goalId ?? undefined, editor, true)
                  }
                >
                  从今天起设为每日行动
                </button>
              )}
            {editor !== "new" && editor.status === "done" && (
              <button
                type="button"
                className="button secondary"
                onClick={() =>
                  openNewTask(
                    today,
                    activeGoals.some((goal) => goal.id === editor.goalId)
                      ? (editor.goalId ?? undefined)
                      : undefined,
                    editor,
                  )
                }
              >
                再安排一次
              </button>
            )}
            {editor !== "new" &&
              editor.execution?.occurrence &&
              isPending(editor) && (
                <button
                  type="button"
                  className="button secondary"
                  onClick={async () => {
                    if (
                      await commitFast(
                        (workspace) =>
                          executionCommand(workspace, editor.id, "abandon"),
                        "已跳过本次",
                      )
                    )
                      setEditor(null);
                  }}
                >
                  跳过本次
                </button>
              )}
            {editor !== "new" &&
              !editor.execution?.recurrence &&
              (!editor.execution?.occurrence ||
                state.tasks.some((task) => task.id === editor.id)) && (
                <TaskExecutionDetails
                  account={account}
                  state={state}
                  task={state.tasks.find((t) => t.id === editor.id) ?? editor}
                  update={(change) => updateFast(change)}
                  onPlan={() => {
                    setEditor(null);
                    openAdaptive(editor.id);
                  }}
                />
              )}
            {editor !== "new" && !editor.execution?.recurrence && !tryMode && (
              <TaskCoachDisclosure key={editor.id}>
                <AiCoachPanel
                  state={state}
                  update={update}
                  account={account}
                  initialMode="help"
                  access={access}
                  taskId={editor.id}
                />
              </TaskCoachDisclosure>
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
                onSave={async (title, description, targetDate, status) => {
                  if (
                    await commitFast((s) => {
                      const current = s.goals.find(
                        (g) => g.id === editingGoal.id,
                      );
                      if (
                        JSON.stringify(current) !== JSON.stringify(editingGoal)
                      )
                        throw new Error(
                          "这个目标已在其他地方修改，请保留草稿并重新打开。",
                        );
                      return clearInactiveReservations(
                        {
                          ...s,
                          goals: s.goals.map((g) =>
                            g.id === editingGoal.id
                              ? { ...g, title, description, targetDate, status }
                              : g,
                          ),
                        },
                        today,
                      );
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
                  {linkedTaskIds.length} 项任务（含已完成任务）。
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
                {deleteGoalTasks && <PhotoRetention taskIds={linkedTaskIds} />}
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
                  await commitFast(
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
            <PhotoRetention taskIds={[deleteTask.id]} />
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
                    await commitFast(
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
        {aiRequest && !tryMode && (
          <Modal
            title="AI 执行教练"
            coach
            portal
            onClose={() => {
              if (!saving) setAiRequest(null);
            }}
          >
            <AiCoachPanel
              state={state}
              update={update}
              account={account}
              initialMode={aiRequest.mode}
              suggestedTask={topTask}
              memory={aiRequest.mode === "ask" ? coachMemory : undefined}
              access={access}
              onVisit={(destination) => {
                setAiRequest(null);
                navigate(destination);
              }}
              goalId={aiRequest.goalId ?? null}
            />
          </Modal>
        )}
        {coachTask && (
          <Modal
            title="一起找到更容易的开始"
            coach={!tryMode}
            onClose={() => {
              if (!saving) setCoachTask(null);
            }}
          >
            {!tryMode && (
              <AiCoachPanel
                state={state}
                update={update}
                account={account}
                initialMode="help"
                access={access}
                taskId={coachTask.id}
              />
            )}
            <details className="ai-rule-fallback" open={tryMode || undefined}>
              <summary>
                {tryMode ? "规则教练" : "使用原规则教练（不调用模型）"}
              </summary>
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
                      await commitFast(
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
              state={calendarState ?? state}
              coachState={state}
              account={account}
              taskId={adaptiveTask}
              update={update}
              updateSchedule={(change) =>
                updateFast(
                  change,
                  () => notify("调整后的计划已保存"),
                  "calendar",
                )
              }
              onSaved={() => setAdaptiveOpen(false)}
            />
          </Modal>
        )}
        {focusOpen && sessionTask && session && (
          <FocusZen
            key={sessionTask.id}
            day={plantDay}
            task={sessionTask}
            session={session}
            saving={saving}
            onClose={() => {
              if (!saving) setFocusOpen(false);
            }}
            onToggle={() =>
              void commitFast((workspace) =>
                executionCommand(
                  workspace,
                  sessionTask.id,
                  session.running ? "pause" : "resume",
                ),
              )
            }
            onComplete={async () => {
              if (await toggleTask(sessionTask)) setFocusOpen(false);
            }}
            onStop={stopFocus}
          />
        )}
      </div>
    </TaskPhotosProvider>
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
  valueTitle,
  unit,
  icon,
}: {
  title: string;
  value: number | string;
  valueTitle?: string;
  unit?: string;
  icon: ReactNode;
}) {
  return (
    <section className="panel metric">
      <span className="goal-icon green">{icon}</span>
      <p>{title}</p>
      <strong title={valueTitle}>
        {value}
        {unit && <small>{unit}</small>}
      </strong>
    </section>
  );
}
function formatSeconds(seconds: number) {
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}
function TaskCoachDisclosure({ children }: { children: ReactNode }) {
  const [opened, setOpened] = useState(false);
  return (
    <details
      className="ai-rule-fallback"
      onToggle={(event) => {
        if (event.currentTarget.open) setOpened(true);
      }}
    >
      <summary>AI 帮我推进这项任务（基于已保存的内容）</summary>
      {opened && children}
    </details>
  );
}
