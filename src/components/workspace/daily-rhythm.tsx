import { Clock3, Focus } from "lucide-react";
import { formatDuration } from "@/modules/core/format";
import { PaperRing } from "./paper-art";
import { DurationText } from "./duration-text";

export function DailyRhythm({
  capacity,
  completed,
  focusMinutes,
  plannedMinutes,
  taskCount,
}: {
  capacity: number;
  completed: number;
  focusMinutes: number;
  plannedMinutes: number;
  taskCount: number;
}) {
  const progress = taskCount ? Math.round((completed / taskCount) * 100) : 0;
  return (
    <section className="panel rhythm-panel">
      <div className="section-heading">
        <h2>今天的节奏</h2>
        {taskCount > 0 && <span className="muted-label">{progress}%</span>}
      </div>
      <div className="progress-area">
        <div className="progress-ring">
          <PaperRing progress={progress / 100} />
          <div>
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
    </section>
  );
}
