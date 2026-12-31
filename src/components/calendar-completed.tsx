import { Check, CheckCheck, ChevronDown } from "lucide-react";
import { localDate, type Task } from "@/modules/core/model";
import { TaskPhoto } from "./workspace/task-photos";

export function completedOn(task: Task, day: string) {
  return (
    task.status === "done" &&
    !!task.completedAt &&
    localDate(new Date(task.completedAt)) === day
  );
}

export function CalendarCompleted({
  tasks,
  date,
  onOpen,
}: {
  tasks: Task[];
  date: string;
  onOpen: (task: Task) => void;
}) {
  const completed = tasks.filter((task) => completedOn(task, date));
  if (!completed.length) return null;
  return (
    <section className="panel calendar-completed" aria-label="当天已完成">
      <details
        key={date}
        open={
          completed.length <= 3 &&
          !completed.every((task) =>
            task.execution?.calendarHistory?.some((s) => s.date === date),
          )
        }
      >
        <summary>
          <CheckCheck size={17} />
          当天已完成（{completed.length} 项）
          <ChevronDown size={15} />
        </summary>
        <ul>
          {completed.map((task) => (
            <li key={task.id}>
              <button
                type="button"
                className="text-button"
                onClick={() => onOpen(task)}
              >
                <Check size={14} />
                {task.title}
              </button>
              <TaskPhoto task={task} calendar />
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
