"use client";
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ButtonHTMLAttributes,
} from "react";
import { TaskPhoto } from "./workspace/task-photos";
import {
  CalendarPlus,
  Clock3,
  ListChecks,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  GripVertical,
  LockKeyhole,
  Plus,
  X,
} from "lucide-react";
import {
  blockKey,
  localDate,
  uid,
  type AppState,
  type Task,
} from "@/modules/core/model";
import { dayAvailability } from "@/modules/planning/availability";
import { fixedTimesForDay } from "@/modules/planning/fixed-times";
import {
  calendarTaskPool,
  type CalendarTaskOption,
} from "@/modules/planning/calendar-task-pool";
import {
  addDays,
  applyCalendarChange,
  calendarBlockElapsed,
  dayLoad,
  undoCalendar,
  fillDay,
  parseDay,
  monthDays,
  shiftMonth,
  weekDays,
  type CalendarChange,
} from "@/modules/planning/calendar";
import { clockTime } from "@/modules/planning/scheduler";
import { TimeInput } from "./time-controls";
import { calendarTasksByDay } from "@/modules/planning/agenda";
import { MobileAgenda } from "./mobile-agenda";
import { CalendarCompleted } from "./calendar-completed";
import { useCalendarHistory } from "./use-calendar-history";
import { CalendarTraces, overlapsAny } from "./calendar-traces";
import { calendarTraces } from "@/modules/core/calendar-records";
import { ApplyCalendarDay } from "./apply-calendar-day";
import { withOccurrences } from "@/modules/core/recurrence";
import { CalendarTaskPool } from "./calendar-task-pool";
import { isPending } from "@/modules/core/execution";
import { useMobileCalendarDrag, slotMinute } from "./use-mobile-calendar-drag";
import type { CalendarProps } from "./planning-calendar";

type Block = AppState["blocks"][number];
type Draft = {
  taskId: string;
  newTask?: Pick<Task, "title" | "priority">;
  blockId: string;
  adding: boolean;
  rescheduling?: boolean;
  dragged?: boolean;
  date: string;
  start: number;
  duration: number;
  revision: number;
};

const hourHeight = 64;
const fromTime = (value: string, empty: number) => {
  if (!value) return empty;
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
};

export function MobileCalendar({
  state,
  account,
  update,
  onAdd,
  onEditTask,
  onSettings,
  onAdaptive,
  notify,
}: CalendarProps) {
  const now = new Date();
  const today = localDate(now);
  const minute = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
  const [date, setDate] = useState(today);
  const [month, setMonth] = useState<string | null>(null);
  const [agenda, setAgenda] = useState(false);
  const [selectedId, setSelectedId] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{
    date: string;
    revision: number;
    result: ReturnType<typeof fillDay>;
  } | null>(null);
  const [autoError, setAutoError] = useState("");
  const [undo, setUndo] = useState<{
    before: AppState;
    revision: number;
  } | null>(null);
  const inFlight = useRef(false);
  const confirmTouch = useRef<{ id: number; x: number; y: number } | null>(
    null,
  );
  const confirmTimer = useRef<number | undefined>(undefined);
  useEffect(
    () => () => window.clearTimeout(confirmTimer.current),
    [state.revision, draft?.blockId],
  );
  // A touch browser may suppress the first click after dragging. Only retry
  // a stationary tap on the original button if no click arrived.
  const postDragTap: ButtonHTMLAttributes<HTMLButtonElement> = {
    onClickCapture: () => window.clearTimeout(confirmTimer.current),
    onPointerDown: (event) => {
      window.clearTimeout(confirmTimer.current);
      confirmTouch.current =
        event.pointerType === "touch" && event.isPrimary
          ? { id: event.pointerId, x: event.clientX, y: event.clientY }
          : null;
    },
    onPointerCancel: () => {
      confirmTouch.current = null;
    },
    onPointerUp: (event) => {
      const touch = confirmTouch.current;
      confirmTouch.current = null;
      if (
        touch?.id !== event.pointerId ||
        Math.hypot(event.clientX - touch.x, event.clientY - touch.y) > 8
      )
        return;
      const button = event.currentTarget;
      confirmTimer.current = window.setTimeout(() => {
        if (button.isConnected && !button.disabled) button.click();
      }, 350);
    },
  };
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const modal = dialog.current;
    if (draft && modal && !modal.open) {
      modal.showModal();
      if (draft.newTask) modal.querySelector("input")?.focus();
    }
    if (!draft && modal?.open) modal.close();
  }, [draft]);

  const visibleWeek = useMemo(() => weekDays(date), [date]);
  const dates = useMemo(
    () => (month ? monthDays(month) : visibleWeek),
    [month, visibleWeek],
  );
  const available = calendarTaskPool(state, now, visibleWeek);
  const selected = available.find(({ task }) => task.id === selectedId);
  const history = useCalendarHistory(account, state, dates, today);
  const projectedTasks = useMemo(
    () =>
      withOccurrences(
        { ...state, tasks: history.tasks },
        [...dates, date],
        today,
      ).tasks,
    [state, history.tasks, dates, date, today],
  );
  const days = useMemo(
    () => calendarTasksByDay(projectedTasks, state.blocks),
    [projectedTasks, state.blocks],
  );
  const editedTask = projectedTasks.find((task) => task.id === draft?.taskId);
  const editedBlock =
    draft && !draft.adding
      ? state.blocks.find(
          (block) =>
            blockKey(block) === draft.blockId && block.taskId === draft.taskId,
        )
      : undefined;
  const blocks = state.blocks.filter((block) => block.date === date);
  const records = useMemo(() => calendarTraces(history.tasks), [history.tasks]);
  const traces = records.get(date) ?? [];
  const fixed = fixedTimesForDay(state, date);
  const availability = dayAvailability(state, date);
  const rangeStart = Math.min(
    availability.start,
    ...blocks.map((b) => b.start),
    ...traces.map((b) => b.start),
    ...fixed.map((b) => b.start),
  );
  const rangeEnd = Math.max(
    availability.end,
    ...blocks.map((b) => b.end),
    ...traces.map((b) => b.end),
    ...fixed.map((b) => b.end),
  );
  const first = Math.floor(rangeStart / 60);
  const last = Math.ceil(rangeEnd / 60);
  const hours = Array.from({ length: last - first }, (_, i) => first + i);
  const ticks = [
    rangeStart,
    ...hours
      .map((hour) => hour * 60)
      .filter((at) => at > rangeStart + 15 && at < rangeEnd - 15),
    rangeEnd,
  ];
  const shortBlocks: { start: number; end: number }[] = blocks.filter(
    (block) => block.end - block.start < 25,
  );
  // Shared records are stacked in a single button; grow the lane only once.
  for (const trace of traces) {
    if (
      trace.end - trace.start < 25 &&
      !overlapsAny(trace, blocks) &&
      !overlapsAny(trace, shortBlocks)
    ) {
      shortBlocks.push(trace);
    }
  }
  function pos(at: number) {
    let top = ((at - rangeStart) / 60) * hourHeight;
    // Only stretch the short task itself. Keep all free time at the usual scale.
    for (const block of shortBlocks) {
      if (at <= block.start) continue;
      const duration = block.end - block.start;
      const extra = 26 - (duration / 60) * hourHeight;
      top += extra * Math.min(1, (at - block.start) / duration);
    }
    return top;
  }
  const showNow = date === today && minute >= rangeStart && minute < rangeEnd;
  const occupied = [...blocks, ...fixed].sort((a, b) => a.start - b.start);
  const startLimit = Math.max(
    availability.start,
    date === today ? Math.ceil(minute / 5) * 5 : 0,
  );
  const slots = hours.flatMap((hour) => {
    const end = Math.min((hour + 1) * 60, availability.end);
    let cursor = Math.max(hour * 60, startLimit);
    const gaps: Array<{ start: number; end: number }> = [];
    for (const block of occupied) {
      if (block.end <= cursor || block.start >= end) continue;
      if (block.start - cursor >= 5)
        gaps.push({ start: cursor, end: block.start });
      cursor = Math.max(cursor, block.end);
    }
    if (end - cursor >= 5) gaps.push({ start: cursor, end });
    return gaps;
  });
  const firstOpenSlot = slots.find((slot) => slot.end - slot.start >= 30);

  function setDay(day: string) {
    setMonth(null);
    setDate(day);
    setError("");
  }
  function gapEnd(start: number) {
    return Math.min(
      availability.end,
      ...occupied.filter((b) => b.start > start).map((b) => b.start),
    );
  }
  function pickTime(start: number) {
    if (selected) {
      planTask(selected, start);
      return;
    }
    setError("");
    setDraft({
      taskId: uid(),
      blockId: uid(),
      newTask: { title: "", priority: "medium" },
      adding: true,
      date,
      start,
      duration: Math.min(30, gapEnd(start) - start),
      revision: state.revision,
    });
  }
  // Invert the displayed timeline, including expanded short blocks.
  function snapMinute(y: number) {
    let low = rangeStart;
    let high = rangeEnd;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (pos(middle) < y) low = middle + 1;
      else high = middle;
    }
    const minute =
      low > rangeStart && y < (pos(low) + pos(low - 1)) / 2 ? low - 1 : low;
    return Math.round(minute / 5) * 5;
  }
  const drag = useMobileCalendarDrag(
    date,
    state.revision,
    snapMinute,
    (source, target) => {
      if (busy || inFlight.current || draft) return;
      if (target === "return") {
        if (source.kind !== "move") return;
        const { block } = source;
        void save(
          {
            type: "unschedule",
            taskId: block.taskId,
            blockId: blockKey(block),
            keepToday: true,
          },
          blockDraft(block),
        );
        return;
      }
      if (source.kind === "pool") {
        const { option } = source;
        if (
          source.confirm ||
          option.toMove ||
          gapEnd(target) - target < option.minutes
        ) {
          planTask(option, target, true);
          return;
        }
        const taskId = option.task.id;
        const blockId = uid();
        void save(
          {
            type: "append",
            taskId,
            blockId,
            date,
            start: target,
            end: target + option.minutes,
          },
          {
            taskId,
            blockId,
            date,
            start: target,
            duration: option.minutes,
            adding: true,
            revision: state.revision,
          },
        );
        return;
      }
      const { block } = source;
      const start = source.kind === "move" ? target : block.start;
      const end =
        source.kind === "move" ? start + block.end - block.start : target;
      if (start === block.start && end === block.end) return;
      void save(
        {
          type: "schedule",
          taskId: block.taskId,
          blockId: blockKey(block),
          date,
          start,
          end,
        },
        blockDraft(block),
      );
    },
  );
  const moving = drag.preview?.source;
  const movingTitle =
    moving?.kind === "pool"
      ? moving.option.task.title
      : moving &&
        state.tasks.find((task) => task.id === moving.block.taskId)?.title;
  const dropMinute = drag.preview?.target;
  const dropStart = moving?.kind === "resize" ? moving.block.start : dropMinute;
  const dropEnd =
    typeof dropMinute === "number" && moving
      ? moving.kind === "resize"
        ? dropMinute
        : dropMinute +
          (moving.kind === "pool"
            ? Math.min(moving.option.minutes, gapEnd(dropMinute) - dropMinute)
            : moving.block.end - moving.block.start)
      : null;
  const invalidDrop =
    typeof dropStart === "number" &&
    dropEnd !== null &&
    (dropStart < startLimit ||
      dropEnd > availability.end ||
      dropEnd - dropStart < 5 ||
      dropEnd - dropStart > 480 ||
      occupied.some(
        (b) =>
          b !== (moving?.kind === "pool" ? undefined : moving?.block) &&
          b.start < dropEnd &&
          b.end > dropStart,
      ));
  function blockDraft(block: Block): Draft {
    return {
      taskId: block.taskId,
      blockId: blockKey(block),
      adding: false,
      date,
      start: block.start,
      duration: block.end - block.start,
      revision: state.revision,
    };
  }
  function editBlock(block: Block) {
    setError("");
    setDraft(blockDraft(block));
  }
  function planTask(
    option: CalendarTaskOption,
    start: number,
    dragged = false,
  ) {
    setError("");
    setDraft({
      taskId: option.task.id,
      blockId: option.toMove ? blockKey(option.toMove) : crypto.randomUUID(),
      adding: !option.toMove,
      rescheduling: !!option.toMove,
      dragged,
      date,
      start,
      duration: Math.min(480, option.minutes, gapEnd(start) - start),
      revision: state.revision,
    });
  }
  async function save(change: CalendarChange, direct?: Draft) {
    const entry = direct ?? draft;
    if (!entry || inFlight.current) return;
    if (
      change.type === "append" &&
      state.blocks.some(
        (block) =>
          blockKey(block) === change.blockId &&
          block.taskId === change.taskId &&
          block.date === change.date &&
          block.start === change.start &&
          block.end === change.end,
      )
    ) {
      setDate(change.date);
      setDraft(null);
      notify("已同步此时间段");
      return;
    }
    if (entry.revision !== state.revision) {
      if (direct) return notify("日历已更新，请重新拖动");
      setError(
        "日历已有更新。已保留本次输入，重新确认后会按最新日历检查冲突。",
      );
      if (entry.adding || editedBlock)
        setDraft({ ...entry, revision: state.revision });
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const task: Task | undefined = entry.newTask && {
        id: entry.taskId,
        title: entry.newTask.title.trim(),
        priority: entry.newTask.priority,
        date: entry.date,
        minutes: entry.duration,
        notes: "",
        status: "todo",
        goalId: null,
        createdAt: new Date().toISOString(),
        completedAt: null,
      };
      // Save both in one calendar mutation. Undo removes only the reservation.
      const withTask = (base: AppState) =>
        task ? { ...base, tasks: [...base.tasks, task] } : base;
      applyCalendarChange(withTask(state), change);
      const ok = await update((current) => {
        if (current.revision !== entry.revision)
          throw new Error("日历已更新，请重新确认。");
        return applyCalendarChange(withTask(current), change);
      });
      if (!ok) {
        if (direct) return notify("尚未确认保存，请查看同步状态");
        setError(
          account
            ? "云端尚未确认保存。已保留所选任务和时间，请查看同步状态。"
            : "本机尚未确认保存。已保留所选任务和时间，请重试。",
        );
        return;
      }
      setUndo(
        entry.rescheduling
          ? null
          : { before: withTask(state), revision: state.revision + 1 },
      );
      if (change.type === "schedule" || change.type === "append")
        setDate(change.date);
      if (change.type === "unschedule") notify("已取消时段，任务已保留");
      if (task) notify("任务已添加到日历");
      if (direct && (change.type === "schedule" || change.type === "append"))
        notify(`已安排 ${clockTime(change.start)}–${clockTime(change.end)}`);
      setDraft(null);
      if (
        entry.adding &&
        selectedId === entry.taskId &&
        entry.duration >= (selected?.minutes ?? Infinity)
      )
        setSelectedId("");
    } catch (problem) {
      const message =
        problem instanceof Error ? problem.message : "保存失败，请重试。";
      if (direct) notify(message);
      else setError(message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft || (draft.newTask && !draft.newTask.title.trim())) return;
    const { taskId, blockId, date, start, duration, adding } = draft;
    void save({
      type: adding ? "append" : "schedule",
      taskId,
      blockId,
      date,
      start,
      end: start + duration,
    });
  }

  async function confirmAuto() {
    if (!preview || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setAutoError("");
    try {
      const ok = await update((current) => {
        if (current.revision !== preview.revision)
          throw new Error("日历已更新，请重新预览。");
        return preview.result.blocks.reduce(
          (next, block) =>
            applyCalendarChange(next, {
              type: "schedule",
              date: preview.date,
              ...block,
            }),
          current,
        );
      });
      if (!ok) setAutoError("未确认保存，请检查同步状态后重新预览。");
      else {
        setUndo({ before: state, revision: state.revision + 1 });
        setPreview(null);
        notify("已填入空闲时间");
      }
    } catch (problem) {
      setAutoError(
        problem instanceof Error ? problem.message : "自动安排失败，请重试。",
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="mobile-calendar" aria-label="手机计划日历">
      <div className="date-landscape">
        <div className="mobile-week-header">
          <button
            className="icon-btn"
            aria-label={month ? "上个月" : "上一周"}
            onClick={() =>
              month
                ? setMonth(shiftMonth(month, -1))
                : setDay(addDays(date, -7))
            }
          >
            <ChevronLeft size={20} />
          </button>
          <h1>
            <button
              type="button"
              aria-expanded={!!month}
              aria-controls="mobile-date-picker"
              onClick={() => setMonth(month ? null : date)}
            >
              {(month ?? date).slice(0, 4)} 年{" "}
              {Number((month ?? date).slice(5, 7))} 月
              <ChevronDown size={15} />
            </button>
          </h1>
          <button className="text-button" onClick={() => setDay(today)}>
            今天
          </button>
          <button
            className="icon-btn"
            aria-label={month ? "下个月" : "下一周"}
            onClick={() =>
              month ? setMonth(shiftMonth(month, 1)) : setDay(addDays(date, 7))
            }
          >
            <ChevronRight size={20} />
          </button>
        </div>
        <div
          className={month ? "mobile-month-days" : "mobile-week-days"}
          id="mobile-date-picker"
          role="group"
          aria-label={month ? "选择月历日期" : "选择本周日期"}
        >
          {month &&
            ["一", "二", "三", "四", "五", "六", "日"].map((d) => (
              <span key={d}>{d}</span>
            ))}
          {dates.map((day) => {
            const items = days.get(day);
            const count = items?.size ?? 0;
            const canAdd = !month && day === date && (!selected || agenda);
            const completed = Array.from(items?.values() ?? []).filter(
              (task) => task.status === "done",
            ).length;
            const finished = count > 0 && count === completed;
            return (
              <button
                type="button"
                key={day}
                aria-pressed={day === date}
                aria-current={day === today ? "date" : undefined}
                aria-label={`${day}，${count} 项任务${finished ? "，已全部完成" : ""}`}
                data-outside={
                  (month && day.slice(0, 7) !== month.slice(0, 7)) || undefined
                }
                data-done={finished || undefined}
                title={canAdd ? "在这一天新建任务" : undefined}
                aria-haspopup={canAdd ? "dialog" : undefined}
                onClick={() => (canAdd ? onAdd(day) : setDay(day))}
              >
                {!month && (
                  <span>
                    {parseDay(day).toLocaleDateString("zh-CN", {
                      weekday: "short",
                    })}
                  </span>
                )}
                <strong>{Number(day.slice(-2))}</strong>
                <small>
                  {count > 0
                    ? `${finished ? "✓ " : ""}${count} 项`
                    : canAdd && <Plus size={12} aria-hidden="true" />}
                </small>
                {!month && (
                  <i
                    className="day-progress"
                    aria-hidden="true"
                    hidden={!count}
                  >
                    <i
                      style={{
                        width: count ? (completed / count) * 100 + "%" : "0%",
                      }}
                    />
                  </i>
                )}
              </button>
            );
          })}
        </div>
      </div>
      <div className="calendar-mobile-tools">
        <div className="agenda-switch" role="group" aria-label="日历视图">
          <button
            type="button"
            {...postDragTap}
            aria-pressed={!agenda}
            onClick={() => setAgenda(false)}
          >
            <Clock3 size={14} aria-hidden />
            时间轴
          </button>
          <button
            type="button"
            {...postDragTap}
            aria-pressed={agenda}
            onClick={() => setAgenda(true)}
          >
            <ListChecks size={15} aria-hidden />
            日程
          </button>
        </div>
        <ApplyCalendarDay
          state={state}
          source={date}
          update={update}
          onApplied={(count, before) => {
            setUndo({ before, revision: before.revision + 1 });
            notify(`已安排 ${count} 项任务`);
          }}
        />
      </div>
      {undo && (
        <button
          className="text-button"
          key={undo.revision}
          {...postDragTap}
          disabled={busy || undo.revision !== state.revision}
          onClick={async () => {
            if (inFlight.current) return;
            inFlight.current = true;
            setBusy(true);
            try {
              const next = undoCalendar(state, undo.before, undo.revision);
              if (await update(() => next)) {
                setUndo(null);
                notify("已撤销上次安排");
              }
            } catch (problem) {
              notify(problem instanceof Error ? problem.message : "无法撤销");
            } finally {
              inFlight.current = false;
              setBusy(false);
            }
          }}
        >
          撤销上次安排
        </button>
      )}
      {history.status}
      {agenda ? (
        <MobileAgenda
          date={date}
          tasks={days.get(date)}
          blocks={blocks}
          traces={traces}
          fixed={fixed}
          currentMinute={date === today ? minute : null}
          onAdd={onAdd}
          onEditTask={onEditTask}
          onEditBlock={editBlock}
        />
      ) : (
        <>
          <CalendarCompleted
            tasks={history.tasks}
            date={date}
            onOpen={onEditTask}
          />
          <div className="mobile-arrange-grid" {...drag.handlers}>
            <section className="mobile-arrange-time" aria-label="当天可用时间">
              <div className="mobile-availability">
                <strong>可用时间</strong>
                <span>
                  {clockTime(availability.start)}–{clockTime(availability.end)}
                </span>
              </div>
              <div
                className="mobile-timeline panel"
                aria-label={`${date} 时间轴`}
              >
                <div
                  className="mobile-time-labels"
                  style={{ height: pos(rangeEnd) }}
                >
                  {ticks.map((at) => (
                    <span
                      key={at}
                      hidden={
                        showNow &&
                        Math.abs(
                          pos(minute) - pos(at) - (at === rangeEnd ? -7 : 7),
                        ) < 16
                      }
                      style={at === rangeEnd ? { bottom: 1 } : { top: pos(at) }}
                    >
                      {clockTime(at)}
                    </span>
                  ))}
                </div>
                <div
                  className="mobile-time-lane"
                  ref={drag.lane}
                  style={{ height: pos(rangeEnd) }}
                >
                  {hours.map((hour) => (
                    <div
                      className="mobile-hour-line"
                      key={hour}
                      style={{ top: Math.max(0, pos(hour * 60)) }}
                    />
                  ))}
                  {date <= today && (
                    <div
                      className="elapsed-time"
                      style={{
                        height:
                          date < today
                            ? "100%"
                            : Math.max(0, Math.min(pos(rangeEnd), pos(minute))),
                      }}
                    />
                  )}
                  {showNow && (
                    <div
                      className="now-line"
                      style={{ top: pos(minute) }}
                      aria-label={`现在 ${clockTime(Math.floor(minute))}`}
                    >
                      <span>{clockTime(Math.floor(minute))}</span>
                    </div>
                  )}
                  {date >= today &&
                    slots.map((slot) => (
                      <button
                        type="button"
                        className="mobile-slot"
                        key={slot.start}
                        data-record={overlapsAny(slot, traces) || undefined}
                        data-start={slot.start}
                        data-end={slot.end}
                        aria-label={`${date} ${clockTime(slot.start)} ${selected ? "安排任务" : "新建任务"}`}
                        aria-haspopup="dialog"
                        style={{
                          top: pos(slot.start),
                          height: pos(slot.end) - pos(slot.start),
                        }}
                        onClick={(e) =>
                          pickTime(
                            slotMinute(
                              e.currentTarget,
                              e.detail ? e.clientY : undefined,
                            ),
                          )
                        }
                      >
                        {!selected && slot === firstOpenSlot && (
                          <Plus size={16} aria-hidden="true" />
                        )}
                      </button>
                    ))}
                  {typeof dropStart === "number" && dropEnd !== null && (
                    <div
                      className="mobile-drag-preview"
                      data-invalid={invalidDrop || undefined}
                      style={{
                        top: pos(dropStart),
                        height: Math.max(23, pos(dropEnd) - pos(dropStart)),
                      }}
                    >
                      <span className="mobile-drop-target">
                        {clockTime(dropStart)}
                      </span>
                      {invalidDrop ? " · 不可用" : ` – ${clockTime(dropEnd)}`}
                      {pos(dropEnd) - pos(dropStart) >= 40 && (
                        <strong>{movingTitle}</strong>
                      )}
                    </div>
                  )}
                  {fixed.map((block) => (
                    <div
                      className="calendar-fixed"
                      data-split={overlapsAny(block, traces) || undefined}
                      key={block.id}
                      style={{
                        top: pos(block.start),
                        height: pos(block.end) - pos(block.start),
                      }}
                    >
                      {block.title}
                    </div>
                  ))}
                  <CalendarTraces
                    traces={traces}
                    occupied={occupied}
                    openSlots={date >= today ? slots : undefined}
                    tasks={days.get(date)}
                    pos={pos}
                    onOpen={onEditTask}
                  />
                  {blocks.map((block) => {
                    const task = state.tasks.find(
                      (item) => item.id === block.taskId,
                    );
                    if (!task) return null;
                    const elapsed = calendarBlockElapsed(block, today, minute);
                    const movable =
                      !block.locked &&
                      isPending(task) &&
                      state.session?.taskId !== task.id;
                    const slot = {
                      top: pos(block.start),
                      height: pos(block.end) - pos(block.start),
                    };
                    return (
                      <Fragment key={blockKey(block)}>
                        <button
                          type="button"
                          className={`mobile-segment ${block.end - block.start <= 30 ? "event-compact " : ""}${task.priority}${elapsed ? " is-elapsed" : ""}`}
                          data-movable={movable || undefined}
                          data-split={overlapsAny(block, traces) || undefined}
                          onPointerDown={
                            movable && !busy
                              ? (event) => {
                                  const resize = (
                                    event.target as Element
                                  ).closest(".mobile-resize");
                                  drag.start(event, {
                                    kind: resize ? "resize" : "move",
                                    block,
                                  });
                                }
                              : undefined
                          }
                          data-short={block.end - block.start < 25 || undefined}
                          style={slot}
                          aria-label={`${task.title}，${clockTime(block.start)}–${clockTime(block.end)}${elapsed ? "，已过时段" : ""}`}
                          onClick={() => editBlock(block)}
                        >
                          {block.locked && <LockKeyhole size={13} />}
                          <strong>{task.title}</strong>
                          <span>
                            {block.end - block.start < 25 ? (
                              `${block.end - block.start} 分`
                            ) : (
                              <>
                                {clockTime(block.start)}
                                <bdi>–{clockTime(block.end)}</bdi>
                                {elapsed && <em> · 已过</em>}
                              </>
                            )}
                          </span>
                          {movable && (
                            <i
                              className="mobile-resize"
                              aria-hidden="true"
                              title="拖动调整结束时间"
                            />
                          )}
                        </button>
                        <TaskPhoto
                          task={task}
                          calendar
                          slot={slot}
                          tapHandlers={postDragTap}
                        />
                      </Fragment>
                    );
                  })}
                </div>
              </div>
            </section>
            <aside
              ref={drag.rail}
              className="panel mobile-rail"
              aria-label="待安排任务"
            >
              <CalendarTaskPool
                available={available}
                goals={state.goals}
                date={date}
                today={today}
                selectedId={selectedId}
                pageSize={3}
                onStartMove={(event, option) => {
                  if (!busy) drag.start(event, { kind: "pool", option });
                }}
                onPick={({ task }) => setSelectedId(task.id)}
                onAdd={() => onAdd(date)}
                selection={
                  selected && (
                    <div className="mobile-pinned-task">
                      <strong>{selected.task.title}</strong>
                      <span role="status">
                        {selected.toMove ? "待重排" : "剩余"} {selected.minutes}{" "}
                        分
                      </span>
                      {selected.task.execution?.dueDate &&
                        selected.task.execution.dueDate < date && (
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => onEditTask(selected.task)}
                          >
                            已过截止日 · 修改
                          </button>
                        )}
                      <div className="mobile-pinned-actions">
                        <button
                          type="button"
                          className="mobile-task-grip"
                          aria-label="拖动选中任务"
                          title="拖动到时间轴"
                          onPointerDown={(event) => {
                            if (!busy)
                              drag.start(event, {
                                kind: "pool",
                                option: selected,
                                confirm: true,
                              });
                          }}
                        >
                          <GripVertical size={15} />
                          拖动
                        </button>
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => setSelectedId("")}
                        >
                          取消
                        </button>
                      </div>
                    </div>
                  )
                }
              />
            </aside>
            {moving?.kind === "move" && (
              <div
                className="mobile-return"
                data-active={dropMinute === "return" || undefined}
              >
                <div>
                  {dropMinute === "return" ? "松开取消时段" : "移回待安排"}
                  <small>保留任务</small>
                </div>
              </div>
            )}
          </div>
        </>
      )}
      <div className="mobile-day-footer">
        <button className="text-button" onClick={onAdaptive}>
          自适应排程
        </button>
        <span>
          已预约 {dayLoad(state, date)} / {availability.capacity} 分钟
        </span>
        <button className="text-button" onClick={onSettings}>
          调整可用时间
        </button>
      </div>
      <button
        className="button secondary"
        disabled={date < today || busy}
        onClick={() => {
          setAutoError("");
          setPreview({
            date,
            revision: state.revision,
            result: fillDay(state, date),
          });
        }}
      >
        预览当天自动安排
      </button>
      {preview && (
        <section
          className="panel calendar-auto"
          aria-label="自动安排预览"
          data-pwa-update-blocked
        >
          <header>
            <h2>{preview.date} 自动安排</h2>
            <button
              className="icon-btn"
              disabled={busy}
              aria-label="关闭自动安排"
              onClick={() => setPreview(null)}
            >
              <X size={18} />
            </button>
          </header>
          {preview.result.blocks.map((b) => (
            <div className="auto-row" key={b.taskId}>
              <span>
                {clockTime(b.start)}–{clockTime(b.end)}
              </span>
              <strong>
                {projectedTasks.find((t) => t.id === b.taskId)?.title}
              </strong>
            </div>
          ))}
          {preview.result.deferred.map((b) => (
            <div className="auto-row deferred-row" key={b.taskId}>
              <span>{b.reason}</span>
              <strong>
                {projectedTasks.find((t) => t.id === b.taskId)?.title}
              </strong>
            </div>
          ))}
          {!preview.result.blocks.length && <p>没有可新增的安排。</p>}
          {autoError && <p role="alert">{autoError}</p>}
          <button
            className="button primary"
            disabled={busy || !preview.result.blocks.length}
            onClick={() => void confirmAuto()}
          >
            确认填入安排
          </button>
        </section>
      )}
      <dialog
        className="calendar-picker mobile-schedule-dialog"
        ref={dialog}
        aria-label={draft?.newTask ? "新建任务" : "安排时间"}
        onCancel={(e) => {
          e.preventDefault();
          if (!busy) setDraft(null);
        }}
      >
        {draft && (
          <form onSubmit={submit}>
            <header>
              <h2>
                {draft.newTask ? (
                  <>
                    <CalendarPlus size={19} />
                    新建任务
                  </>
                ) : (
                  (editedTask?.title ?? "安排时间")
                )}
              </h2>
              <button
                className="icon-btn"
                type="button"
                aria-label="关闭安排"
                disabled={busy}
                onClick={() => setDraft(null)}
              >
                <X size={18} />
              </button>
            </header>
            <fieldset disabled={busy || !!editedBlock?.locked}>
              {draft.newTask && (
                <label className="field">
                  任务名称
                  <input
                    required
                    maxLength={200}
                    placeholder="想做什么？"
                    value={draft.newTask.title}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        newTask: { ...draft.newTask!, title: e.target.value },
                      })
                    }
                  />
                </label>
              )}
              <label className="field">
                日期
                <input
                  type="date"
                  required
                  value={draft.date}
                  onChange={(e) => setDraft({ ...draft, date: e.target.value })}
                />
              </label>
              <div className="mobile-time-fields">
                <label className="field">
                  开始时间
                  <TimeInput
                    required
                    value={
                      Number.isFinite(draft.start) ? clockTime(draft.start) : ""
                    }
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        start: fromTime(e.target.value, NaN),
                      })
                    }
                  />
                </label>
                <label className="field">
                  结束时间
                  <TimeInput
                    value={
                      draft.start + draft.duration < 1440
                        ? clockTime(draft.start + draft.duration)
                        : ""
                    }
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        duration: fromTime(e.target.value, 1440) - draft.start,
                      })
                    }
                  />
                  <small>留空表示 24:00</small>
                </label>
              </div>
              <div className={draft.newTask ? "mobile-time-fields" : undefined}>
                <label className="field">
                  持续分钟
                  <input
                    type="number"
                    required
                    min={5}
                    max={480}
                    value={
                      Number.isFinite(draft.duration) ? draft.duration : ""
                    }
                    onChange={(e) =>
                      setDraft({ ...draft, duration: e.target.valueAsNumber })
                    }
                  />
                </label>
                {draft.newTask && (
                  <label className="field">
                    优先级
                    <select
                      value={draft.newTask.priority}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          newTask: {
                            ...draft.newTask!,
                            priority: e.target.value as Task["priority"],
                          },
                        })
                      }
                    >
                      <option value="high">高优先级</option>
                      <option value="medium">中优先级</option>
                      <option value="low">低优先级</option>
                    </select>
                  </label>
                )}
              </div>
            </fieldset>
            {error && (
              <p role="alert" className="mobile-schedule-error">
                {error}
              </p>
            )}
            <div className="calendar-editor-actions">
              {!editedBlock?.locked && (
                <button
                  className="button primary"
                  type="submit"
                  disabled={
                    busy ||
                    (draft.newTask ? !draft.newTask.title.trim() : !editedTask)
                  }
                  {...(draft.dragged && postDragTap)}
                >
                  {busy
                    ? "保存中…"
                    : draft.newTask
                      ? "添加到日历"
                      : draft.rescheduling
                        ? "确认重排"
                        : "确认安排"}
                </button>
              )}
              {editedBlock && (
                <button
                  className="text-button"
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void save({
                      type: "lock",
                      taskId: draft.taskId,
                      blockId: draft.blockId,
                      locked: !editedBlock.locked,
                    })
                  }
                >
                  {editedBlock.locked ? "解锁" : "锁定"}
                </button>
              )}
              {editedBlock && !editedBlock.locked && (
                <button
                  className="button secondary"
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void save({
                      type: "unschedule",
                      taskId: draft.taskId,
                      blockId: draft.blockId,
                      keepToday: true,
                    })
                  }
                >
                  取消时段，保留任务
                </button>
              )}
              {editedBlock && editedTask && (
                <button
                  className="text-button"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    dialog.current?.close();
                    setDraft(null);
                    onEditTask(editedTask);
                  }}
                >
                  打开任务
                </button>
              )}
            </div>
          </form>
        )}
      </dialog>
    </section>
  );
}
