import { formatDuration } from "@/modules/core/format";

export function DurationText({ minutes }: { minutes: number }) {
  const formatted = formatDuration(minutes);
  const parts = formatted.match(/^(.* 小时) (.* 分钟)$/);
  return parts ? (
    <>
      <span className="duration-unit">{parts[1]}</span>{" "}
      <span className="duration-unit">{parts[2]}</span>
    </>
  ) : (
    <span className="duration-unit">{formatted}</span>
  );
}
