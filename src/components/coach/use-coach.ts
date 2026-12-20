import { useEffect, useRef, useState, type RefObject } from "react";
import {
  localDate,
  type AppState,
  type Task,
  type Goal,
} from "@/modules/core/model";
import {
  readResponse,
  type Account,
  type UpdateWorkspace,
} from "@/modules/cloud/client";
import { deltaSchema, mergeWorkspaceDelta } from "@/modules/cloud/delta";
import {
  chatAnswerLimit,
  chatContextTurns,
  proposalSchema,
  type CoachInput,
} from "@/modules/coach/schema";
import type { CoachMode } from "@/modules/coach/guidance";
import {
  calendarDrafts,
  confirmedAppointments,
  captureRows,
  type Appointments,
  type EditableRow,
} from "@/modules/coach/preview";
import { adviceText, type Preview } from "./advice";

export type CoachProps = {
  state: AppState;
  update: UpdateWorkspace;
  account?: Account;
  initialMode?: CoachMode;
  initialText?: string;
  taskId?: string | null;
  goalId?: string | null;
  suggestedTask?: Pick<Task, "id" | "title" | "minutes">;
  memory?: RefObject<CoachMemory | null>;
  onApplied?: () => void;
};
export type CoachResult = {
  preview: Preview;
  rows: EditableRow[];
  appointments: Appointments;
};
type CoachDraft = {
  text: string;
  targetGoalId?: string;
  result?: CoachResult;
  choices: string[];
  allowReplan: boolean;
  latestDate: string;
  includeReviews: boolean;
};

// Only the global coach keeps a conversation when returning from the calendar.
// This ref belongs to the mounted workspace. No notes or answers go in storage.
export type CoachMemory = {
  accountId?: string;
  date: string;
  mode: CoachMode;
  drafts: Record<CoachMode, CoachDraft>;
  answers: Preview[];
  selectedTask: string;
};

function goalPrompt(goal?: Goal) {
  return goal
    ? [goal.title, goal.description].filter(Boolean).join("。").slice(0, 1200)
    : "";
}

function starterDraft(mode: CoachMode, text = ""): CoachDraft {
  return {
    text,
    allowReplan: false,
    latestDate: "",
    includeReviews: false,
    choices: text
      ? []
      : mode === "plan"
        ? ["plan-today"]
        : mode === "profile"
          ? ["profile-progress"]
          : [],
  };
}

type Status = { mode: string; model?: string; ready: boolean };

function errorMessage(error: unknown) {
  if (
    error instanceof DOMException &&
    ["AbortError", "TimeoutError"].includes(error.name)
  )
    return "请求超时，请稍后重试。";
  if (!navigator.onLine || error instanceof TypeError)
    return "暂时连不上教练，请检查网络后重试。";
  return error instanceof Error &&
    error.name !== "ZodError" &&
    error.name !== "SyntaxError"
    ? error.message
    : "建议格式有误，请重试。";
}

export function useCoach({
  state,
  account,
  update,
  initialMode = "ask",
  initialText,
  taskId,
  goalId = null,
  suggestedTask,
  onApplied,
  memory,
}: CoachProps) {
  const [resume] = useState(() => {
    const saved = memory?.current;
    return saved &&
      saved.accountId === account?.id &&
      saved.date === localDate()
      ? saved
      : null;
  });
  const [mode, setMode] = useState(resume?.mode ?? initialMode);
  const goal = state.goals.find((g) => g.id === goalId);
  const [selectedTask, setSelectedTask] = useState(
    taskId ?? resume?.selectedTask ?? suggestedTask?.id ?? "",
  );
  const [drafts, setDrafts] = useState<Record<CoachMode, CoachDraft>>(() => {
    if (resume) return resume.drafts;
    const result: Record<CoachMode, CoachDraft> = {
      ask: starterDraft("ask"),
      capture: starterDraft("capture"),
      goal: {
        ...starterDraft("goal", goalPrompt(goal)),
        targetGoalId: goalId ?? undefined,
      },
      help: starterDraft("help"),
      plan: starterDraft("plan"),
      profile: starterDraft("profile"),
    };
    if (initialText !== undefined)
      result[initialMode] = {
        ...starterDraft(initialMode, initialText),
        targetGoalId: result[initialMode].targetGoalId,
      };
    return result;
  });
  const [answers, setAnswers] = useState<Preview[]>(resume?.answers ?? []);
  const [status, setStatus] = useState<Status | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState<"generate" | "confirm" | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const lock = useRef(false);
  const active = useRef(true);
  const generation = useRef<AbortController | null>(null);
  const draft = drafts[mode];
  const { text, choices, allowReplan, latestDate, includeReviews, result } =
    draft;
  const previous = answers.at(-1)?.proposal;

  useEffect(() => {
    if (!memory) return;
    const savedDrafts = { ...drafts };
    for (const key of Object.keys(savedDrafts) as CoachMode[]) {
      // Reopening a draft must not opt into sharing or moving events again.
      savedDrafts[key] = {
        ...savedDrafts[key],
        includeReviews: false,
        allowReplan: false,
      };
    }
    memory.current = {
      accountId: account?.id,
      date: localDate(),
      mode,
      drafts: savedDrafts,
      answers,
      selectedTask,
    };
  }, [memory, account?.id, mode, drafts, answers, selectedTask]);

  useEffect(() => {
    active.current = true;
    const controller = new AbortController();
    fetch("/api/coach", {
      cache: "no-store",
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
    })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const data = await r.json();
        if (!controller.signal.aborted) setStatus(data);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setStatus({ mode: "unavailable", ready: false });
      });
    return () => {
      active.current = false;
      controller.abort();
      generation.current?.abort();
    };
  }, [attempt]);

  function clearFeedback() {
    setSuccess(false);
    setError("");
  }
  function edit(patch: Partial<CoachDraft>) {
    setDrafts((current) => ({
      ...current,
      [mode]: { ...current[mode], ...patch },
    }));
    clearFeedback();
  }
  function transferToList() {
    if (!previous || drafts.capture.result || drafts.capture.text.trim())
      return;
    setDrafts((current) => ({
      ...current,
      capture: starterDraft("capture", previous.advice.recommendation),
    }));
    setMode("capture");
    clearFeedback();
  }
  function selectGoal(id: string) {
    const old = state.goals.find((item) => item.id === draft.targetGoalId);
    const selected = state.goals.find((item) => item.id === id);
    const useDefault = !draft.text.trim() || draft.text === goalPrompt(old);
    edit({
      targetGoalId: selected?.id,
      text: useDefault ? goalPrompt(selected) : draft.text,
    });
  }
  async function post(
    path: string,
    body: unknown,
    controller?: AbortController,
  ) {
    const timeout = AbortSignal.timeout(45000);
    const response = await fetch(path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(account ? { "x-flowday-account": account.id } : {}),
      },
      body: JSON.stringify(body),
      signal: controller
        ? AbortSignal.any([timeout, controller.signal])
        : timeout,
    });
    if (account) return readResponse(account, response, "AI 服务暂不可用。");
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "AI 服务暂不可用。");
    return data;
  }

  async function generate() {
    if (lock.current || !status?.ready) return;
    lock.current = true;
    const controller = new AbortController();
    generation.current = controller;
    setBusy("generate");
    clearFeedback();
    try {
      const input: CoachInput = {
        mode,
        text: text.trim(),
        ...(choices.length && { choices: [...choices].sort() }),
        taskId: mode === "help" ? selectedTask : null,
        goalId: mode === "goal" ? (draft.targetGoalId ?? null) : null,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        allowReplan,
        includeReviews,
        ...((mode === "goal" || mode === "plan") && latestDate
          ? { latestDate }
          : {}),
        ...(mode === "ask" && answers.length
          ? {
              history: answers.slice(-chatContextTurns).map(({ proposal }) => ({
                question: proposal.input.text,
                answer: adviceText(proposal.advice).slice(0, chatAnswerLimit),
              })),
            }
          : {}),
      };
      const data = await post(
        "/api/coach",
        { input, ...(!account ? { state } : {}) },
        controller,
      );
      const proposal = proposalSchema.parse(data.proposal);
      if (!active.current || controller.signal.aborted) return;
      if (proposal.input.mode !== mode)
        throw new Error("返回的建议与问题不匹配，请重试。");
      const preview: Preview = { ...data, proposal };
      if (mode === "ask") {
        setAnswers((items) => [...items, preview]);
        edit({ text: "" });
      } else {
        const rows = mode === "capture" ? captureRows(state, proposal) : [];
        edit({
          includeReviews: false,
          allowReplan: false,
          result: {
            preview,
            appointments: calendarDrafts(state, proposal, rows),
            rows,
          },
        });
      }
    } catch (e) {
      if (active.current)
        setError(
          controller.signal.aborted
            ? "已停止等待，未修改任务。已发出的请求可能计入用量。"
            : errorMessage(e),
        );
    } finally {
      generation.current = null;
      lock.current = false;
      if (active.current) setBusy(null);
    }
  }
  async function confirm() {
    if (!result || lock.current) return;
    const { preview, rows, appointments } = result;
    lock.current = true;
    setBusy("confirm");
    clearFeedback();
    try {
      const data = await post("/api/coach/confirm", {
        token: preview.token,
        appointments: confirmedAppointments(
          preview.proposal,
          rows,
          appointments,
        ),
        ...(mode === "capture"
          ? {
              rows: rows
                .filter((row) => row.selected)
                .map(({ index, title, date, minutes, priority }) => ({
                  index,
                  title,
                  date,
                  minutes,
                  priority,
                })),
            }
          : {}),
        ...(!account ? { state } : {}),
      });
      const changes = deltaSchema.parse(data.changes);
      const ok = await update((current) => {
        if (current.revision !== preview.proposal.revision)
          throw new Error("数据已变化，请重新生成建议。");
        return mergeWorkspaceDelta(current, changes);
      });
      if (!ok)
        throw new Error(
          "保存未确认成功。方案仍保留，请检查同步状态，勿重复提交。",
        );
      edit({
        ...starterDraft(mode),
        targetGoalId: undefined,
        result: undefined,
      });
      setSuccess(true);
      onApplied?.();
    } catch (e) {
      if (active.current) setError(errorMessage(e));
    } finally {
      lock.current = false;
      if (active.current) setBusy(null);
    }
  }
  return {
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
    selectGoal,
    transferToList:
      drafts.capture.result || drafts.capture.text.trim()
        ? undefined
        : transferToList,
    hasDrafts: Object.values(drafts).some(
      (item) => item.text.trim() || item.result,
    ),
    clearAnswers: () => {
      setAnswers([]);
      edit({ text: "" });
    },
    select: (next: CoachMode) => {
      setMode(next);
      clearFeedback();
    },
    selectTask: (id: string) => {
      setSelectedTask(id);
      clearFeedback();
    },
    retry: () => {
      setStatus(null);
      setAttempt((i) => i + 1);
    },
    cancel: () => generation.current?.abort(),
  };
}
