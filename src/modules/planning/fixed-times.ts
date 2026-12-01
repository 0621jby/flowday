import type { AppState, FixedTime } from "../core/model";

export function fixedTimeOccurs(block: FixedTime, day: string) {
  const rule = block.repeat;
  if (!rule) return day === block.date;
  if (rule.kind === "dates") return rule.dates.includes(day);
  if (day < block.date || (rule.until && day > rule.until)) return false;
  return rule.weekdays.includes(new Date(`${day}T00:00:00Z`).getUTCDay());
}

export function fixedTimesForDay(state: AppState, day: string) {
  return (state.fixedTimes ?? []).filter((block) =>
    fixedTimeOccurs(block, day),
  );
}
