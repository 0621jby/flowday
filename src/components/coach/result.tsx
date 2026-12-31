import { useEffect, useState } from "react";
import { ChevronLeft } from "lucide-react";
import type { AppState } from "@/modules/core/model";
import { appointmentProblem } from "@/modules/coach/preview";
import { addDays } from "@/modules/planning/calendar";
import { Advice } from "./advice";
import { PhotoRetention } from "../workspace/task-photos";
import { CaptureEditor, GoalStages } from "./preview-editor";
import type { CoachResult } from "./use-coach";

export function Result({
  state,
  titles,
  result,
  onEdit,
  onBack,
  onConfirm,
  busy,
  error,
}: {
  state: AppState;
  titles: ReadonlySet<string>;
  result: CoachResult;
  onEdit: (result: CoachResult) => void;
  onBack: () => void;
  onConfirm: () => void;
  busy: boolean;
  error: string;
}) {
  const { preview, rows, appointments } = result;
  const { proposal } = preview;
  const { mode } = proposal.input;
  const [expired, setExpired] = useState(Date.now() >= proposal.expiresAt);
  useEffect(() => {
    const timer = setTimeout(
      () => setExpired(true),
      Math.max(0, proposal.expiresAt - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [proposal.expiresAt]);
  const selected = rows.filter((row) => row.selected);
  const invalidRows = selected.some(
    (row) =>
      !row.title.trim() ||
      !row.date ||
      row.date < proposal.day ||
      row.date > addDays(proposal.day, 60) ||
      !Number.isInteger(row.minutes) ||
      row.minutes < 5 ||
      row.minutes > 240,
  );
  const problem =
    state.revision !== proposal.revision
      ? "数据已变化，请重新生成建议。"
      : expired
        ? "方案已过期，请重新生成。"
        : invalidRows
          ? "请检查勾选的任务。日期限 60 天内，时长为 5–240 分钟。"
          : appointmentProblem(state, appointments, proposal.input.latestDate);
  const deleting = proposal.taskAction?.kind === "delete";
  // Goal tasks and captured notes are already itemized in the editable preview.
  const effects = preview.impact.filter(
    (line) => mode !== "goal" || !line.startsWith("新增："),
  );
  return (
    <div className="ai-preview">
      <button
        type="button"
        className="text-button coach-back"
        disabled={busy}
        onClick={onBack}
      >
        <ChevronLeft size={16} /> 修改要求
      </button>
      <Advice preview={preview} titles={titles} />
      {(preview.mode !== "rules" || proposal.taskAction) && (
        <>
          <h3>预计影响</h3>
          {preview.hasChanges ? (
            <fieldset className="ai-effects" disabled={busy}>
              {mode === "capture" ? (
                <CaptureEditor
                  state={state}
                  proposal={proposal}
                  rows={rows}
                  appointments={appointments}
                  onChange={(rows, appointments) =>
                    onEdit({ ...result, rows, appointments })
                  }
                />
              ) : (
                <>
                  {effects.length > 0 && (
                    <ul>
                      {effects.map((line, i) => (
                        <li key={i}>{line}</li>
                      ))}
                    </ul>
                  )}
                  {proposal.advice.steps.map(
                    (step, i) =>
                      step.notes && (
                        <p key={i}>
                          <strong>{step.title}</strong> · {step.notes}
                        </p>
                      ),
                  )}
                  <GoalStages
                    state={state}
                    proposal={proposal}
                    appointments={appointments}
                    onChange={(appointments) =>
                      onEdit({ ...result, appointments })
                    }
                  />
                </>
              )}
            </fieldset>
          ) : (
            <p>
              {preview.mode === "rules"
                ? "任务已经是这个设置。"
                : "仅提供分析，不修改任务或计划。"}
            </p>
          )}
        </>
      )}
      {preview.hasChanges && (
        <div className="ai-confirm">
          <small>
            {mode === "goal" || mode === "capture"
              ? `确认后加入日历 ${Object.keys(appointments).length} 项。`
              : "确认后保存以上改动。"}
            方案 10 分钟内有效。
          </small>
          {proposal.taskAction?.kind === "delete" && (
            <PhotoRetention taskIds={[proposal.taskAction.taskId]} />
          )}
          {(error || problem) && (
            <p className="ai-error" role="alert">
              {error || problem}
            </p>
          )}
          <div className="coach-actions">
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={onBack}
            >
              返回修改
            </button>
            <button
              type="button"
              className={deleting ? "button danger" : "button primary"}
              disabled={
                busy || !!problem || (mode === "capture" && !selected.length)
              }
              onClick={onConfirm}
            >
              {busy
                ? "正在确认…"
                : deleting
                  ? "确认删除任务"
                  : mode === "capture"
                    ? `添加 ${selected.length} 项任务`
                    : "确认执行此方案"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
