export function wholeMinutes(seconds: number) {
  return Math.floor(seconds / 60);
}

export function formatDuration(minutes: number) {
  const hours = wholeMinutes(minutes);
  const remainder = minutes % 60;
  if (!hours) return `${minutes} 分钟`;
  return `${hours} 小时${remainder ? ` ${remainder} 分钟` : ""}`;
}

export function formatTimer(seconds: number) {
  return `${String(wholeMinutes(seconds)).padStart(2, "0")}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}
