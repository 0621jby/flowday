import { localDate, type AppState } from "../core/model";
import { withOccurrences } from "../core/recurrence";
import { dayAvailability } from "../planning/availability";
import { addDays, assertCalendarSlot } from "../planning/calendar";
import { fixedTimesForDay } from "../planning/fixed-times";
import { clockTime } from "../planning/scheduler";
import type { CaptureRow, CoachProposal } from "./schema";

// Preview IDs are stable while editing. The server numbers only the rows
// actually selected when compiling a capture.
export function calendarDrafts(
  state: AppState,
  proposal: CoachProposal,
  rows: EditableRow[],
  now = new Date(),
) {
  const drafts: Appointments = {};
  const tasks =
    proposal.input.mode === "goal"
      ? proposal.advice.stages
          .flatMap((s) => s.tasks)
          .map((task, index) => ({
            ...task,
            index,
            date: addDays(proposal.day, task.dayOffset),
          }))
      : rows
          .filter((row) => row.selected)
          .map((row) => ({
            ...row,
            notes: proposal.advice.steps[row.index].notes,
          }));
  for (const task of tasks) {
    const id = `ai-${proposal.id}-${task.index}`;
    const { date, minutes } = task;
    if (proposal.input.latestDate && date > proposal.input.latestDate) continue;
    const requestedTime = (task.title + " " + task.notes).match(
      /\b([01]?\d|2[0-3])[:：]([0-5]\d)\b/,
    );
    if (requestedTime) {
      const start = Number(requestedTime[1]) * 60 + Number(requestedTime[2]);
      if (start + minutes >= 1440) continue;
      const slot = {
        date,
        start: clockTime(start),
        end: clockTime(start + minutes),
      };
      if (
        !appointmentProblem(
          state,
          { ...drafts, [id]: slot },
          proposal.input.latestDate,
          now,
        )
      )
        drafts[id] = slot;
    } else {
      const slot = suggestAppointment(state, date, minutes, drafts, now);
      if (slot.start) drafts[id] = slot;
    }
  }
  return drafts;
}

export function confirmedAppointments(
  proposal: CoachProposal,
  rows: EditableRow[],
  drafts: Appointments,
) {
  if (proposal.input.mode !== "capture") return appointmentList(drafts);
  const selected: Appointments = {};
  rows
    .filter((row) => row.selected)
    .forEach((row, i) => {
      const slot = drafts[`ai-${proposal.id}-${row.index}`];
      if (slot) selected[`ai-${proposal.id}-${i}`] = slot;
    });
  return appointmentList(selected);
}

export type Appointment = { date: string; start: string; end: string };
export type Appointments = Record<string, Appointment>;
export type EditableRow = CaptureRow & { selected: boolean };

export function clockMinutes(value: string) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return NaN;
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

export function appointmentList(drafts: Appointments) {
  return Object.entries(drafts).map(([taskId, draft]) => ({
    taskId,
    date: draft.date,
    start: clockMinutes(draft.start),
    end: clockMinutes(draft.end),
  }));
}

export function appointmentProblem(
  state: AppState,
  drafts: Appointments,
  latest?: string,
  now = new Date(),
) {
  const blocks = [...state.blocks];
  try {
    for (const block of appointmentList(drafts)) {
      if (!block.date || !Number.isFinite(block.start + block.end))
        return "请补全日历日期和时间。";
      if (latest && block.date > latest) return "预约超出了最晚安排日期。";
      assertCalendarSlot({ ...state, blocks }, block, now);
      blocks.push({ ...block, locked: false });
    }
  } catch (error) {
    return error instanceof Error ? error.message : "请检查日历时间。";
  }
  return "";
}

// Offer the earliest real gap, accounting for the other choices in this preview.
// An empty input leaves the user in control when a full-duration slot won't fit.
export function suggestAppointment(
  state: AppState,
  date: string,
  minutes: number,
  drafts: Appointments,
  now = new Date(),
): Appointment {
  const window = dayAvailability(state, date);
  const reserved = [...state.blocks, ...appointmentList(drafts)].filter(
    (b) => b.date === date && Number.isFinite(b.start + b.end),
  );
  const busy = [...fixedTimesForDay(state, date), ...reserved].sort(
    (a, b) => a.start - b.start,
  );
  const today = localDate(now);
  let start = Math.max(
    window.start,
    date === today
      ? Math.ceil((now.getHours() * 60 + now.getMinutes() + 1) / 5) * 5
      : 0,
  );
  for (const block of busy) {
    if (start + minutes <= block.start) break;
    start = Math.max(start, block.end);
  }
  const end = start + minutes;
  if (
    date < today ||
    end > window.end ||
    end >= 1440 ||
    reserved.reduce((sum, b) => sum + b.end - b.start, 0) + minutes >
      window.capacity
  )
    return { date, start: "", end: "" };
  return { date, start: clockTime(start), end: clockTime(end) };
}

export function duplicateRows(
  state: AppState,
  rows: readonly EditableRow[],
  today: string,
) {
  const key = (item: { title: string; date: string }) =>
    `${item.date}/${item.title.normalize("NFKC").trim().toLowerCase()}`;
  const dates = new Set(rows.map((r) => r.date).filter(Boolean));
  const projected = withOccurrences(state, [...dates], today);
  const seen = new Set(
    projected.tasks
      .filter(
        (t) =>
          dates.has(t.date) &&
          !t.execution?.recurrence &&
          !t.execution?.abandonedAt,
      )
      .map(key),
  );
  return rows.map((row) => {
    const duplicate = seen.has(key(row));
    if (row.selected) seen.add(key(row));
    return duplicate;
  });
}

export function captureRows(
  state: AppState,
  proposal: CoachProposal,
): EditableRow[] {
  const rows = proposal.advice.steps.map(
    ({ title, minutes, dayOffset, priority }, index) => ({
      index,
      title,
      minutes,
      date: addDays(proposal.day, dayOffset),
      priority,
      selected: true,
    }),
  );
  const duplicates = duplicateRows(state, rows, proposal.day);
  return rows.map((row, i) => ({ ...row, selected: !duplicates[i] }));
}
