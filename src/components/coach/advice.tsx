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

function highlightTitles(text: string, titles: ReadonlySet<string>) {
  return text
    .split(/(「[^「」\n]+」|“[^“”\n]+”|『[^『』\n]+』|"[^"\n]+")/g)
    .map((part, i) =>
      i % 2 && titles.has(part.slice(1, -1).trim()) ? (
        <mark key={i} className="coach-reference">
          {part}
        </mark>
      ) : (
        part
      ),
    );
}

function Answer({
  advice,
  titles,
  compact,
}: {
  advice: CoachAdvice;
  titles: ReadonlySet<string>;
  compact: boolean;
}) {
  const { analysis, recommendation, hypotheses } = advice;
  const brief = compact && analysis.length + recommendation.length > 125;
  // Fold only at a complete sentence. Keep questions and cautions outside.
  const split =
    brief && recommendation.length > 96
      ? recommendation.search(/(?<=[。！？])(?=.)|\n(?=.)/u)
      : -1;
  const lead = split > 0 ? recommendation.slice(0, split) : recommendation;
  const reasons = hypotheses.length > 0 && (
    <>
      {(!compact || brief) && <h4>可能原因</h4>}
      <ul>
        {hypotheses.map((s, i) => (
          <li key={i}>{highlightTitles(s, titles)}</li>
        ))}
      </ul>
    </>
  );
  const explanation = analysis.trim() !== recommendation.trim() && (
    <p>{highlightTitles(analysis, titles)}</p>
  );
  return (
    <>
      {!brief && explanation}
      <p className={compact ? "coach-next" : undefined}>
        {highlightTitles(lead, titles)}
      </p>
      {compact && ((brief && explanation) || split > 0 || reasons) ? (
        <details className="coach-explanation">
          <summary>{brief ? "建议详情" : "可能原因"}</summary>
          {split > 0 && (
            <p>
              {highlightTitles(recommendation.slice(split).trimStart(), titles)}
            </p>
          )}
          {brief && explanation}
          {reasons}
        </details>
      ) : (
        reasons
      )}
    </>
  );
}

export function Advice({
  preview,
  titles,
  onTransfer,
}: {
  preview: Preview;
  titles: ReadonlySet<string>;
  onTransfer?: () => void;
}) {
  const { mode, text } = preview.proposal.input;
  const wantsDetail =
    /详细|展开讲|展开说|具体分析|完整分析/.test(text) &&
    !/简短|简洁|简要|精简|不用详细|不要详细/.test(text);
  const advice = preview.proposal.advice;
  const [message, setMessage] = useState("");
  const canCopy = mode === "profile" || mode === "ask";
  const showRecords = mode !== "ask" && mode !== "capture";
  return (
    <div className="coach-response">
      {preview.mode !== "rules" && (
        <Answer
          advice={advice}
          titles={titles}
          compact={mode === "ask" && !wantsDetail}
        />
      )}
      {advice.clarifications.length > 0 && (
        <ul className="ai-questions">
          {advice.clarifications.map((s, i) => (
            <li key={i}>{highlightTitles(s, titles)}</li>
          ))}
        </ul>
      )}
      {advice.cautions.length > 0 && (
        <ul className="muted">
          {advice.cautions.map((s, i) => (
            <li key={i}>{highlightTitles(s, titles)}</li>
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
    </div>
  );
}
