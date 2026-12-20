import { useRef, useState } from "react";
import { PenLine, Plus, X } from "lucide-react";
import { parseQuickTaskInput } from "@/modules/coach/task-intent";
import { formatDuration } from "@/modules/core/format";
import { repeatLabel } from "@/modules/core/recurrence";
import type { AppState } from "@/modules/core/model";

type Parsed = ReturnType<typeof parseQuickTaskInput>;
type Field = Exclude<keyof Parsed, "title">;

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
  const [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);
  const parsed = parseQuickTaskInput(input, state, new Date(now));
  const fields: [Field, string | undefined][] = [
    ["repeat", parsed.repeat && repeatLabel(parsed.repeat)],
    ["date", parsed.date],
    [
      "minutes",
      parsed.minutes === undefined ? undefined : formatDuration(parsed.minutes),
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
        if (busy || inFlight.current || !parsed.title) return;
        inFlight.current = true;
        setSubmitting(true);
        const task = { ...parsed };
        ignored.forEach((field) => delete task[field]);
        try {
          if (await onAdd(task)) {
            setInput("");
            setIgnored([]);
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
          placeholder="快速添加，如明天阅读 20 分钟"
          maxLength={200}
          value={input}
          readOnly={submitting}
          onChange={(event) => {
            setInput(event.target.value);
            setIgnored([]);
          }}
        />
        <button
          type="submit"
          className="icon-btn"
          aria-label="保存快速添加的任务"
          disabled={busy || submitting || !input.trim()}
        >
          <Plus size={18} />
        </button>
      </div>
      <div className="quick-task-fields">
        {fields.map(
          ([field, label]) =>
            label &&
            !ignored.includes(field) && (
              <button
                key={field}
                type="button"
                disabled={submitting}
                aria-label={`忽略 ${label}`}
                onClick={() => setIgnored([...ignored, field])}
              >
                {label} <X size={13} aria-hidden="true" />
              </button>
            ),
        )}
      </div>
    </form>
  );
}
