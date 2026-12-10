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
        <span className="muted-label">一步一步来</span>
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
        <div className="progress-caption">
          {progress === 100 && taskCount
            ? "今天也很棒！"
            : "每一个开始，都算数。"}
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
        <span>今天的可用时间</span>
        <strong>{formatDuration(capacity)}</strong>
      </div>
      <div className="capacity-track">
        <span
          style={{
            width: `${Math.min(100, (plannedMinutes / capacity) * 100)}%`,
            background: plannedMinutes > capacity ? "#c1814c" : undefined,
          }}
        />
      </div>
      <p className="capacity-note">
        {plannedMinutes > capacity
          ? "任务有些多，试着把一件事留给明天。"
          : "留一点缓冲，让计划更从容。"}
      </p>
    </section>
  );
}
