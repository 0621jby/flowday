import { wholeMinutes } from "./format";

export function derivePlantStage({
  todayDone,
  todayTotal,
  todayFocusMinutes,
  recent7DaysDone,
}: {
  todayDone: number;
  todayTotal: number;
  todayFocusMinutes: number;
  /** Daily completion counts, newest first, starting yesterday. */
  recent7DaysDone: readonly number[];
}) {
  if ((todayTotal > 0 && todayDone >= todayTotal) || todayFocusMinutes >= 90)
    return "blooming";
  if (todayDone > 0 || todayFocusMinutes >= 25) return "growing";
  if (
    todayFocusMinutes === 0 &&
    recent7DaysDone.slice(0, 3).every((count) => count === 0)
  )
    return "resting";
  return "sprout";
}

export type PlantStage = ReturnType<typeof derivePlantStage>;
export type PlantDay = Omit<
  Parameters<typeof derivePlantStage>[0],
  "todayFocusMinutes"
> & {
  recordedSeconds: number;
};

export function stageForFocus(day: PlantDay, elapsed = 0) {
  return derivePlantStage({
    ...day,
    todayFocusMinutes: wholeMinutes(day.recordedSeconds + elapsed),
  });
}
