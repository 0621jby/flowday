import { useRef, useState } from "react";
import type { Task } from "@/modules/core/model";

export function OverdueTasks({
  tasks,
  emptyToday,
  busy,
  onMove,
}: {
  tasks: Task[];
  emptyToday: boolean;
  busy: boolean;
  onMove: (tasks: Task[], when: "today" | "tomorrow") => Promise<boolean>;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [moving, setMoving] = useState(false);
  const inFlight = useRef(false);
  const checked = tasks.filter((task) => selected.includes(task.id));
  const remaining = tasks.filter((task) => !selected.includes(task.id));
  async function move(list: Task[], when: "today" | "tomorrow") {
    if (busy || inFlight.current || !list.length) return;
    inFlight.current = true;
    setMoving(true);
    try {
      if (await onMove(list, when)) {
        const moved = new Set(list.map((task) => task.id));
        setSelected((current) => current.filter((id) => !moved.has(id)));
      }
    } finally {
      inFlight.current = false;
      setMoving(false);
    }
  }
  return (
    <details className="overdue-tasks" open={emptyToday}>
      <summary>之前留下的小事（{tasks.length} 项）</summary>
      <div className="overdue-list">
        {tasks.map((task) => (
          <label key={task.id}>
            <input
              type="checkbox"
              checked={selected.includes(task.id)}
              disabled={moving || busy}
              onChange={(event) =>
                setSelected((current) =>
                  event.target.checked
                    ? [...current, task.id]
                    : current.filter((id) => id !== task.id),
                )
              }
            />
            <span>{task.title}</span>
            <time dateTime={task.date}>{task.date}</time>
          </label>
        ))}
      </div>
      <div className="execution-actions">
        <button
          type="button"
          className="button secondary"
          disabled={!checked.length || moving || busy}
          onClick={() => void move(checked, "today")}
        >
          放到今天
        </button>
        <button
          type="button"
          className="text-button"
          disabled={!remaining.length || moving || busy}
          onClick={() => void move(remaining, "tomorrow")}
        >
          {checked.length ? "其余顺延到明天" : "全部顺延到明天"}
        </button>
      </div>
    </details>
  );
}
