import { useState } from "react";
import { Copy, ListPlus } from "lucide-react";
import type { CoachAdvice, CoachProposal } from "@/modules/coach/schema";
import type { executionProfile } from "@/modules/coach/context";

export type Preview = {
  proposal: CoachProposal;
  token: string;
  impact: string[];
  hasChanges: boolean;
  profile: ReturnType<typeof executionProfile>;
  mode: string;
  model: string | null;
  usage: {
    inputTokens: number | null;
    outputTokens: number | null;
    estimatedCostUsd: number | null;
  };
  cached: boolean;
};

export function adviceText(advice: CoachAdvice) {
  return [
    advice.analysis,
    advice.recommendation,
    ...advice.hypotheses.map((item) => `可能原因：${item}`),
    ...advice.clarifications,
    ...advice.cautions,
  ].join("\n\n");
}

function Usage({ preview }: { preview: Preview }) {
  if (preview.mode === "mock" || preview.mode === "rules") return null;
  return (
    <details>
      <summary>模型用量与费用</summary>
      <small>
        {preview.cached && "复用已有建议 · "}输入{" "}
        {preview.usage.inputTokens ?? "未知"} / 输出{" "}
        {preview.usage.outputTokens ?? "未知"} Token · 估计费用{" "}
        {preview.usage.estimatedCostUsd === null
          ? "未配置单价或服务未返回用量"
          : `$${preview.usage.estimatedCostUsd.toFixed(6)}`}
      </small>
    </details>
  );
}

export function Advice({
  preview,
  onTransfer,
}: {
  preview: Preview;
  onTransfer?: () => void;
}) {
  const { mode } = preview.proposal.input;
  const advice = preview.proposal.advice;
  const [message, setMessage] = useState("");
  const canCopy = mode === "profile" || mode === "ask";
  const showRecords = mode !== "ask" && mode !== "capture";
  return (
    <div className="coach-response">
      {preview.mode !== "rules" && (
        <>
          <p>{advice.analysis}</p>
          <p>{advice.recommendation}</p>
          {advice.hypotheses.length > 0 && (
            <>
              <h4>可能原因</h4>
              <ul>
                {advice.hypotheses.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
      {advice.clarifications.length > 0 && (
        <ul className="ai-questions">
          {advice.clarifications.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ul>
      )}
      {advice.cautions.length > 0 && (
        <ul className="muted">
          {advice.cautions.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ul>
      )}
      {canCopy && (
        <div className="ai-copy">
          <button
            type="button"
            className="text-button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(adviceText(advice));
                setMessage("已复制");
              } catch {
                setMessage("无法访问剪贴板，请选中文字复制。");
              }
            }}
          >
            <Copy size={14} />
            复制建议
          </button>
          {onTransfer && (
            <button type="button" className="text-button" onClick={onTransfer}>
              <ListPlus size={16} />
              用建议整理清单
            </button>
          )}
          {message && <small role="status">{message}</small>}
        </div>
      )}
      {showRecords && preview.mode !== "rules" && (
        <details open={mode === "profile"}>
          <summary>参考记录</summary>
          <p>
            {preview.profile.window} · 已完成 {preview.profile.completedTasks}{" "}
            项任务，记录专注 {preview.profile.recordedFocusMinutes}{" "}
            分钟；有估时对比记录 {preview.profile.comparisonSamples}{" "}
            项；当前过期计划任务 {preview.profile.currentlyOverdueTasks} 项。
          </p>
          {preview.profile.recordedToEstimatedRatio !== null && (
            <p>
              记录片段总时长 / 样本估时：
              {preview.profile.recordedToEstimatedRatio}
              （不是完整实际耗时）
            </p>
          )}
          <ul>
            {preview.profile.limitations.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
        </details>
      )}
      <Usage preview={preview} />
    </div>
  );
}
