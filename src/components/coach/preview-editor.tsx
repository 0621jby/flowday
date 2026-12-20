import type { AppState } from "@/modules/core/model";
import type { CoachProposal } from "@/modules/coach/schema";
import { addDays } from "@/modules/planning/calendar";
import {
  duplicateRows,
  suggestAppointment,
  type Appointments,
  type EditableRow,
} from "@/modules/coach/preview";

export function CaptureEditor({
  state,
  proposal,
  rows,
  onChange,
}: {
  state: AppState;
  proposal: CoachProposal;
  rows: EditableRow[];
  onChange: (rows: EditableRow[]) => void;
}) {
  const duplicates = duplicateRows(state, rows, proposal.day);
  const update = (index: number, patch: Partial<EditableRow>) =>
    onChange(
      rows.map((row) => (row.index === index ? { ...row, ...patch } : row)),
    );
  return (
    <div className="capture-editor">
      {rows.map(({ index, title, date, minutes, priority, selected }) => (
        <fieldset
          className="capture-row"
          key={index}
          data-selected={selected}
          aria-label={`第 ${index + 1} 项任务`}
        >
          <div className="capture-title">
            <input
              aria-label={`加入任务 ${title}`}
              type="checkbox"
              checked={selected}
              onChange={(e) => update(index, { selected: e.target.checked })}
            />
            <input
              aria-label="任务名称"
              type="text"
              maxLength={200}
              required
              value={title}
              onChange={(e) => update(index, { title: e.target.value })}
            />
          </div>
          {proposal.advice.steps[index].notes && (
            <p>{proposal.advice.steps[index].notes}</p>
          )}
          <div className="capture-fields">
            <label>
              日期
              <input
                type="date"
                value={date}
                required
                min={proposal.day}
                max={addDays(proposal.day, 60)}
                onChange={(e) => update(index, { date: e.target.value })}
              />
            </label>
            <label>
              分钟
              <input
                type="number"
                value={minutes || ""}
                required
                inputMode="numeric"
                min={5}
                max={240}
                onChange={(e) =>
                  update(index, { minutes: Number(e.target.value) })
                }
              />
            </label>
            <label>
              优先级
              <select
                value={priority}
                onChange={(e) =>
                  update(index, {
                    priority: e.target.value as EditableRow["priority"],
                  })
                }
              >
                <option value="high">高</option>
                <option value="medium">中</option>
                <option value="low">低</option>
              </select>
            </label>
          </div>
          {duplicates[index] && (
            <small role="status">
              同一天已有同名任务{selected ? "，确认后会再添加一项" : ""}。
            </small>
          )}
        </fieldset>
      ))}
    </div>
  );
}

export function GoalStages({
  state,
  proposal,
  appointments,
  onChange,
}: {
  state: AppState;
  proposal: CoachProposal;
  appointments: Appointments;
  onChange: (next: Appointments) => void;
}) {
  return proposal.advice.stages.map((stage, i) => (
    <section className="ai-stage" key={i}>
      <h4>
        {i + 1}. {stage.title}
      </h4>
      <ul>
        {stage.tasks.map((task, j) => {
          const index = proposal.advice.stages
            .slice(0, i)
            .reduce((sum, item) => sum + item.tasks.length, j);
          const id = `ai-${proposal.id}-${index}`;
          const draft = appointments[id];
          const date = addDays(proposal.day, task.dayOffset);
          return (
            <li key={id}>
              <strong>{task.title}</strong>
              <small>
                {task.recurrence ? `${date} 起每天` : draft?.date || date} ·
                预计 {task.minutes} 分钟
              </small>
              {task.notes && <p>{task.notes}</p>}
              <label className="ai-check">
                <input
                  type="checkbox"
                  checked={!!draft}
                  onChange={(event) => {
                    const next = { ...appointments };
                    if (event.target.checked)
                      next[id] = suggestAppointment(
                        state,
                        date,
                        task.minutes,
                        appointments,
                      );
                    else delete next[id];
                    onChange(next);
                  }}
                />
                加入日历
              </label>
              {draft && (
                <div className="capture-fields appointment-fields">
                  {(
                    [
                      ["date", "日期"],
                      ["start", "开始时间"],
                      ["end", "结束时间"],
                    ] as const
                  ).map(([field, label]) => (
                    <label key={field}>
                      {label}
                      <input
                        type={field === "date" ? "date" : "time"}
                        value={draft[field]}
                        required
                        min={
                          field === "date"
                            ? task.recurrence
                              ? date
                              : proposal.day
                            : undefined
                        }
                        max={
                          field === "date"
                            ? proposal.input.latestDate
                            : undefined
                        }
                        onChange={(event) =>
                          onChange({
                            ...appointments,
                            [id]: { ...draft, [field]: event.target.value },
                          })
                        }
                      />
                    </label>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  ));
}
