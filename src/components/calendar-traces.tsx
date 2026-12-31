import { useState } from "react";
import { Check, History } from "lucide-react";
import type { Task } from "@/modules/core/model";
import {
  recordLabel,
  type CalendarTrace,
} from "@/modules/core/calendar-records";
import { clockTime } from "@/modules/planning/scheduler";
import { Modal } from "./workspace/dialog";
import { TaskPhoto } from "./workspace/task-photos";

type Interval = { start: number; end: number };
export function overlapsAny(interval: Interval, others: Interval[]) {
  return others.some(
    (slot) => slot.start < interval.end && slot.end > interval.start,
  );
}

// Records don't block other plans. Stack intersecting records and share the
// lane with any live reservation, preserving its drag and resize targets.
export function CalendarTraces({
  traces,
  occupied,
  openSlots,
  pos,
  tasks,
  onOpen,
}: {
  traces: CalendarTrace[];
  occupied: Interval[];
  openSlots?: Interval[];
  pos: (minute: number) => number;
  tasks: Map<string, Task> | undefined;
  onOpen: (task: Task) => void;
}) {
  const [opened, setOpened] = useState<string>();
  const groups: { start: number; end: number; slots: CalendarTrace[] }[] = [];
  for (const slot of [...traces].sort((a, b) => a.start - b.start)) {
    const previous = groups.at(-1);
    if (
      previous &&
      pos(slot.start) < Math.max(pos(previous.end), pos(previous.start) + 22)
    ) {
      previous.slots.push(slot);
      previous.end = Math.max(previous.end, slot.end);
    } else groups.push({ start: slot.start, end: slot.end, slots: [slot] });
  }
  return groups.map((group) => {
    const first = group.slots[0],
      task = tasks?.get(first.taskId);
    if (!task) return null;
    const count = group.slots.length;
    const status = recordLabel(task, first);
    const complete = status === "已完成";
    const label = clockTime(first.start) + "–" + clockTime(first.end);
    const height = Math.max(22, pos(group.end) - pos(group.start));
    const shared = overlapsAny(group, occupied);
    const title =
      count > 1
        ? label + " 等 " + count + " 条日程记录"
        : task.title + "，" + label + "，" + status;
    return (
      <div
        key={first.id}
        className="calendar-trace"
        style={{ top: pos(group.start), height }}
        data-shared={shared || undefined}
        data-available={
          (!shared && openSlots && overlapsAny(group, openSlots)) || undefined
        }
        data-short={height < 42 || undefined}
        data-complete={complete || undefined}
      >
        <button
          type="button"
          aria-label={title}
          title={title}
          onClick={() => (count > 1 ? setOpened(first.id) : onOpen(task))}
        >
          <strong>
            {complete ? <Check size={13} /> : <History size={12} />}
            <span>{task.title}</span>
            {count > 1 && <b>+{count - 1}</b>}
          </strong>
          <small>
            {label} · {status}
          </small>
        </button>
        {count === 1 && <TaskPhoto task={task} calendar />}
        {opened === first.id && count > 1 && (
          <Modal portal title="日程记录" onClose={() => setOpened(undefined)}>
            {group.slots.map((slot) => {
              const item = tasks?.get(slot.taskId);
              if (!item) return null;
              return (
                <button
                  key={slot.id}
                  type="button"
                  className="trace-detail"
                  onClick={() => {
                    setOpened(undefined);
                    onOpen(item);
                  }}
                >
                  <strong>{item.title}</strong>
                  <span>
                    {clockTime(slot.start)}–{clockTime(slot.end)} ·{" "}
                    {recordLabel(item, slot)}
                  </span>
                </button>
              );
            })}
          </Modal>
        )}
      </div>
    );
  });
}
