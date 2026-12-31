"use client";
import { useEffect, useMemo, useRef } from "react";
import {
  ArrowRight,
  CalendarDays,
  ChartNoAxesCombined,
  Check,
  ClipboardList,
  HandHelping,
  LoaderCircle,
  MessagesSquare,
  SquarePen,
  Target,
  X,
} from "lucide-react";
import { localDate } from "@/modules/core/model";
import type { CloudAccess } from "@/modules/cloud/client";
import {
  coachGuide,
  coachModes,
  guideCopy,
  type CoachMode,
} from "@/modules/coach/guidance";
import { isPending } from "@/modules/core/execution";
import { goalStatus } from "@/modules/core/goals";
import {
  hasActiveOccurrence,
  withOccurrences,
} from "@/modules/core/recurrence";
import { orderTasks } from "@/modules/core/task-order";
import { CoachChat } from "./coach/chat";
import { Result } from "./coach/result";
import { useCoach, type CoachProps } from "./coach/use-coach";
import "./ai-coach.css";

const modes = {
  ask: { label: "问教练", icon: MessagesSquare },
  capture: { label: "整理清单", icon: ClipboardList },
  plan: { label: "调整计划", icon: CalendarDays },
  goal: { label: "目标拆解", icon: Target },
  help: { label: "任务求助", icon: HandHelping },
  profile: { label: "执行画像", icon: ChartNoAxesCombined },
};

function GuidanceOptions({
  mode,
  choices,
  onChange,
}: {
  mode: CoachMode;
  choices: string[];
  onChange: (choices: string[]) => void;
}) {
  const groups = coachGuide[mode];
  const extraCount = groups
    .filter((g) => g.extra)
    .flatMap((g) => g.options)
    .filter(([id]) => choices.includes(id)).length;
  function renderGroup(group: (typeof groups)[number]) {
    return (
      <fieldset className="ai-guide-group" key={group.label}>
        <legend>
          {group.label}
          {group.multiple && <small> · 可多选</small>}
        </legend>
        <div className="ai-guide-options">
          {group.options.map(([id, label]) => {
            const selected = choices.includes(id);
            return (
              <button
                key={id}
                type="button"
                className="ai-guide-option"
                aria-pressed={selected}
                onClick={() => {
                  const others = choices.filter(
                    (key) =>
                      key !== id &&
                      (selected ||
                        group.multiple ||
                        !group.options.some(([option]) => option === key)),
                  );
                  const next = selected ? others : [...others, id];
                  if (!selected && id === "profile-summary")
                    onChange([
                      ...next.filter(
                        (key) =>
                          key !== "profile-month" &&
                          key !== "profile-week" &&
                          key !== "profile-compare",
                      ),
                      "profile-week",
                    ]);
                  else if (!selected && id === "profile-month")
                    onChange(next.filter((key) => key !== "profile-summary"));
                  else onChange(next);
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
      </fieldset>
    );
  }
  return (
    <div className="ai-guide" aria-label="快速描述情况">
      {groups.filter((g) => !g.extra).map(renderGroup)}
      <details key={mode} className="ai-guide-extra">
        <summary>
          更多可选条件{extraCount > 0 && `（已选 ${extraCount} 项）`}
        </summary>
        {groups.filter((g) => g.extra).map(renderGroup)}
        {mode === "plan" && <small>仅计入本次新增或重排的时间块和缓冲。</small>}
      </details>
    </div>
  );
}

type CoachView = "tasks" | "goals" | "plan" | "settings";

export function AiCoachPanel(
  props: CoachProps & {
    access?: CloudAccess | null;
    onVisit?: (view: CoachView) => void;
  },
) {
  const { state, access, onVisit } = props;
  const {
    mode,
    draft,
    edit,
    busy,
    error,
    status,
    success,
    selectedTask,
    answers,
    generate,
    confirm,
    clearAnswers,
    select,
    selectTask,
    selectGoal,
    retry,
    cancel,
    transferToList,
    hasDrafts,
  } = useCoach(props);
  const { text, choices, allowReplan, latestDate, includeReviews, result } =
    draft;
  const today = localDate();
  const tasks = useMemo(() => {
    if (mode !== "help") return [];
    const projected = withOccurrences(state, [today], today);
    return orderTasks(
      projected.tasks.filter(
        (task) => isPending(task) && hasActiveOccurrence(state, task, today),
      ),
      "time",
    );
  }, [state, today, mode]);
  const focused = !!props.taskId || !!props.initialText;
  const titles = useMemo(
    () =>
      new Set(
        [...state.tasks, ...state.goals].map((item) => item.title.trim()),
      ),
    [state.tasks, state.goals],
  );
  const asking = mode === "ask";
  const capturing = mode === "capture";
  const weekly = mode === "profile" && choices.includes("profile-summary");
  const needsWeeklyInput =
    weekly &&
    !state.settings.growth?.shareWithAi &&
    !includeReviews &&
    text.trim().length < 2;
  const activeGoals =
    mode === "goal"
      ? state.goals.filter((g) => goalStatus(g) === "active")
      : [];
  const missingGoal =
    !!draft.targetGoalId &&
    !activeGoals.some((g) => g.id === draft.targetGoalId);
  const canSubmit =
    !!status?.ready &&
    access?.aiEnabled !== false &&
    !busy &&
    !missingGoal &&
    !needsWeeklyInput &&
    (text.trim().length >= 2 || (mode !== "goal" && choices.length > 0)) &&
    (mode !== "help" || tasks.some((task) => task.id === selectedTask));
  const destination =
    mode === "goal" ? "goals" : mode === "plan" ? "plan" : "tasks";
  const editor = useRef<HTMLTextAreaElement>(null);
  const response = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (asking) return;
    if (error) {
      feedback.current?.scrollIntoView({ block: "nearest" });
      return;
    }
    const element = success
      ? feedback.current
      : result
        ? response.current
        : null;
    if (element) {
      element.focus({ preventScroll: true });
      const modal = body.current?.closest(".coach-backdrop .modal");
      if (modal && (result || success)) modal.scrollTop = 0;
      else element.scrollIntoView({ block: "nearest" });
    }
  }, [error, result?.preview, success, asking]);
  function returnToInput() {
    edit({ result: undefined });
    requestAnimationFrame(() => editor.current?.focus());
  }
  function goToList() {
    transferToList?.();
    requestAnimationFrame(() => {
      editor.current?.focus({ preventScroll: true });
      const modal = body.current?.closest(".coach-backdrop .modal");
      if (modal) modal.scrollTop = 0;
    });
  }
  return (
    <section
      className={`ai-coach${focused ? " ai-context" : ""}${asking ? " is-chat" : ""}`}
      aria-label="AI 执行教练"
      data-pwa-update-blocked={busy || hasDrafts ? "" : undefined}
    >
      {!focused && (
        <div className="ai-coach-tabs" role="group" aria-label="教练工具">
          {coachModes.map((key) => {
            const { icon: Icon, label } = modes[key];
            return (
              <button
                type="button"
                key={key}
                disabled={!!busy}
                aria-pressed={mode === key}
                onClick={() => {
                  if (mode === key) return;
                  select(key);
                  const modal = body.current?.closest(".coach-backdrop .modal");
                  if (modal) modal.scrollTop = 0;
                }}
              >
                <Icon size={17} aria-hidden="true" />
                {label}
              </button>
            );
          })}
        </div>
      )}
      <div className="ai-body" ref={body}>
        <div className="ai-coach-heading">
          {(!status?.ready || status.mode === "mock") && (
            <span>
              {!status
                ? "正在检查服务…"
                : status.mode === "mock"
                  ? "Mock 演示 · 未连接真实 AI"
                  : "AI 未配置或不可用"}
            </span>
          )}
          {status && !status.ready && (
            <button type="button" className="text-button" onClick={retry}>
              重新连接
            </button>
          )}
          {access && status?.ready && status.mode !== "mock" && (
            <span title="按 UTC 日期重置">
              今日请求 {access.usedToday} / {access.aiPerDay}
            </span>
          )}
          {asking && answers.length > 0 && (
            <button
              type="button"
              className="text-button chat-reset"
              disabled={!!busy}
              onClick={clearAnswers}
            >
              <SquarePen size={15} />
              新对话
            </button>
          )}
        </div>
        {access?.aiEnabled === false && (
          <p className="ai-error" role="status">
            AI 已关闭。
            {onVisit && (
              <button
                className="text-button"
                onClick={() => onVisit("settings")}
              >
                前往个人设置
              </button>
            )}
          </p>
        )}
        {asking ? (
          <CoachChat
            titles={titles}
            answers={answers}
            current={props.suggestedTask}
            pending={busy === "generate"}
            text={text}
            error={error}
            remote={!!status?.ready && status.mode !== "mock"}
            canSend={canSubmit}
            onEdit={(text) => edit({ text })}
            onSend={generate}
            onCancel={cancel}
            onTransfer={transferToList ? goToList : undefined}
          />
        ) : result ? (
          <div ref={response} tabIndex={-1} className="ai-output">
            <Result
              titles={titles}
              state={state}
              result={result}
              busy={!!busy}
              error={error}
              onBack={returnToInput}
              onEdit={(result) => edit({ result })}
              onConfirm={confirm}
            />
          </div>
        ) : (
          <>
            {success && (
              <div
                className="ai-success"
                tabIndex={-1}
                ref={feedback}
                role="status"
              >
                <Check size={18} />
                <p>建议已确认并保存，可回到任务或计划中查看。</p>
                {onVisit && (mode === "goal" || capturing) && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => onVisit("plan")}
                  >
                    查看日历 <ArrowRight size={14} />
                  </button>
                )}
                {onVisit && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => onVisit(destination)}
                  >
                    {destination === "goals"
                      ? "查看目标"
                      : destination === "plan"
                        ? "查看日历"
                        : "查看任务"}
                    <ArrowRight size={14} />
                  </button>
                )}
              </div>
            )}
            <fieldset className="ai-coach-input" disabled={!!busy}>
              {mode === "help" && (
                <label>
                  针对哪项任务？
                  <select
                    aria-label="AI 求助任务"
                    value={selectedTask}
                    onChange={(event) => selectTask(event.target.value)}
                  >
                    <option value="">
                      {tasks.length ? "选择任务" : "暂无待办任务"}
                    </option>
                    {tasks.map((task) => (
                      <option key={task.id} value={task.id}>
                        {task.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {mode === "goal" && (activeGoals.length > 0 || missingGoal) && (
                <label>
                  行动归属
                  <select
                    value={draft.targetGoalId ?? ""}
                    onChange={(event) => selectGoal(event.target.value)}
                  >
                    <option value="">新建目标</option>
                    {missingGoal && (
                      <option value={draft.targetGoalId} disabled>
                        原目标已结束或删除，请重新选择
                      </option>
                    )}
                    {activeGoals.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="coach-composer">
                <span>
                  {guideCopy[mode].label}
                  {mode !== "goal" && !capturing && "（可选）"}
                </span>
                <textarea
                  ref={editor}
                  aria-label="给 AI 的情况说明"
                  rows={capturing ? 5 : 3}
                  maxLength={1200}
                  value={text}
                  onChange={(event) => edit({ text: event.target.value })}
                  onKeyDown={(event) => {
                    if (
                      (event.ctrlKey || event.metaKey) &&
                      event.key === "Enter" &&
                      !event.nativeEvent.isComposing
                    ) {
                      event.preventDefault();
                      if (canSubmit) void generate();
                    }
                  }}
                  placeholder={guideCopy[mode].placeholder}
                />
                {text.length >= 1000 && <small>{text.length} / 1200</small>}
              </label>
              {capturing && (
                <small>每次最多提取 6 项。可逐项编辑，确认后再加入任务。</small>
              )}
              {!capturing && (
                <>
                  <GuidanceOptions
                    mode={mode}
                    choices={choices}
                    onChange={(choices) => edit({ choices })}
                  />
                  {(mode === "goal" || mode === "plan") && (
                    <label className="coach-date">
                      最晚安排日期（可选）
                      <input
                        aria-label="本次最晚安排日期"
                        type="date"
                        min={today}
                        value={latestDate}
                        onChange={(e) => edit({ latestDate: e.target.value })}
                      />
                    </label>
                  )}
                  {mode === "plan" && (
                    <label className="ai-check">
                      <input
                        type="checkbox"
                        checked={allowReplan}
                        onChange={(e) =>
                          edit({ allowReplan: e.target.checked })
                        }
                      />
                      允许调整已有时间块（锁定、已开始或专注中的除外）
                    </label>
                  )}
                  <label className="ai-check">
                    <input
                      type="checkbox"
                      checked={includeReviews}
                      onChange={(e) =>
                        edit({ includeReviews: e.target.checked })
                      }
                    />
                    {weekly
                      ? "本次允许使用近 7 天内最多 3 篇复盘片段（每篇最多 200 字，不含涂鸦）"
                      : "本次允许使用最近3篇复盘片段（每篇最多200字，不含涂鸦）"}
                  </label>
                  {mode === "profile" &&
                    !state.settings.growth?.shareWithAi && (
                      <small>
                        {needsWeeklyInput
                          ? "请补充本周进展、勾选复盘片段，或在个人设置中开启成长统计分享。"
                          : "成长统计分享已关闭，可在个人设置中开启。"}
                      </small>
                    )}
                </>
              )}
              {status?.ready && status.mode !== "mock" && (
                <small>
                  {capturing
                    ? "模型只接收本次笔记和今天的日期。"
                    : mode === "profile"
                      ? "模型服务会收到你的输入、可用时间及已授权分享的数据。"
                      : "模型服务会收到你的输入、可用时间、相关任务（最多 40 项）、目标（最多 8 个）、排程及已授权分享的数据。"}
                </small>
              )}
              {error && (
                <div ref={feedback} className="ai-error" role="alert">
                  {error}
                </div>
              )}
              <div className="coach-submit">
                <button
                  type="button"
                  className="button primary"
                  title="Ctrl / ⌘ + Enter"
                  disabled={!canSubmit}
                  onClick={generate}
                >
                  {busy ? (
                    <>
                      <LoaderCircle size={16} className="coach-pending" />
                      正在处理…
                    </>
                  ) : capturing ? (
                    "整理并预览"
                  ) : (
                    "生成建议与预览"
                  )}
                </button>
              </div>
            </fieldset>
            {busy === "generate" && (
              <button
                type="button"
                className="text-button coach-cancel"
                onClick={cancel}
              >
                <X size={15} />
                停止等待
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
}
