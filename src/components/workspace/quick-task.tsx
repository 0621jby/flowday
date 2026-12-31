import { useRef, useState } from "react";
import { PenLine, Plus, X } from "lucide-react";
import { parseQuickTaskInput } from "@/modules/coach/task-intent";
import { formatDuration } from "@/modules/core/format";
import { repeatLabel } from "@/modules/core/recurrence";
import type { AppState } from "@/modules/core/model";
import { assertCalendarSlot } from "@/modules/planning/calendar";
import { clockTime } from "@/modules/planning/scheduler";

type Parsed = ReturnType<typeof parseQuickTaskInput>;
type Field = Exclude<keyof Parsed, "title" | "alternatives">;

export function QuickTask({
  state,
  now,
  busy,
  onAdd,
}: {
  state: AppState;
  now: number;
  busy: boolean;
  onAdd: (task: Parsed) => Promise<boolean>;
}) {
  const [input, setInput] = useState("");
  const [ignored, setIgnored] = useState<Field[]>([]);
  const [selectedStart, setSelectedStart] = useState<number>();
  const [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);
  const parsed = parseQuickTaskInput(input, state, new Date(now));
  const { alternatives, ...task } = parsed;
  const choice = alternatives?.find((option) => option.start === selectedStart);
  if (choice) {
    task.start = choice.start;
    task.minutes = choice.end - choice.start;
  }
  ignored.forEach((field) => delete task[field]);
  if (!task.date) delete task.start;
  const needsChoice = !!(
    alternatives &&
    !choice &&
    task.date &&
    !ignored.includes("start")
  );
  const slot =
    task.start !== undefined && task.date
      ? {
          date: task.date,
          start: task.start,
          end: task.start + (task.minutes ?? 30),
        }
      : null;
  let conflict = "";
  if (slot) {
    try {
      assertCalendarSlot(state, slot, new Date(now));
    } catch (error) {
      conflict =
        error instanceof Error
          ? error.message.replace(/。$/, "")
          : "请检查时段";
    }
  }
  const fields: [Field, string | undefined][] = [
    ["repeat", parsed.repeat && repeatLabel(parsed.repeat)],
    ["date", parsed.date],
    [
      "start",
      slot ? clockTime(slot.start) + "–" + clockTime(slot.end) : undefined,
    ],
    [
      "minutes",
      slot || needsChoice || parsed.minutes === undefined
        ? undefined
        : formatDuration(parsed.minutes),
    ],
    [
      "priority",
      parsed.priority &&
        { high: "高优先级", medium: "中优先级", low: "低优先级" }[
          parsed.priority
        ],
    ],
    [
      "goalId",
      parsed.goalId
        ? `#${state.goals.find((goal) => goal.id === parsed.goalId)?.title}`
        : undefined,
    ],
  ];
  return (
    <form
      className="quick-task"
      data-pwa-update-blocked={input.trim() ? "" : undefined}
      onSubmit={async (event) => {
        event.preventDefault();
        if (
          busy ||
          inFlight.current ||
          !parsed.title ||
          conflict ||
          needsChoice
        )
          return;
        inFlight.current = true;
        setSubmitting(true);
        try {
          if (await onAdd(task)) {
            setInput("");
            setIgnored([]);
            setSelectedStart(undefined);
          }
        } finally {
          inFlight.current = false;
          setSubmitting(false);
        }
      }}
    >
      <div className="quick-task-line">
        <PenLine size={16} aria-hidden="true" />
        <input
          aria-label="快速添加任务"
          placeholder="快速添加，如后天 15:00–16:00 阅读"
          maxLength={200}
          value={input}
          readOnly={submitting}
          onChange={(event) => {
            setInput(event.target.value);
            setIgnored([]);
            setSelectedStart(undefined);
          }}
        />
        <button
          type="submit"
          className="icon-btn"
          aria-label="保存快速添加的任务"
          disabled={
            busy || submitting || !input.trim() || !!conflict || needsChoice
          }
        >
          <Plus size={18} />
        </button>
      </div>
      <div className="quick-task-fields">
        {(slot || needsChoice) && (
          <span className="quick-schedule-title">{task.title}</span>
        )}
        {fields.map(
          ([field, label]) =>
            label &&
            !ignored.includes(field) && (
              <button
                key={field}
                type="button"
                disabled={submitting}
                aria-label={`忽略 ${label}`}
                onClick={() => {
                  if (field === "start" && alternatives)
                    setSelectedStart(undefined);
                  else setIgnored([...ignored, field]);
                }}
              >
                {label} <X size={13} aria-hidden="true" />
              </button>
            ),
        )}
      </div>
      {needsChoice && (
        <div className="quick-task-fields" role="group" aria-label="选择时段">
          {alternatives?.map(({ start, end }) => (
            <button
              key={start}
              type="button"
              onClick={() => setSelectedStart(start)}
            >
              {clockTime(start)}–{clockTime(end)}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setIgnored([...ignored, "start"])}
          >
            不设时段
          </button>
        </div>
      )}
      {conflict ? (
        <p className="quick-hint" role="alert">
          {conflict}。可修改或移除时段。
        </p>
      ) : (
        !alternatives &&
        parsed.start === undefined &&
        /\d{1,2}[:：]\d{2}|[\d一二两三四五六七八九十]点/.test(input) && (
          <p className="quick-hint" role="status">
            时段未识别，将按普通任务添加。试试“31号 15:00–16:00 阅读”。
          </p>
        )
      )}
    </form>
  );
}
