import { Plus, Trash2 } from "lucide-react";
import type { Goal } from "@/modules/core/model";
import {
  goalStatus,
  goalStatusLabels,
  type GoalStatus,
} from "@/modules/core/goals";

export function GoalForm({
  onSave,
  onDelete,
  goal,
}: {
  goal?: Goal;
  onDelete?: () => void;
  onSave: (
    title: string,
    description: string,
    date: string,
    status: GoalStatus,
  ) => void;
}) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const title = String(data.get("title")).trim();
        if (title)
          onSave(
            title,
            String(data.get("description")),
            String(data.get("date")),
            (data.get("status") as GoalStatus | null) ?? "active",
          );
      }}
    >
      <label className="field">
        你想实现什么？
        <input
          name="title"
          defaultValue={goal?.title}
          required
          maxLength={200}
          placeholder="例如：完成我的第一个 Web 项目"
        />
      </label>
      <label className="field">
        什么样的结果，算是完成？
        <textarea
          name="description"
          defaultValue={goal?.description}
          maxLength={1000}
          rows={4}
          placeholder="描述一个可以看得见的结果…"
        />
      </label>
      <label className="field">
        目标日期（可选）
        <input type="date" name="date" defaultValue={goal?.targetDate} />
      </label>
      {goal && (
        <label className="field">
          目标状态
          <select name="status" defaultValue={goalStatus(goal)}>
            {Object.entries(goalStatusLabels).map(([status, label]) => (
              <option key={status} value={status}>
                {label}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="form-footer">
        {onDelete ? (
          <button
            type="button"
            className="text-button delete-text"
            onClick={onDelete}
          >
            <Trash2 size={15} />
            删除目标
          </button>
        ) : null}
        <button className="button primary" type="submit">
          <Plus size={16} />
          {goal ? "保存目标修改" : "创建目标"}
        </button>
      </div>
    </form>
  );
}
