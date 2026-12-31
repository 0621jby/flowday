"use client";
import { useState } from "react";
import type { UpdateWorkspace } from "@/modules/cloud/client";
import { fixedTimeSchema, uid, type FixedTime } from "@/modules/core/model";
import { clockTime } from "@/modules/planning/scheduler";
import { fixedTimeOccurs } from "@/modules/planning/fixed-times";
import { TimeInput } from "./time-controls";

const weekdays = [1, 2, 3, 4, 5, 6, 0] as const;
const weekdayNames = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
type RepeatMode = "once" | "dates" | "daily" | "weekly";

function timeMinute(value: FormDataEntryValue | null, empty: number) {
  if (!value) return empty;
  const [hour, minute] = String(value).split(":").map(Number);
  return hour * 60 + minute;
}

function repeatSummary({ date, repeat }: FixedTime) {
  if (repeat?.kind === "dates") return `${repeat.dates.length} 个日期`;
  if (repeat?.kind === "weekly") {
    const days =
      repeat.weekdays.length === 7
        ? "每天"
        : weekdays
            .filter((day) => repeat.weekdays.includes(day))
            .map((day) => weekdayNames[day])
            .join("、");
    return repeat.until ? `${days} · 至 ${repeat.until}` : `${days} · 长期`;
  }
  return date;
}

export function FixedTimeSettings({
  date,
  entries,
  update,
  single,
  onClose,
}: {
  date: string;
  entries: FixedTime[];
  update: UpdateWorkspace;
  single?: FixedTime | "new";
  onClose?: () => void;
}) {
  const [editor, setEditor] = useState<FixedTime | "new" | null>(
    single ?? null,
  );
  const [message, setMessage] = useState("");
  const active = entries.filter((item) => item.repeat || item.date === date);
  async function save(item: FixedTime | null, original?: FixedTime) {
    setMessage("");
    let overlaps = false;
    const ok = await update((state) => {
      const fixedTimes = state.fixedTimes ?? [];
      if (
        original &&
        JSON.stringify(fixedTimes.find((entry) => entry.id === original.id)) !==
          JSON.stringify(original)
      )
        throw new Error("这项固定日程已在别处修改，请重新打开后再操作。");
      overlaps =
        !!item &&
        state.blocks.some(
          (block) =>
            block.date >= date &&
            block.start < item.end &&
            item.start < block.end &&
            fixedTimeOccurs(item, block.date),
        );
      const remaining = original
        ? fixedTimes.filter((entry) => entry.id !== original.id)
        : fixedTimes;
      return {
        ...state,
        fixedTimes: item ? [...remaining, item] : remaining,
      };
    });
    if (ok) {
      if (single) onClose?.();
      setEditor(null);
      setMessage(
        overlaps
          ? "已保存。与已有预约重叠，可在自适应排程预览调整。"
          : item
            ? "固定日程已保存"
            : "固定日程已移除",
      );
    }
    return ok;
  }
  return (
    <section
      className="fixed-time-settings"
      aria-label="固定日程"
      data-pwa-update-blocked={editor ? "" : undefined}
    >
      {!single && (
        <div className="fixed-time-heading">
          <h3>固定日程</h3>
          {!editor && (
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                setMessage("");
                setEditor("new");
              }}
            >
              添加固定日程
            </button>
          )}
        </div>
      )}
      {!single && active.length > 0 && (
        <ul className="fixed-time-list">
          {active.map((entry) => (
            <li key={entry.id}>
              <div>
                <strong>{entry.title}</strong>
                <small>
                  {clockTime(entry.start)}–{clockTime(entry.end)} ·{" "}
                  {repeatSummary(entry)}
                </small>
              </div>
              {!editor && (
                <button
                  type="button"
                  className="text-button"
                  aria-label={`编辑固定日程 ${entry.title}`}
                  onClick={() => {
                    setMessage("");
                    setEditor(entry);
                  }}
                >
                  编辑
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {single && single !== "new" && single.repeat && (
        <p className="muted">修改会应用到这项固定日程的所有重复日期。</p>
      )}
      {editor && (
        <FixedTimeEditor
          key={editor === "new" ? "new" : editor.id}
          date={date}
          entry={editor === "new" ? undefined : editor}
          onSave={save}
          onCancel={() => (single ? onClose?.() : setEditor(null))}
        />
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}

function FixedTimeEditor({
  date,
  entry,
  onSave,
  onCancel,
}: {
  date: string;
  entry?: FixedTime;
  onSave: (item: FixedTime | null, original?: FixedTime) => Promise<boolean>;
  onCancel: () => void;
}) {
  const [mode, setMode] = useState<RepeatMode>(
    entry?.repeat?.kind === "weekly" && entry.repeat.weekdays.length === 7
      ? "daily"
      : (entry?.repeat?.kind ?? "once"),
  );
  const [dates, setDates] = useState(
    entry?.repeat?.kind === "dates"
      ? entry.repeat.dates
      : [entry?.date ?? date],
  );
  const [candidate, setCandidate] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const recurring = mode === "weekly" || mode === "daily";
  async function submit(item: FixedTime | null) {
    setBusy(true);
    setError("");
    try {
      if (!(await onSave(item, entry)))
        setError("未确认保存，请检查同步状态。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="fixed-time-editor"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy || removing) return;
        const fields = new FormData(event.currentTarget);
        const datesToSave = [
          ...new Set(
            candidate && mode === "dates" ? [...dates, candidate] : dates,
          ),
        ].sort();
        const repeat =
          mode === "dates"
            ? { kind: mode, dates: datesToSave }
            : recurring
              ? {
                  kind: "weekly" as const,
                  weekdays:
                    mode === "daily"
                      ? [...weekdays]
                      : fields.getAll("weekdays").map(Number),
                  until: String(fields.get("until") || "") || undefined,
                }
              : undefined;
        if (mode === "dates" && datesToSave.length < 2) {
          setError("请至少添加两个日期。");
          return;
        }
        if (repeat?.kind === "weekly" && !repeat.weekdays?.length) {
          setError("请至少选择一个星期。");
          return;
        }
        const result = fixedTimeSchema.safeParse({
          id: entry?.id ?? uid(),
          title: String(fields.get("title") ?? ""),
          date:
            mode === "dates"
              ? datesToSave[0]
              : String(fields.get("date") ?? ""),
          start: timeMinute(fields.get("start"), NaN),
          end: timeMinute(fields.get("end"), 1440),
          repeat,
        });
        if (!result.success) {
          setError(result.error.issues[0]?.message ?? "请检查固定日程的设置。");
          return;
        }
        void submit(result.data);
      }}
    >
      <fieldset disabled={busy || removing} className="execution-fields">
        <div className="form-grid">
          <label className="field">
            固定日程名称
            <input
              name="title"
              required
              maxLength={100}
              defaultValue={entry?.title}
              placeholder="例如：午休"
            />
          </label>
          <label className="field">
            生效方式
            <select
              value={mode}
              onChange={(event) => {
                const value = event.target.value;
                setMode(
                  value === "dates" || value === "weekly" || value === "daily"
                    ? value
                    : "once",
                );
                setError("");
              }}
            >
              <option value="once">单次</option>
              <option value="dates">选择多天</option>
              <option value="daily">每天重复</option>
              <option value="weekly">每周重复</option>
            </select>
          </label>
          <label className="field">
            固定开始
            <TimeInput
              name="start"
              required
              defaultValue={entry && clockTime(entry.start)}
            />
          </label>
          <label className="field">
            固定结束
            <TimeInput
              name="end"
              defaultValue={
                entry && entry.end < 1440 ? clockTime(entry.end) : ""
              }
            />
            <small>留空表示 24:00</small>
          </label>
          {mode !== "dates" && (
            <label className="field">
              {recurring ? "生效日期" : "日期"}
              <input
                name="date"
                type="date"
                required
                defaultValue={entry?.date ?? date}
              />
            </label>
          )}
          {recurring && (
            <label className="field">
              重复至
              <input
                name="until"
                type="date"
                defaultValue={
                  entry?.repeat?.kind === "weekly" ? entry.repeat.until : ""
                }
              />
              <small>留空则一直生效</small>
            </label>
          )}
        </div>
        {mode === "weekly" && (
          <fieldset className="fixed-time-weekdays">
            <legend>重复星期</legend>
            {weekdays.map((day) => (
              <label key={day}>
                <input
                  type="checkbox"
                  name="weekdays"
                  value={day}
                  defaultChecked={
                    entry?.repeat?.kind === "weekly" &&
                    entry.repeat.weekdays.includes(day)
                  }
                />
                {weekdayNames[day]}
              </label>
            ))}
          </fieldset>
        )}
        {mode === "dates" && (
          <>
            <div className="execution-actions">
              <input
                type="date"
                aria-label="选择固定日期"
                value={candidate}
                onChange={(event) => setCandidate(event.target.value)}
              />
              <button
                type="button"
                className="button secondary"
                disabled={!candidate || dates.length >= 90}
                onClick={() => {
                  setDates([...new Set([...dates, candidate])].sort());
                  setCandidate("");
                }}
              >
                添加日期
              </button>
            </div>
            <div className="fixed-time-date-chips">
              {dates.map((day) => (
                <button
                  type="button"
                  key={day}
                  aria-label={`移除日期 ${day}`}
                  onClick={() => setDates(dates.filter((item) => item !== day))}
                >
                  {day} ×
                </button>
              ))}
            </div>
          </>
        )}
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <div className="execution-actions">
        {removing ? (
          <>
            <button
              type="button"
              className="button secondary delete-text"
              disabled={busy}
              onClick={() => void submit(null)}
            >
              {entry?.repeat ? "确认移除整组" : "确认移除日程"}
            </button>
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={() => setRemoving(false)}
            >
              返回编辑
            </button>
          </>
        ) : (
          <>
            <button type="submit" className="button primary" disabled={busy}>
              {busy ? "保存中…" : "保存日程"}
            </button>
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={onCancel}
            >
              取消
            </button>
            {entry && (
              <button
                type="button"
                className="text-button delete-text"
                disabled={busy}
                onClick={() => setRemoving(true)}
              >
                移除日程
              </button>
            )}
          </>
        )}
      </div>
    </form>
  );
}
