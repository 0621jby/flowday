import { useState } from "react";
import { Check, ChevronRight, Clock3, Focus, Play } from "lucide-react";
import type { Task } from "@/modules/core/model";
import { formatDuration } from "@/modules/core/format";
import { PaperRing } from "./paper-art";
import { DurationText } from "./duration-text";
import { Modal } from "./dialog";

export function DailyRhythm({
  capacity,
  completedTasks,
  pendingTasks,
  pendingTaskIds,
  sessionId,
  startTask,
  focusMinutes,
  plannedMinutes,
}: {
  capacity: number;
  completedTasks: Task[];
  pendingTasks: Task[];
  pendingTaskIds: Set<string>;
  sessionId?: string;
  startTask: (task: Task) => void;
  focusMinutes: number;
  plannedMinutes: number;
}) {
  const [detail, setDetail] = useState<"pending" | "brief" | "done" | null>(
    null,
  );
  const completed = completedTasks.length;
  const taskCount = pendingTasks.length + completed;
  const progress = taskCount ? Math.round((completed / taskCount) * 100) : 0;
  const short = detail ? pendingTasks.filter((task) => task.minutes <= 15) : [];
  const shown =
    detail === "done"
      ? completedTasks
      : detail === "brief"
        ? short
        : pendingTasks;
  function summary() {
    if (detail === "done") return "今日已专注 " + formatDuration(focusMinutes);
    if (detail === "brief")
      return short.length
        ? "预计共需 " +
            formatDuration(short.reduce((sum, task) => sum + task.minutes, 0))
        : "没有 15 分钟内的待办";
    return pendingTasks.length
      ? "今日预计投入 " + formatDuration(plannedMinutes)
      : "今天没有待完成的任务";
  }
  return (
    <section className="panel rhythm-panel">
      <div className="section-heading">
        <h2>今天的节奏</h2>
        <button
          type="button"
          className="rhythm-open"
          aria-label="查看今天的节奏明细"
          aria-haspopup="dialog"
          onClick={() =>
            setDetail(completed && !pendingTasks.length ? "done" : "pending")
          }
        >
          {taskCount > 0 && <span className="muted-label">{progress}%</span>}
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="progress-area">
        <div className="progress-ring">
          <PaperRing progress={progress / 100} />
          <div className="rhythm-number" key={completed}>
            <strong>
              {completed}
              <span> / {taskCount}</span>
            </strong>
            <small>任务已完成</small>
          </div>
        </div>
      </div>
      <div className="rhythm-stats">
        <div>
          <span>
            <Clock3 size={14} />
            预计投入
          </span>
          <strong>
            <DurationText minutes={plannedMinutes} />
          </strong>
        </div>
        <div>
          <span>
            <Focus size={14} />
            已专注
          </span>
          <strong title={`${focusMinutes} 分钟`}>
            <DurationText minutes={focusMinutes} />
          </strong>
        </div>
      </div>
      <div className="capacity-line">
        <span>今日容量</span>
        <strong>{formatDuration(capacity)}</strong>
      </div>
      <div className="capacity-track">
        <span
          style={{
            width: `${capacity ? Math.min(100, (plannedMinutes / capacity) * 100) : 0}%`,
            background: plannedMinutes > capacity ? "#c1814c" : undefined,
          }}
        />
      </div>
      {detail && (
        <Modal title="今天的节奏" portal onClose={() => setDetail(null)}>
          <div className="rhythm-detail">
            <div
              className="rhythm-options"
              role="group"
              aria-label="查看今日任务"
            >
              {(
                [
                  ["pending", "待完成", pendingTasks.length],
                  ["brief", "15 分钟内", short.length],
                  ["done", "已完成", completed],
                ] as const
              ).map(([id, label, count]) => (
                <button
                  type="button"
                  key={id}
                  aria-pressed={detail === id}
                  onClick={() => setDetail(id)}
                >
                  {label} <span>{count}</span>
                </button>
              ))}
            </div>
            <p aria-live="polite">{summary()}</p>
            <ul key={detail}>
              {shown.map((task) => (
                <li key={task.id}>
                  {detail === "done" && <Check size={16} />}
                  <span>{task.title}</span>
                  <small>{formatDuration(task.minutes)}</small>
                  {detail !== "done" &&
                    (!sessionId || sessionId === task.id) && (
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`专注于 ${task.title}`}
                        disabled={pendingTaskIds.has(task.id)}
                        onClick={() => {
                          setDetail(null);
                          startTask(task);
                        }}
                      >
                        <Play size={17} />
                      </button>
                    )}
                </li>
              ))}
            </ul>
          </div>
        </Modal>
      )}
    </section>
  );
}
