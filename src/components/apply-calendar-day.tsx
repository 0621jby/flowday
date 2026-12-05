"use client";
import { Copy, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { localDate, type AppState } from "@/modules/core/model";
import {
  confirmDayApply,
  maxApplyDays,
  previewDayApply,
  type DayApplyEdits,
  type DayApplyPreview,
} from "@/modules/planning/apply-day";
import { addDays, parseDay } from "@/modules/planning/calendar";
import { clockTime } from "@/modules/planning/scheduler";
import { TimeInput } from "./time-controls";
import type { CalendarProps } from "./planning-calendar";

export function ApplyCalendarDay({
  state,
  source,
  update,
  onApplied,
}: {
  state: AppState;
  source: string;
  update: CalendarProps["update"];
  onApplied: (count: number, before: AppState) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const saving = useRef(false);
  const [open, setOpen] = useState(false);
  const [dates, setDates] = useState<string[]>([]);
  const [candidate, setCandidate] = useState("");
  const [edits, setEdits] = useState<DayApplyEdits>({});
  const [preview, setPreview] = useState<DayApplyPreview>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const today = localDate();
  const first = source < today ? today : addDays(source, 1);
  const nextDays = Array.from({ length: 7 }, (_, i) => addDays(first, i));
  const choices = [...new Set([...nextDays, ...dates])].sort();
  const stale = !!preview && preview.revision !== state.revision;
  const count = preview?.rows.filter((row) => row.taskId).length ?? 0;
  const targets =
    candidate &&
    candidate >= today &&
    candidate !== source &&
    !dates.includes(candidate) &&
    dates.length < maxApplyDays
      ? [...dates, candidate]
      : dates;

  useEffect(() => {
    const modal = dialog.current;
    if (open && !modal?.open) modal?.showModal();
    if (!open && modal?.open) modal.close();
  }, [open]);

  function start() {
    setDates([]);
    setCandidate("");
    setEdits({});
    setPreview(undefined);
    setError("");
    setOpen(true);
  }
  function toggleDate(date: string) {
    setError("");
    if (dates.includes(date)) {
      setDates(dates.filter((item) => item !== date));
      return;
    }
    if (date < today || date === source) {
      setError("请选择今天或之后的其他日期。");
      return;
    }
    if (dates.length >= maxApplyDays) {
      setError(`一次最多选择 ${maxApplyDays} 天。`);
      return;
    }
    setDates([...dates, date]);
  }
  function generate(nextEdits = edits, targetDates = dates) {
    try {
      const next = previewDayApply(
        state,
        source,
        targetDates,
        nextEdits,
        new Date(),
        true,
      );
      setDates(targetDates);
      setCandidate("");
      setEdits(nextEdits);
      setPreview(next);
      setError("");
    } catch (problem) {
      setError((problem as Error).message);
    }
  }
  async function save() {
    if (!preview || stale || saving.current || !count) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      if (await update((current) => confirmDayApply(current, preview))) {
        setOpen(false);
        onApplied(count, state);
      } else setError("未确认保存，请检查同步状态后重新预览。");
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      {state.blocks.some((block) => block.date === source) && (
        <button
          type="button"
          className="text-button calendar-apply-entry"
          onClick={start}
        >
          <Copy size={15} /> 套用到其他日期
        </button>
      )}
      <dialog
        ref={dialog}
        className="calendar-picker calendar-apply-dialog"
        aria-label="套用日历安排"
        onCancel={(event) => {
          event.preventDefault();
          if (!saving.current) setOpen(false);
        }}
      >
        {open && (
          <div className="calendar-apply-content">
            <header>
              <h2>套用 {source.slice(5)} 的安排</h2>
              <button
                type="button"
                className="icon-btn"
                aria-label="关闭套用"
                disabled={busy}
                onClick={() => setOpen(false)}
              >
                <X size={18} />
              </button>
            </header>
            {!preview ? (
              <>
                <div
                  className="calendar-apply-dates"
                  role="group"
                  aria-label="选择套用日期"
                >
                  {choices.map((day) => (
                    <button
                      type="button"
                      key={day}
                      aria-pressed={dates.includes(day)}
                      aria-label={day}
                      onClick={() => toggleDate(day)}
                    >
                      <span>
                        {parseDay(day).toLocaleDateString("zh-CN", {
                          weekday: "short",
                        })}
                      </span>
                      <strong>{day.slice(5).replace("-", "/")}</strong>
                    </button>
                  ))}
                </div>
                <div className="calendar-apply-custom">
                  <input
                    type="date"
                    aria-label="选择其他日期"
                    min={today}
                    value={candidate}
                    onChange={(event) => setCandidate(event.target.value)}
                  />
                  <button
                    type="button"
                    className="button secondary"
                    disabled={!candidate || dates.includes(candidate)}
                    onClick={() => {
                      toggleDate(candidate);
                      setCandidate("");
                    }}
                  >
                    <Plus size={15} /> 添加日期
                  </button>
                </div>
              </>
            ) : (
              [...new Set(preview.rows.map((row) => row.date))].map((day) => (
                <section
                  className="calendar-apply-day"
                  key={day}
                  aria-label={day}
                >
                  <h3>
                    {day.slice(5)} ·{" "}
                    {parseDay(day).toLocaleDateString("zh-CN", {
                      weekday: "short",
                    })}
                  </h3>
                  {preview.rows
                    .filter((row) => row.date === day)
                    .map((row) => {
                      const edit = edits[row.id];
                      const choice =
                        edit?.copy || row.copy
                          ? "copy"
                          : edit?.taskId === null
                            ? "skip"
                            : (edit?.taskId ?? row.taskId ?? "");
                      return (
                        <div className="calendar-apply-row" key={row.id}>
                          <strong>{row.originalTitle}</strong>
                          <TimeInput
                            aria-label={`${day} ${row.label} 开始时间`}
                            value={clockTime(row.start)}
                            disabled={busy || stale || edit?.taskId === null}
                            onChange={(event) => {
                              const [hour, minute] = event.target.value
                                .split(":")
                                .map(Number);
                              const start = hour * 60 + minute;
                              if (Number.isInteger(start))
                                generate({
                                  ...edits,
                                  [row.id]: { ...edit, start },
                                });
                            }}
                          />
                          <span>至 {clockTime(row.end)}</span>
                          <select
                            aria-label={`${day} ${row.label} 任务`}
                            value={choice}
                            disabled={busy || stale}
                            onChange={(event) => {
                              const id = event.target.value;
                              generate({
                                ...edits,
                                [row.id]: {
                                  ...edit,
                                  copy: id === "copy",
                                  taskId:
                                    id === "skip"
                                      ? null
                                      : id === "copy"
                                        ? undefined
                                        : id || undefined,
                                },
                              });
                            }}
                          >
                            <option value="">自动匹配任务</option>
                            <option value="copy">新建同名任务</option>
                            {choice &&
                              choice !== "skip" &&
                              choice !== "copy" &&
                              !row.options.some(
                                (item) => item.id === choice,
                              ) && (
                                <option value={choice} disabled>
                                  所选任务已不可用
                                </option>
                              )}
                            {row.options.map((task) => (
                              <option key={task.id} value={task.id}>
                                {task.title} · {task.minutes} 分
                              </option>
                            ))}
                            <option value="skip">跳过这段</option>
                          </select>
                          {row.issue && <p>{row.issue}</p>}
                        </div>
                      );
                    })}
                </section>
              ))
            )}
            {stale && <p role="status">日历已更新，请重新预览。</p>}
            {error && (
              <p className="mobile-schedule-error" role="alert">
                {error}
              </p>
            )}
            <div className="calendar-editor-actions">
              {preview ? (
                <>
                  <button
                    type="button"
                    className="text-button"
                    disabled={busy}
                    onClick={() => {
                      setPreview(undefined);
                      setEdits({});
                      setError("");
                    }}
                  >
                    返回选日期
                  </button>
                  {stale ? (
                    <button
                      type="button"
                      className="button primary"
                      disabled={busy}
                      onClick={() => generate()}
                    >
                      重新预览
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="button primary"
                      disabled={busy || !count}
                      onClick={() => void save()}
                    >
                      {busy ? "保存中…" : `确认安排 ${count} 项`}
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  className="button primary"
                  disabled={!targets.length}
                  onClick={() => generate(edits, targets)}
                >
                  {targets.length
                    ? `预览 ${targets.length} 天安排`
                    : "预览安排"}
                </button>
              )}
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}
