import { formatDuration, wholeMinutes } from "@/modules/core/format";
import {
  stageForFocus,
  type PlantDay,
  type PlantStage,
} from "@/modules/core/rhythm-plant";
import { PlantArt } from "./rhythm-plant";

export type PlantNotice = {
  kind: "complete" | "stop";
  seconds: number;
  previousStage: PlantStage;
  title: string;
  forToday: boolean;
};

export function PlantFeedback({
  notice,
  day,
  anchored,
}: {
  notice: PlantNotice;
  day: PlantDay;
  anchored: boolean;
}) {
  const { kind, seconds, previousStage, title, forToday } = notice;
  const stage = stageForFocus(day);
  const duration =
    seconds < 60 ? `${seconds} 秒` : formatDuration(wholeMinutes(seconds));
  const complete = kind === "complete";
  const allDone = day.todayTotal > 0 && day.todayDone === day.todayTotal;
  const growth =
    stage !== previousStage && stage !== "resting"
      ? {
          sprout: "小盆栽冒芽了",
          growing: "小盆栽长出了新叶",
          blooming: "小盆栽开花了",
        }[stage]
      : "";
  const detail = complete
    ? forToday && allDone
      ? `今天的 ${day.todayTotal} 项都完成了`
      : forToday
        ? `今日已完成 ${day.todayDone} / ${day.todayTotal} 项`
        : title
    : "任务已保留";
  return (
    <div
      role="status"
      aria-atomic="true"
      className="plant-feedback"
      data-anchored={anchored || undefined}
    >
      <span className="feedback-pot" aria-hidden="true">
        <PlantArt className="feedback-plant" stage={stage} />
      </span>
      <div>
        <strong>
          {complete ? "任务已完成" : "专注已结束"}
          {seconds > 0 && ` · ${complete ? "专注 " : ""}${duration}`}
        </strong>
        <span>
          {growth && `${growth} · `}
          {detail}
        </span>
      </div>
    </div>
  );
}
