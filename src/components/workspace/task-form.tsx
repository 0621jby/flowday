import { useState, type FormEvent } from "react";
import { Check, Trash2 } from "lucide-react";
import { estimateFor } from "@/modules/core/growth";
import { taskKinds, uid, type AppState, type Task } from "@/modules/core/model";

export function TaskForm({
  task,
  workspace,
  goals,
  date,
  onSave,
  onDelete,
}: {
  task: Task | null;
  workspace: AppState;
  goals: AppState["goals"];
  date: string;
  onSave: (t: Task) => void;
  onDelete?: () => void;
}) {
  const [title, setTitle] = useState(task?.title ?? "");
  const [notes, setNotes] = useState(task?.notes ?? "");
  const [minutes, setMinutes] = useState(task?.minutes ?? 30);
  const [priority, setPriority] = useState<Task["priority"]>(
    task?.priority ?? "medium",
  );
  const [goalId, setGoalId] = useState(task?.goalId ?? "");
  const [taskDate, setTaskDate] = useState(task?.date ?? date);
  const [kind, setKind] = useState<keyof typeof taskKinds | "">(
    task?.execution?.kind ?? "",
  );
  const [dueDate, setDueDate] = useState(task?.execution?.dueDate ?? "");
  const [dependencies, setDependencies] = useState(
    task?.execution?.dependencies ?? [],
  );
  const estimate = kind
    ? estimateFor(workspace, {
        id: task?.id ?? "",
        minutes,
        execution: { kind },
      })
    : null;
  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (!title.trim()) return;
        onSave({
          id: task?.id ?? uid(),
          title: title.trim(),
          notes,
          minutes,
          priority,
          goalId: goalId || null,
          date: taskDate,
          createdAt: task?.createdAt ?? new Date().toISOString(),
          status: task?.status ?? "todo",
          completedAt: task?.completedAt ?? null,
          ...((task?.execution || kind || dueDate || dependencies.length) && {
            execution: {
              ...task?.execution,
              kind: kind || undefined,
              dueDate: dueDate || undefined,
              dependencies,
            },
          }),
        });
      }}
    >
      <label className="field">
        想做什么？
        <input
          required
          maxLength={200}
          placeholder="例如：写下项目的三个核心功能"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label className="field">
        下一步或补充说明
        <textarea
          rows={3}
          maxLength={2000}
          placeholder="写得具体一点，更容易开始。"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </label>
      <div className="form-grid">
        <label className="field">
          预计分钟
          <input
            type="number"
            required
            min={5}
            max={480}
            step={5}
            value={minutes}
            onChange={(e) => setMinutes(Number(e.target.value))}
          />
        </label>
        <label className="field">
          优先级
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as Task["priority"])}
          >
            <option value="high">高优先级</option>
            <option value="medium">中优先级</option>
            <option value="low">低优先级</option>
          </select>
        </label>
        <label className="field">
          安排日期
          <input
            type="date"
            value={taskDate}
            onChange={(e) => setTaskDate(e.target.value)}
          />
        </label>
        <label className="field">
          关联目标
          <select value={goalId} onChange={(e) => setGoalId(e.target.value)}>
            <option value="">独立的小事</option>
            {goals.map((g) => (
              <option key={g.id} value={g.id}>
                {g.title}
              </option>
            ))}
          </select>
        </label>
      </div>
      <details
        className="execution-details"
        open={task?.execution?.dueDate ? true : undefined}
      >
        <summary>任务类型、截止日期与依赖</summary>
        <div className="form-grid">
          <label className="field">
            任务类型
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as typeof kind)}
            >
              <option value="">未分类</option>
              {Object.entries(taskKinds).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            截止日期
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </label>
        </div>
        <fieldset className="execution-dependencies">
          <legend>必须先完成</legend>
          {workspace.tasks
            .filter(
              (t) =>
                t.id !== task?.id &&
                (!t.execution?.abandonedAt || dependencies.includes(t.id)),
            )
            .map((t) => (
              <label key={t.id}>
                <input
                  type="checkbox"
                  checked={dependencies.includes(t.id)}
                  onChange={(e) =>
                    setDependencies(
                      e.target.checked
                        ? [...dependencies, t.id]
                        : dependencies.filter((id) => id !== t.id),
                    )
                  }
                />{" "}
                {t.title}
              </label>
            ))}
        </fieldset>
        {estimate ? (
          <div className="soft-note">
            <span>
              参考 {estimate.samples} 项同类完整计时。建议 {estimate.minutes}{" "}
              分钟，同类任务的典型记录为 {estimate.typicalMinutes} 分钟。
            </span>
            <button
              type="button"
              className="text-button"
              onClick={() => setMinutes(estimate.minutes)}
            >
              采用建议
            </button>
          </div>
        ) : (
          kind && (
            <p className="muted">
              个人估时需要至少 5 项同类完整计时。可在设置管理个性化。
            </p>
          )
        )}
      </details>
      <div className="form-footer">
        {onDelete ? (
          <button
            type="button"
            className="text-button delete-text"
            onClick={onDelete}
          >
            <Trash2 size={15} />
            删除任务
          </button>
        ) : (
          <span className="muted">先记录下来，不必一次想清楚。</span>
        )}
        <button className="button primary" type="submit">
          <Check size={16} />
          {task ? "保存修改" : "添加任务"}
        </button>
      </div>
    </form>
  );
}
