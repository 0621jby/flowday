"use client";
import { TimeInput } from "./time-controls";
import "./calendar.css";
import { calendarTasksByDay } from "@/modules/planning/agenda";
import { MobileCalendar } from "./mobile-calendar";
import { useCalendarHistory } from "./use-calendar-history";
import type { Account } from "@/modules/cloud/client";
import { CalendarCompleted } from "./calendar-completed";
import { CalendarTraces, overlapsAny } from "./calendar-traces";
import { calendarTraces } from "@/modules/core/calendar-records";
import { TaskPhoto } from "./workspace/task-photos";
import { ApplyCalendarDay } from "./apply-calendar-day";
import { CalendarTaskPool } from "./calendar-task-pool";
import { isPending } from "@/modules/core/execution";
import {
  materializeOccurrence,
  withOccurrences,
} from "@/modules/core/recurrence";
import {
  calendarTaskPool,
  type CalendarTaskOption,
} from "@/modules/planning/calendar-task-pool";
import {
  dayAvailability,
  planningRatio,
} from "@/modules/planning/availability";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type PointerEvent,
} from "react";
import {
  ChevronLeft,
  ChevronRight,
  Clock3,
  GripVertical,
  LockKeyhole,
  Plus,
  Sparkles,
  Undo2,
  Unlock,
  X,
} from "lucide-react";
import {
  type AppState,
  type Task,
  blockKey,
  localDate,
} from "@/modules/core/model";
import {
  addDays,
  applyCalendarChange,
  calendarBlockElapsed,
  fillDay,
  monthDays,
  parseDay,
  shiftMonth,
  undoCalendar,
  weekDays,
  type CalendarChange,
} from "@/modules/planning/calendar";
import { clockTime, type ScheduleResult } from "@/modules/planning/scheduler";
import { fixedTimesForDay } from "@/modules/planning/fixed-times";
export type CalendarProps = {
  account?: Account;
  state: AppState;
  update: (fn: (s: AppState) => AppState) => Promise<boolean>;
  onAdd: (date: string) => void;
  onEditTask: (task: Task) => void;
  onSettings: () => void;
  onAdaptive: () => void;
  notify: (text: string) => void;
};
type Draft = {
  blockId?: string;
  append?: boolean;
  taskId: string;
  date: string;
  start: number;
  duration: number;
  revision: number;
};
type Resize = {
  blockId: string;
  taskId: string;
  date: string;
  start: number;
  end: number;
  originalEnd: number;
  y: number;
  revision: number;
};
const MIME = "application/x-flowday-task";
const HOUR = 64;
export function PlanningCalendar(props: CalendarProps) {
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 700px), (pointer: coarse)");
    const sync = () => setCompact(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  return compact ? (
    <MobileCalendar {...props} />
  ) : (
    <DesktopCalendar {...props} />
  );
}
function DesktopCalendar({
  account,
  state,
  update,
  onAdd,
  onEditTask,
  onSettings,
  onAdaptive,
  notify,
}: CalendarProps) {
  const clock = new Date();
  const today = localDate(clock);
  const minuteNow =
    clock.getHours() * 60 + clock.getMinutes() + clock.getSeconds() / 60;
  const nextStart = Math.ceil(minuteNow / 5) * 5;
  function elapsed(date: string, start?: number) {
    return (
      date < today ||
      (date === today && start !== undefined && start < minuteNow)
    );
  }
  const picker = useRef<HTMLDialogElement>(null);
  const [slot, setSlot] = useState<{
    date: string;
    start: number;
    revision: number;
  } | null>(null);
  useEffect(() => {
    if (slot && !picker.current?.open) picker.current?.showModal();
  }, [slot]);
  const [selected, setSelected] = useState(today);
  const [weekAnchor, setWeekAnchor] = useState({ date: today });
  const timelineRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"day" | "week" | "month">("week");
  useEffect(() => {
    const saved = localStorage.getItem("flowday.calendar-view");
    if (saved === "day" || saved === "week" || saved === "month")
      setMode(saved);
  }, []);
  function changeMode(next: typeof mode) {
    if (next === "week" && next !== mode) setWeekAnchor({ date: selected });
    setMode(next);
    localStorage.setItem("flowday.calendar-view", next);
  }
  function jumpToDate(date: string) {
    setSelected(date);
    setWeekAnchor({ date });
  }
  const [draft, setDraft] = useState<Draft | null>(null);
  useEffect(() => {
    if (
      draft &&
      !materializeOccurrence(state, draft.taskId, today).tasks.some(
        (t) => t.id === draft.taskId,
      )
    ) {
      setDraft(null);
      setUndo(null);
    }
  }, [state, draft, today]);
  const [message, setMessage] = useState("");
  const [hover, setHover] = useState<{
    date: string;
    start: number;
    end: number;
  } | null>(null);
  const [resizing, setResizing] = useState<Resize | null>(null);
  const [auto, setAuto] = useState<{
    date: string;
    revision: number;
    result: ScheduleResult;
  } | null>(null);
  const [undo, setUndo] = useState<{
    before: AppState;
    revision: number;
  } | null>(null);
  const resizeRef = useRef<Resize | null>(null);
  const dragRef = useRef<{
    id: string;
    blockId?: string;
    append: boolean;
    duration: number;
    revision: number;
    offset: number;
    element: Element;
  } | null>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const autoRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (auto)
      autoRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [auto]);
  useEffect(() => {
    if (draft)
      editorRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
  }, [draft?.taskId]);
  useEffect(() => {
    const cancel = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        resizeRef.current = null;
        setResizing(null);
        clearDrag();
      }
    };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, []);
  const weekStart = weekDays(selected)[0];
  const visibleDays = useMemo(() => {
    if (mode === "month") return monthDays(selected);
    if (mode === "day") return [selected];
    const week = weekDays(weekStart);
    // On Monday, keep yesterday visible without changing the week controls.
    return weekStart === today ? [addDays(today, -1), ...week] : week;
  }, [mode, selected, today, weekStart]);
  const firstDay = visibleDays[0];
  useLayoutEffect(() => {
    const viewport = timelineRef.current;
    if (!viewport) return;
    if (mode !== "week") {
      viewport.scrollLeft = 0;
      return;
    }
    const previousDay = addDays(weekAnchor.date, -1);
    const leadDate = previousDay < firstDay ? firstDay : previousDay;
    const lead = viewport.querySelector<HTMLElement>(
      `[data-calendar-date="${leadDate}"]`,
    );
    const axis = viewport.querySelector<HTMLElement>(".hour-axis");
    viewport.scrollLeft = lead && axis ? lead.offsetLeft - axis.offsetWidth : 0;
  }, [firstDay, mode, weekAnchor]);

  const history = useCalendarHistory(account, state, visibleDays, today);
  const records = useMemo(() => calendarTraces(history.tasks), [history.tasks]);
  const blocksByDate = useMemo(() => {
    const byDate = new Map<string, AppState["blocks"]>();
    for (const block of state.blocks) {
      const blocks = byDate.get(block.date);
      if (blocks) blocks.push(block);
      else byDate.set(block.date, [block]);
    }
    return byDate;
  }, [state.blocks]);
  const days = useMemo(
    () =>
      visibleDays.map((date) => {
        const blocks = blocksByDate.get(date) ?? [];
        return {
          date,
          blocks,
          traces: records.get(date) ?? [],
          availability: dayAvailability(state, date),
          load: blocks.reduce(
            (minutes, block) => minutes + block.end - block.start,
            0,
          ),
        };
      }),
    [blocksByDate, state, visibleDays, records],
  );
  const selectedDay = days.find(({ date }) => date === selected)!;
  const bufferRatio = planningRatio(state);
  let startHour = state.settings.dayStart;
  let endHour = Math.max(20, state.settings.dayEnd);
  if (mode !== "month") {
    for (const { availability, blocks, traces } of days) {
      startHour = Math.min(startHour, Math.floor(availability.start / 60));
      endHour = Math.max(endHour, Math.ceil(availability.end / 60));
      for (const block of [...blocks, ...traces]) {
        startHour = Math.min(startHour, Math.floor(block.start / 60));
        endHour = Math.max(endHour, Math.ceil(block.end / 60));
      }
    }
  }
  const hours = Array.from(
    { length: endHour - startHour },
    (_, i) => startHour + i,
  );
  const gridHeight = (endHour - startHour) * HOUR;
  const projectedTasks = useMemo(
    () =>
      withOccurrences({ ...state, tasks: history.tasks }, visibleDays, today)
        .tasks,
    [state, history.tasks, visibleDays, today],
  );
  const tasksById = useMemo(
    () => new Map(projectedTasks.map((task) => [task.id, task])),
    [projectedTasks],
  );
  const taskById = (id: string) => tasksById.get(id);
  const monthTasks = useMemo(
    () =>
      mode === "month"
        ? calendarTasksByDay(projectedTasks, state.blocks)
        : null,
    [mode, projectedTasks, state.blocks],
  );
  const blockById = (id: string) => state.blocks.find((b) => b.taskId === id);
  const segment = (id?: string) => state.blocks.find((b) => blockKey(b) === id);
  const available = calendarTaskPool(state, clock, visibleDays);
  async function perform(change: CalendarChange, revision = state.revision) {
    if (revision !== state.revision) {
      setMessage("数据已变化，请重新选择任务后再调整");
      return false;
    }
    try {
      const next = applyCalendarChange(state, change);
      if (await update(() => next)) {
        const previous = segment(change.blockId);
        const canUndo = !previous || !elapsed(previous.date, previous.start);
        setUndo(
          canUndo ? { before: state, revision: state.revision + 1 } : null,
        );
        setMessage("");
        setDraft(null);
        setAuto(null);
        if (change.type === "unschedule") notify("已取消时段，任务已保留");
        return true;
      }
      setMessage("尚未保存这段安排，请查看同步状态后重试。");
    } catch (e) {
      setMessage((e as Error).message);
    }
    return false;
  }
  function selectTask(
    task: Task,
    date = task.date || selected,
    start?: number,
    block = blockById(task.id),
  ) {
    setDraft({
      taskId: task.id,
      date,
      blockId: block && blockKey(block),
      start: start ?? block?.start ?? state.settings.dayStart * 60,
      duration: block ? block.end - block.start : task.minutes,
      revision: state.revision,
    });
    setMessage("");
  }
  function selectPoolTask(
    { task, toMove, minutes }: CalendarTaskOption,
    date = selected < today ? today : selected,
    start?: number,
  ) {
    const window = dayAvailability(state, date);
    setDraft({
      taskId: task.id,
      date,
      blockId: toMove && blockKey(toMove),
      append: !toMove && !!blockById(task.id),
      start: start ?? Math.max(window.start, date === today ? nextStart : 0),
      duration: minutes,
      revision: state.revision,
    });
    setMessage("");
  }
  function startDrag(
    e: DragEvent,
    id: string,
    offset = 0,
    block: AppState["blocks"][number] | null | undefined = blockById(id),
    requested?: number,
  ) {
    const duration =
      requested ?? (block ? block.end - block.start : taskById(id)?.minutes);
    if (
      block?.locked ||
      state.session?.taskId === id ||
      duration === undefined
    ) {
      e.preventDefault();
      return;
    }
    e.dataTransfer.setData(MIME, id);
    e.dataTransfer.effectAllowed = "move";
    dragRef.current = {
      id,
      blockId: block ? blockKey(block) : undefined,
      append: requested !== undefined && !block && !!blockById(id),
      duration,
      revision: state.revision,
      offset,
      element: e.currentTarget,
    };
    e.currentTarget.setAttribute("data-dragging", "true");
    setMessage("");
  }
  function clearDrag() {
    const element = dragRef.current?.element;
    element?.removeAttribute("data-dragging");
    dragRef.current = null;
    setHover(null);
  }
  function drop(e: DragEvent, date: string, minute?: number) {
    e.preventDefault();
    const id = e.dataTransfer.getData(MIME);
    const drag = dragRef.current;
    clearDrag();
    if (!id || !drag || id !== drag.id) {
      setMessage("请从 FlowDay 任务列表或日历拖入任务");
      return;
    }
    const task = taskById(id);
    if (!task) return;
    const block = segment(drag.blockId);
    if (elapsed(date, minute ?? block?.start)) return;
    if (minute === undefined && drag.append) {
      const option = available.find(({ task }) => task.id === id);
      if (option && drag.revision === state.revision)
        selectPoolTask(option, date);
      return;
    }
    perform(
      minute === undefined
        ? { type: "date", taskId: id, blockId: drag.blockId, date }
        : {
            type: drag.append ? "append" : "schedule",
            taskId: id,
            blockId: drag.append ? crypto.randomUUID() : drag.blockId,
            date,
            start: minute,
            end: minute + drag.duration,
          },
      drag.revision,
    );
  }
  function gridMinute(e: DragEvent) {
    return Math.max(
      startHour * 60,
      Math.round(
        (((e.clientY - e.currentTarget.getBoundingClientRect().top) / HOUR) *
          60 +
          startHour * 60 -
          (dragRef.current?.offset ?? 0)) /
          15,
      ) * 15,
    );
  }
  function resizeStart(
    e: PointerEvent<HTMLButtonElement>,
    block: AppState["blocks"][number],
  ) {
    e.stopPropagation();
    e.preventDefault();
    if (block.locked) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const value = {
      ...block,
      blockId: blockKey(block),
      originalEnd: block.end,
      y: e.clientY,
      revision: state.revision,
    };
    resizeRef.current = value;
    setResizing(value);
    setMessage("");
  }
  function resizeMove(e: PointerEvent<HTMLButtonElement>) {
    const current = resizeRef.current;
    if (!current) return;
    const end = Math.max(
      current.start + 15,
      Math.min(
        1440,
        current.start + 480,
        current.originalEnd +
          Math.round((((e.clientY - current.y) / HOUR) * 60) / 15) * 15,
      ),
    );
    const value = { ...current, end };
    resizeRef.current = value;
    setResizing(value);
  }
  function resizeEnd(e: PointerEvent<HTMLButtonElement>) {
    const current = resizeRef.current;
    if (!current) return;
    e.currentTarget.releasePointerCapture(e.pointerId);
    resizeRef.current = null;
    setResizing(null);
    if (current.end !== current.originalEnd)
      perform(
        {
          type: "schedule",
          taskId: current.taskId,
          blockId: current.blockId,
          date: current.date,
          start: current.start,
          end: current.end,
        },
        current.revision,
      );
  }
  async function commitAuto() {
    if (!auto) return;
    if (auto.revision !== state.revision) {
      setMessage("数据已变化，请重新预览自动安排");
      setAuto(null);
      return;
    }
    try {
      let next = state;
      for (const b of auto.result.blocks)
        next = applyCalendarChange(next, {
          type: "schedule",
          ...b,
          date: auto.date,
        });
      if (await update(() => next)) {
        setUndo({ before: state, revision: state.revision + 1 });
        setAuto(null);
        setMessage("");
        notify("已填入空闲时间，原有安排保持不变");
      }
    } catch (e) {
      setMessage((e as Error).message);
    }
  }
  const dateLabel =
    mode === "month"
      ? `${parseDay(selected).getFullYear()} 年 ${parseDay(selected).getMonth() + 1} 月`
      : mode === "week"
        ? `${weekStart.slice(5).replace("-", " / ")} — ${addDays(weekStart, 6).slice(5).replace("-", " / ")}`
        : selected;
  return (
    <>
      <section className="page-heading">
        <div>
          <h1>计划日历</h1>
        </div>
        <button className="button secondary" onClick={() => onAdd(selected)}>
          <Plus size={16} />
          新建任务
        </button>
      </section>
      {history.status}
      <CalendarCompleted
        tasks={history.tasks}
        date={selected}
        onOpen={onEditTask}
      />
      <div className="calendar-toolbar">
        <button className="button secondary" onClick={onAdaptive}>
          自适应排程
        </button>
        <div className="calendar-navigation">
          <button
            className="icon-btn"
            aria-label="上一段日期"
            onClick={() =>
              jumpToDate(
                mode === "month"
                  ? shiftMonth(selected, -1)
                  : addDays(selected, mode === "week" ? -7 : -1),
              )
            }
          >
            <ChevronLeft size={19} />
          </button>
          <strong>{dateLabel}</strong>
          <button
            className="icon-btn"
            aria-label="下一段日期"
            onClick={() =>
              jumpToDate(
                mode === "month"
                  ? shiftMonth(selected, 1)
                  : addDays(selected, mode === "week" ? 7 : 1),
              )
            }
          >
            <ChevronRight size={19} />
          </button>
          <button
            className="button secondary"
            onClick={() => jumpToDate(today)}
          >
            今天
          </button>
          <input
            type="date"
            aria-label="跳转日期"
            value={selected}
            onChange={(e) => {
              if (e.target.value) {
                try {
                  parseDay(e.target.value);
                  jumpToDate(e.target.value);
                } catch {
                  setMessage("请选择有效日期");
                }
              }
            }}
          />
        </div>
        <div className="calendar-controls">
          <div className="view-switch" aria-label="日历视图">
            {(
              [
                { id: "day", label: "日" },
                { id: "week", label: "周" },
                { id: "month", label: "月" },
              ] as const
            ).map((v) => (
              <button
                key={v.id}
                aria-pressed={mode === v.id}
                className={mode === v.id ? "selected" : ""}
                onClick={() => changeMode(v.id)}
              >
                {v.label}
              </button>
            ))}
          </div>
          <button
            className="button secondary"
            disabled={!undo}
            onClick={async () => {
              if (!undo) return;
              try {
                const restored = undoCalendar(
                  state,
                  undo.before,
                  undo.revision,
                );
                if (await update(() => restored)) {
                  setUndo(null);
                  setDraft(null);
                  setMessage("");
                  notify("已撤销上一步日历操作");
                }
              } catch (e) {
                setMessage((e as Error).message);
              }
            }}
          >
            <Undo2 size={15} />
            撤销
          </button>
        </div>
      </div>
      <div className="calendar-tip">
        <GripVertical size={14} />
        <span>点空白时段选择任务，点已有安排可调整时间。</span>
        <ApplyCalendarDay
          state={state}
          source={selected}
          update={update}
          onApplied={(count, before) => {
            setUndo({ before, revision: before.revision + 1 });
            notify(`已安排 ${count} 项任务`);
          }}
        />
      </div>
      {message && (
        <div className="calendar-error" role="alert">
          {message}
          <button
            className="icon-btn"
            onClick={() => setMessage("")}
            aria-label="关闭日历提示"
          >
            <X size={16} />
          </button>
        </div>
      )}
      <div
        className="calendar-layout"
        data-pwa-update-blocked={resizing ? "" : undefined}
      >
        <aside className="calendar-side">
          <section className="panel calendar-queue" aria-label="待安排任务">
            <CalendarTaskPool
              available={available}
              goals={state.goals}
              date={selected}
              today={today}
              pageSize={6}
              onPick={(option) => selectPoolTask(option)}
              onAdd={() => onAdd(selected)}
              onDragTask={(event, option) =>
                startDrag(
                  event,
                  option.task.id,
                  0,
                  option.toMove ?? null,
                  option.minutes,
                )
              }
              onDragEnd={clearDrag}
            />
          </section>
          <section className="panel day-budget">
            <h2>{selected.slice(5)} · 已预约 / 可用</h2>
            <strong>
              {selectedDay.load}
              <small> / {selectedDay.availability.capacity} 分钟</small>
            </strong>
            <div className="capacity-track">
              <span
                style={{
                  width: `${Math.min(100, (selectedDay.load / Math.max(1, selectedDay.availability.capacity)) * 100)}%`,
                }}
              />
            </div>
            <button
              className="button secondary"
              onClick={() => {
                setAuto({
                  date: selected,
                  revision: state.revision,
                  result: fillDay(state, selected),
                });
                setMessage("");
              }}
            >
              <Sparkles size={15} />
              预览当天自动安排
            </button>
            <button className="text-button" onClick={onSettings}>
              调整可用时段与容量
            </button>
          </section>
        </aside>
        <section className="panel calendar-board">
          {mode === "month" ? (
            <>
              <div className="month-weekdays">
                {["一", "二", "三", "四", "五", "六", "日"].map((d) => (
                  <span key={d}>周{d}</span>
                ))}
              </div>
              <div className="month-grid">
                {days.map(({ date: day, blocks, load, availability }) => {
                  const fixed = fixedTimesForDay(state, day);
                  const tasks = Array.from(
                    monthTasks?.get(day)?.values() ?? [],
                  );
                  return (
                    <div
                      key={day}
                      className={`month-cell ${day < today ? "past" : ""} ${day.slice(0, 7) !== selected.slice(0, 7) ? "outside" : ""} ${day === selected ? "chosen" : ""}`}
                      onDragOver={(e) => {
                        if (
                          dragRef.current &&
                          !elapsed(day, segment(dragRef.current.blockId)?.start)
                        ) {
                          e.preventDefault();
                          e.dataTransfer.dropEffect = "move";
                        }
                      }}
                      onDrop={(e) => drop(e, day)}
                    >
                      <button
                        className={`month-date ${day === today ? "is-today" : ""}`}
                        aria-label={`选择 ${day}`}
                        onClick={() => setSelected(day)}
                      >
                        {Number(day.slice(-2))}
                        <small>{load ? `${load}分` : ""}</small>
                      </button>
                      {fixed.slice(0, 2).map((entry) => (
                        <div key={entry.id} className="month-task">
                          <Clock3 size={12} />
                          <span title={entry.title}>{entry.title}</span>
                        </div>
                      ))}
                      {tasks.slice(0, 3).map((task) => (
                        <button
                          key={task.id}
                          className={`month-task ${task.priority} ${task.status === "done" ? "completed" : ""}`}
                          draggable={
                            isPending(task) && !blockById(task.id)?.locked
                          }
                          onDragStart={(e) =>
                            startDrag(
                              e,
                              task.id,
                              0,
                              blocks.find((b) => b.taskId === task.id),
                            )
                          }
                          onDragEnd={clearDrag}
                          onClick={() =>
                            !isPending(task)
                              ? onEditTask(task)
                              : selectTask(
                                  task,
                                  day,
                                  undefined,
                                  blocks.find((b) => b.taskId === task.id),
                                )
                          }
                          title={task.title}
                        >
                          <i
                            className={`dot ${task.priority === "high" ? "orange" : "green"}`}
                          />
                          {blockById(task.id)?.locked && (
                            <LockKeyhole size={10} />
                          )}
                          <span>{task.title}</span>
                        </button>
                      ))}
                      {tasks.length > 3 && (
                        <button
                          className="month-more"
                          onClick={() => {
                            setSelected(day);
                            setMode("day");
                          }}
                        >
                          另 {tasks.length - 3} 项
                        </button>
                      )}
                      <div
                        className={`month-load ${load > availability.capacity * bufferRatio ? "heavy" : ""}`}
                      >
                        <span
                          style={{
                            width: `${Math.min(100, (load / Math.max(1, availability.capacity)) * 100)}%`,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="calendar-bottom-note">
                月视图拖动保留已有时刻；未安排时间的任务只修改日期。已完成记录不可拖动。
              </div>
            </>
          ) : (
            <div className="calendar-scroll" ref={timelineRef}>
              <div
                className={`time-calendar ${mode === "day" ? "single-day" : ""}`}
                style={{
                  gridTemplateColumns: `48px repeat(${visibleDays.length},minmax(${mode === "day" ? "180" : "96"}px,1fr))`,
                  minWidth:
                    mode === "week"
                      ? Math.max(730, 48 + visibleDays.length * 96)
                      : undefined,
                }}
              >
                <div className="time-corner">时间</div>
                {days.map(({ date: day, availability, load }) => (
                  <button
                    key={`head-${day}`}
                    data-calendar-date={day}
                    className={`day-header ${day === selected ? "selected" : ""}`}
                    aria-pressed={day === selected}
                    aria-current={day === today ? "date" : undefined}
                    onClick={() =>
                      day < weekStart ? jumpToDate(day) : setSelected(day)
                    }
                  >
                    <span>
                      {parseDay(day).toLocaleDateString("zh-CN", {
                        weekday: "short",
                      })}
                    </span>
                    <strong className={day === today ? "is-today" : ""}>
                      {Number(day.slice(-2))}
                    </strong>
                    <small
                      className={
                        load > availability.capacity * bufferRatio
                          ? "heavy-text"
                          : ""
                      }
                    >
                      {load} / {availability.capacity} 分
                    </small>
                  </button>
                ))}
                <div className="hour-axis" style={{ height: gridHeight }}>
                  {[...hours, endHour].map((h) => (
                    <span
                      key={h}
                      style={
                        h === endHour
                          ? { bottom: 5 }
                          : { top: (h - startHour) * HOUR }
                      }
                    >
                      {clockTime(h * 60)}
                    </span>
                  ))}
                </div>
                {days.map(({ date: day, availability, blocks, traces }) => (
                  <div
                    key={day}
                    data-testid={`calendar-day-${day}`}
                    aria-label={`${day} 时间网格`}
                    className={`day-lane ${day < today ? "past" : ""}`}
                    style={{ height: gridHeight }}
                    onDragOver={(e) => {
                      if (!dragRef.current) return;
                      if (elapsed(day, gridMinute(e))) {
                        setHover(null);
                        e.dataTransfer.dropEffect = "none";
                        return;
                      }
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "move";
                      const start = gridMinute(e);
                      setHover({
                        date: day,
                        start,
                        end: start + dragRef.current.duration,
                      });
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node))
                        setHover(null);
                    }}
                    onDrop={(e) => drop(e, day, gridMinute(e))}
                  >
                    {day <= today && (
                      <div
                        className="elapsed-time"
                        aria-hidden="true"
                        style={{
                          height:
                            day < today
                              ? gridHeight
                              : Math.min(
                                  gridHeight,
                                  Math.max(
                                    0,
                                    ((minuteNow - startHour * 60) / 60) * HOUR,
                                  ),
                                ),
                        }}
                      />
                    )}
                    {day === today &&
                      minuteNow >= startHour * 60 &&
                      minuteNow < endHour * 60 && (
                        <div
                          className="now-line"
                          aria-label={`现在 ${clockTime(Math.floor(minuteNow))}`}
                          style={{
                            top: ((minuteNow - startHour * 60) / 60) * HOUR,
                          }}
                        />
                      )}
                    {hours.map((h) => {
                      const start = Math.max(
                        h * 60,
                        availability.start,
                        day === today ? nextStart : 0,
                      );
                      const end = Math.min((h + 1) * 60, availability.end);
                      if (day < today || start >= end) return null;
                      return (
                        <button
                          key={h}
                          className="hour-slot"
                          style={{
                            top: (start / 60 - startHour) * HOUR,
                            height: ((end - start) / 60) * HOUR,
                          }}
                          aria-label={`${day} ${clockTime(start)} 安排任务`}
                          onClick={() => {
                            setSelected(day);
                            setSlot({
                              date: day,
                              start,
                              revision: state.revision,
                            });
                          }}
                        />
                      );
                    })}
                    {fixedTimesForDay(state, day)
                      .filter(
                        (b) => b.start < endHour * 60 && b.end > startHour * 60,
                      )
                      .map((b) => (
                        <div
                          key={b.id}
                          className="calendar-fixed"
                          data-split={overlapsAny(b, traces) || undefined}
                          aria-label={`固定日程 ${b.title}`}
                          style={{
                            top:
                              ((Math.max(b.start, startHour * 60) -
                                startHour * 60) /
                                60) *
                              HOUR,
                            height:
                              ((Math.min(b.end, endHour * 60) -
                                Math.max(b.start, startHour * 60)) /
                                60) *
                              HOUR,
                          }}
                        >
                          {b.title}
                        </div>
                      ))}
                    <CalendarTraces
                      traces={traces}
                      occupied={[...blocks, ...fixedTimesForDay(state, day)]}
                      tasks={tasksById}
                      pos={(minute) => ((minute - startHour * 60) / 60) * HOUR}
                      onOpen={onEditTask}
                    />
                    {blocks.map((block) => {
                      const task = taskById(block.taskId);
                      if (!task) return null;
                      const end =
                        resizing?.blockId === blockKey(block)
                          ? resizing.end
                          : block.end;
                      const elapsedBlock = calendarBlockElapsed(
                        block,
                        today,
                        minuteNow,
                      );
                      return (
                        <div
                          key={blockKey(block)}
                          data-split={overlapsAny(block, traces) || undefined}
                          className={`calendar-event ${end - block.start <= 30 ? "event-compact " : ""}${task.priority} ${block.locked ? "locked" : ""}${elapsedBlock ? " is-elapsed" : ""}`}
                          style={{
                            top: ((block.start - startHour * 60) / 60) * HOUR,
                            height: Math.max(
                              24,
                              ((end - block.start) / 60) * HOUR,
                            ),
                          }}
                          draggable={
                            !block.locked &&
                            !resizing &&
                            state.session?.taskId !== task.id
                          }
                          onDragStart={(e) =>
                            startDrag(
                              e,
                              task.id,
                              Math.floor(
                                ((e.clientY -
                                  e.currentTarget.getBoundingClientRect().top) /
                                  HOUR) *
                                  60,
                              ),
                              block,
                            )
                          }
                          onDragEnd={clearDrag}
                        >
                          <button
                            className="event-content"
                            onClick={() =>
                              selectTask(task, day, undefined, block)
                            }
                            title={`${task.title} · ${clockTime(block.start)}–${clockTime(end)}${elapsedBlock ? " · 已过时段" : ""}`}
                          >
                            <span>
                              {block.locked && <LockKeyhole size={11} />}
                              <strong>{task.title}</strong>
                            </span>
                            <small>
                              {clockTime(block.start)}–{clockTime(end)}
                              {elapsedBlock && " · 已过"}
                            </small>
                          </button>
                          <TaskPhoto task={task} calendar />
                          {!block.locked &&
                            state.session?.taskId !== task.id && (
                              <button
                                className="resize-handle"
                                draggable={false}
                                aria-label={`调整「${task.title}」时长`}
                                onDragStart={(e) => e.preventDefault()}
                                onPointerDown={(e) => resizeStart(e, block)}
                                onPointerMove={resizeMove}
                                onPointerUp={resizeEnd}
                                onPointerCancel={() => {
                                  resizeRef.current = null;
                                  setResizing(null);
                                }}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  // Pointer release synthesizes a click after resizing.
                                  // Only keyboard activation should open the editor here.
                                  if (e.detail === 0)
                                    selectTask(task, day, undefined, block);
                                }}
                              >
                                <span />
                              </button>
                            )}
                        </div>
                      );
                    })}
                    {hover?.date === day && (
                      <div
                        className="drop-preview"
                        style={{
                          top: ((hover.start - startHour * 60) / 60) * HOUR,
                          height: Math.max(
                            24,
                            ((hover.end - hover.start) / 60) * HOUR,
                          ),
                        }}
                      >
                        {clockTime(hover.start)}–{clockTime(hover.end)}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
      <dialog
        className="calendar-picker"
        ref={picker}
        onClose={() => setSlot(null)}
        aria-labelledby="slot-title"
      >
        {slot && (
          <>
            <header>
              <h2 id="slot-title">
                {slot.date} · {clockTime(slot.start)}
              </h2>
              <button
                autoFocus
                className="icon-btn"
                aria-label="关闭任务选择"
                onClick={() => picker.current?.close()}
              >
                <X size={18} />
              </button>
            </header>
            <div className="slot-tasks">
              {available.map((option) => (
                <button
                  type="button"
                  className="calendar-queue-task"
                  key={option.task.id}
                  onClick={() => {
                    picker.current?.close();
                    selectPoolTask(option, slot.date, slot.start);
                  }}
                >
                  <strong>{option.task.title}</strong>
                  <small>
                    {option.toMove ? "重排" : "剩"} {option.minutes} 分
                  </small>
                </button>
              ))}
              {!available.length && (
                <p className="calendar-muted">暂无待安排任务</p>
              )}
            </div>
            <button
              className="inline-add"
              onClick={() => {
                picker.current?.close();
                onAdd(slot.date);
              }}
            >
              <Plus size={15} />
              新建当天任务
            </button>
          </>
        )}
      </dialog>
      {draft && (
        <section
          className="panel calendar-editor"
          ref={editorRef}
          aria-label="编辑任务安排"
        >
          <header>
            <div>
              <span className="eyebrow">不想拖动？在这里精确设置</span>
              <h2>{taskById(draft.taskId)?.title}</h2>
            </div>
            <button
              className="icon-btn"
              aria-label="关闭安排编辑"
              onClick={() => setDraft(null)}
            >
              <X size={18} />
            </button>
          </header>
          <p>
            预约时长与任务估时分开：拉伸时间块不会修改原始估时，也不会标记完成。
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              perform(
                {
                  type: draft.append ? "append" : "schedule",
                  taskId: draft.taskId,
                  blockId: draft.append ? crypto.randomUUID() : draft.blockId,
                  date: draft.date,
                  start: draft.start,
                  end: draft.start + draft.duration,
                },
                draft.revision,
              );
            }}
          >
            <div className="calendar-fields">
              <label className="field">
                安排日期
                <input
                  required
                  type="date"
                  min={today}
                  value={draft.date}
                  onChange={(e) => setDraft({ ...draft, date: e.target.value })}
                />
              </label>
              <label className="field">
                开始时间
                <TimeInput
                  required
                  step={300}
                  value={clockTime(draft.start)}
                  onChange={(e) => {
                    const [h, m] = e.target.value.split(":").map(Number);
                    setDraft({ ...draft, start: h * 60 + m });
                  }}
                />
              </label>
              <label className="field">
                预约分钟
                <input
                  required
                  type="number"
                  min={5}
                  max={480}
                  value={draft.duration}
                  onChange={(e) =>
                    setDraft({ ...draft, duration: Number(e.target.value) })
                  }
                />
              </label>
            </div>
            <div className="calendar-editor-actions">
              <button
                className="button secondary"
                type="button"
                onClick={() => {
                  const task = taskById(draft.taskId);
                  if (task) {
                    setDraft(null);
                    onEditTask(task);
                  }
                }}
              >
                编辑任务详情
              </button>
              <button className="button primary" type="submit">
                保存时间安排
              </button>
              <button
                className="button secondary"
                type="button"
                disabled={draft.append}
                onClick={() =>
                  perform(
                    {
                      type: "date",
                      taskId: draft.taskId,
                      blockId: draft.blockId,
                      date: draft.date,
                    },
                    draft.revision,
                  )
                }
              >
                只调整日期
              </button>
              {segment(draft.blockId) && (
                <>
                  <button
                    className="button secondary"
                    type="button"
                    onClick={() =>
                      perform(
                        {
                          type: "lock",
                          taskId: draft.taskId,
                          blockId: draft.blockId,
                          locked: !segment(draft.blockId)?.locked,
                        },
                        draft.revision,
                      )
                    }
                  >
                    {segment(draft.blockId)?.locked ? (
                      <Unlock size={15} />
                    ) : (
                      <LockKeyhole size={15} />
                    )}{" "}
                    {segment(draft.blockId)?.locked ? "解锁" : "锁定"}
                  </button>
                  <button
                    className="button secondary"
                    type="button"
                    disabled={segment(draft.blockId)?.locked}
                    onClick={() =>
                      perform(
                        {
                          type: "unschedule",
                          taskId: draft.taskId,
                          blockId: draft.blockId,
                          keepToday: true,
                        },
                        draft.revision,
                      )
                    }
                  >
                    取消时段，保留任务
                  </button>
                </>
              )}
            </div>
          </form>
        </section>
      )}
      {auto && (
        <section
          className="panel calendar-auto"
          data-pwa-update-blocked
          aria-label="自动安排预览"
          ref={autoRef}
        >
          <header>
            <h2>{auto.date} · 自动安排预览</h2>
            <button
              className="icon-btn"
              aria-label="关闭自动安排预览"
              onClick={() => setAuto(null)}
            >
              <X size={18} />
            </button>
          </header>
          <p>
            已有时间块（含锁定项）全部保留。这里只安排选中日期中尚未分配时间的任务。
          </p>
          {auto.result.blocks.map((b) => (
            <div className="auto-row" key={b.taskId}>
              <span>
                {clockTime(b.start)}–{clockTime(b.end)}
              </span>
              <strong>{taskById(b.taskId)?.title}</strong>
            </div>
          ))}
          {auto.result.deferred.map((t) => (
            <div className="auto-row deferred-row" key={t.taskId}>
              <strong>{taskById(t.taskId)?.title}</strong>
              <span>{t.reason.replace("今天", "当天")}</span>
            </div>
          ))}
          {!auto.result.blocks.length && (
            <p>
              没有可新增的安排：可能已全部安排、剩余时间不足，或当天没有未安排任务。
            </p>
          )}
          <button
            className="button primary"
            disabled={!auto.result.blocks.length}
            onClick={commitAuto}
          >
            确认填入 {auto.result.blocks.length} 项任务
          </button>
        </section>
      )}
    </>
  );
}
