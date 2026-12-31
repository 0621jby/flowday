import { Check, ChevronRight, Clock3, LockKeyhole, Plus } from "lucide-react";
import { blockKey, type AppState, type Task } from "@/modules/core/model";
import { orderTasks } from "@/modules/core/task-order";
import { clockTime } from "@/modules/planning/scheduler";
import { fixedTimesForDay } from "@/modules/planning/fixed-times";
import { parseDay } from "@/modules/planning/calendar";
import type { CalendarProps } from "./planning-calendar";
import { TaskPhoto } from "./workspace/task-photos";
import {
  recordLabel,
  type CalendarTrace,
} from "@/modules/core/calendar-records";
import { completedOn } from "./calendar-completed";

type Block = AppState["blocks"][number];
export function MobileAgenda({
  date,
  tasks,
  blocks,
  traces,
  fixed,
  currentMinute,
  onAdd,
  onEditTask,
  onEditBlock,
}: {
  date: string;
  tasks?: Map<string, Task>;
  blocks: Block[];
  traces: CalendarTrace[];
  fixed: ReturnType<typeof fixedTimesForDay>;
  currentMinute: number | null;
  onAdd: CalendarProps["onAdd"];
  onEditTask: CalendarProps["onEditTask"];
  onEditBlock: (block: Block) => void;
}) {
  const occupied = [...fixed, ...blocks, ...traces].sort(
    (a, b) => a.start - b.start,
  );
  const scheduled = new Set(
    [...blocks, ...traces].map((block) => block.taskId),
  );
  const dayTasks = Array.from(tasks?.values() ?? []);
  const todo = orderTasks(
    dayTasks.filter(
      (task) => task.status !== "done" && !scheduled.has(task.id),
    ),
  );
  const done = dayTasks.filter(
    (task) => completedOn(task, date) && !scheduled.has(task.id),
  );
  return (
    <section className="mobile-agenda panel" aria-label="当天日程">
      <header>
        <h2>
          {parseDay(date).toLocaleDateString("zh-CN", {
            month: "long",
            day: "numeric",
            weekday: "short",
          })}
        </h2>
        <button
          type="button"
          className="text-button"
          onClick={() => onAdd(date)}
        >
          <Plus size={16} />
          新建任务
        </button>
      </header>
      {occupied.length > 0 && (
        <ol className="agenda-clock">
          {occupied.map((entry) => {
            const ongoing =
              !("record" in entry) &&
              currentMinute !== null &&
              entry.start <= currentMinute &&
              entry.end > currentMinute;
            const task =
              "taskId" in entry ? tasks?.get(entry.taskId) : undefined;
            return (
              <li
                key={"taskId" in entry ? blockKey(entry) : entry.id}
                aria-current={ongoing ? "time" : undefined}
              >
                <span className="agenda-time">
                  <time>{clockTime(entry.start)}</time>
                  <time>{clockTime(entry.end)}</time>
                </span>
                {"taskId" in entry ? (
                  <div className="agenda-photo-row">
                    <button
                      type="button"
                      className={`agenda-block ${task?.priority ?? ""}`}
                      data-record={"record" in entry || undefined}
                      onClick={() =>
                        "record" in entry && task
                          ? onEditTask(task)
                          : onEditBlock(entry)
                      }
                    >
                      <span>{task?.title ?? "已预约任务"}</span>
                      {"record" in entry && task && (
                        <small>{recordLabel(task, entry)}</small>
                      )}
                      {!("record" in entry) && entry.locked && (
                        <LockKeyhole aria-label="已锁定" size={14} />
                      )}
                      <ChevronRight size={15} />
                    </button>
                    {task && <TaskPhoto task={task} calendar />}
                  </div>
                ) : (
                  <div className="agenda-block fixed">
                    <Clock3 size={14} />
                    <span>{entry.title}</span>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {!occupied.length && !dayTasks.length && (
        <p className="agenda-empty">这一天还没有安排</p>
      )}
      {todo.length > 0 && (
        <section>
          <h3>未定时间 · {todo.length}</h3>
          {todo.map((task) => (
            <div className="agenda-photo-row" key={task.id}>
              <button
                type="button"
                className="agenda-task"
                onClick={() => onEditTask(task)}
              >
                <i
                  className={`dot ${task.priority === "high" ? "orange" : task.priority === "medium" ? "blue" : "green"}`}
                />
                <span>{task.title}</span>
                <small>{task.minutes} 分钟</small>
                <ChevronRight size={15} />
              </button>
              <TaskPhoto task={task} calendar />
            </div>
          ))}
        </section>
      )}
      {done.length > 0 && (
        <section aria-label="当天已完成">
          <h3>当天已完成（{done.length} 项）</h3>
          {done.map((task) => (
            <div className="agenda-photo-row" key={task.id}>
              <button
                type="button"
                className="agenda-task done"
                onClick={() => onEditTask(task)}
              >
                <Check size={15} />
                <span>{task.title}</span>
              </button>
              <TaskPhoto task={task} calendar />
            </div>
          ))}
        </section>
      )}
    </section>
  );
}
