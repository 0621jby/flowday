import {
  ChevronLeft,
  ChevronRight,
  GripVertical,
  Plus,
  Search,
} from "lucide-react";
import {
  useState,
  type DragEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import type { AppState } from "@/modules/core/model";
import {
  filterCalendarTaskScope,
  type CalendarTaskOption,
  type CalendarTaskScope,
} from "@/modules/planning/calendar-task-pool";

const scopes = { day: "日", week: "周", all: "全部" } as const;
const priority = { high: "高优先级", medium: "中优先级", low: "低优先级" };

export function CalendarTaskPool({
  available,
  goals,
  date,
  today,
  selectedId,
  selection,
  pageSize,
  onPick,
  onAdd,
  onDragTask,
  onDragEnd,
  onStartMove,
}: {
  available: CalendarTaskOption[];
  goals: AppState["goals"];
  date: string;
  today: string;
  selectedId?: string;
  selection?: ReactNode;
  pageSize: number;
  onPick: (option: CalendarTaskOption) => void;
  onAdd: () => void;
  onDragTask?: (
    event: DragEvent<HTMLButtonElement>,
    option: CalendarTaskOption,
  ) => void;
  onDragEnd?: () => void;
  onStartMove?: (
    event: PointerEvent<HTMLButtonElement>,
    option: CalendarTaskOption,
  ) => void;
}) {
  const [scope, setScope] = useState<CalendarTaskScope>("week");
  const [goalFilter, setGoalFilter] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState({ date, index: 0 });
  const goalIds = new Set(available.map(({ task }) => task.goalId));
  const filteredGoals = goals.filter((goal) => goalIds.has(goal.id));
  const goal = filteredGoals.find((item) => item.id === goalFilter);
  const search = query.trim().toLowerCase();
  const matches = filterCalendarTaskScope(available, scope, date, today).filter(
    ({ task }) =>
      (scope !== "all" || !goal || task.goalId === goal.id) &&
      task.title.toLowerCase().includes(search),
  );
  const lastPage = Math.max(0, Math.ceil(matches.length / pageSize) - 1);
  const currentPage = Math.min(page.date === date ? page.index : 0, lastPage);
  function goTo(index: number) {
    setPage({ date, index });
  }
  return (
    <>
      <h2>待安排任务</h2>
      {selection}
      <div className="task-pool-filters" role="group" aria-label="任务范围">
        {(["day", "week", "all"] as const).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={scope === option}
            onClick={() => {
              setScope(option);
              goTo(0);
            }}
          >
            {scopes[option]}
          </button>
        ))}
      </div>
      {scope === "all" && filteredGoals.length > 0 && (
        <select
          className="task-pool-goal"
          aria-label="按目标筛选任务"
          value={goal?.id ?? ""}
          onChange={(event) => {
            setGoalFilter(event.target.value);
            goTo(0);
          }}
        >
          <option value="">所有目标</option>
          {filteredGoals.map((item) => (
            <option value={item.id} key={item.id}>
              {item.title}
            </option>
          ))}
        </select>
      )}
      <label className="task-pool-search">
        <Search size={14} />
        <input
          aria-label="搜索待安排任务"
          placeholder="搜索任务"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            goTo(0);
          }}
        />
      </label>
      <div className="task-pool-list">
        {matches
          .slice(currentPage * pageSize, (currentPage + 1) * pageSize)
          .map((option) => (
            <button
              type="button"
              className={onDragTask ? "calendar-queue-task" : undefined}
              key={option.task.id}
              data-priority={option.task.priority}
              aria-pressed={
                selectedId === undefined
                  ? undefined
                  : selectedId === option.task.id
              }
              draggable={!!onDragTask}
              onPointerDown={
                onStartMove && ((event) => onStartMove(event, option))
              }
              onDragStart={onDragTask && ((event) => onDragTask(event, option))}
              onDragEnd={onDragEnd}
              onClick={() => onPick(option)}
            >
              {onDragTask && <GripVertical size={14} aria-hidden="true" />}
              <div>
                <strong>{option.task.title}</strong>
                <small>
                  {option.task.execution?.occurrence && (
                    <span>{option.task.date.slice(5)} · </span>
                  )}
                  <span>{priority[option.task.priority]} · </span>
                  <span>
                    {option.toMove ? "重排" : "剩"} {option.minutes} 分
                  </span>
                </small>
              </div>
              {onStartMove && <GripVertical size={14} aria-hidden="true" />}
            </button>
          ))}
        {!matches.length && <p>暂无待安排任务</p>}
      </div>
      {lastPage > 0 && (
        <div className="task-pool-page">
          <button
            type="button"
            aria-label="上一组任务"
            disabled={currentPage === 0}
            onClick={() => goTo(currentPage - 1)}
          >
            <ChevronLeft size={15} />
          </button>
          <span>
            {currentPage + 1}/{lastPage + 1}
          </span>
          <button
            type="button"
            aria-label="下一组任务"
            disabled={currentPage === lastPage}
            onClick={() => goTo(currentPage + 1)}
          >
            <ChevronRight size={15} />
          </button>
        </div>
      )}
      <button
        type="button"
        className="text-button task-pool-add"
        onClick={onAdd}
      >
        <Plus size={14} /> 新建任务
      </button>
    </>
  );
}
