"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type AppState,
  type Task,
  localDate,
  seedState,
  taskSchema,
} from "./model";
import { LocalWorkspaceRepository, STORAGE_KEY } from "./repository";
import { recordPlanChanges } from "./execution";
import { validateExecutionData } from "./execution-validation";
import {
  type Account,
  CloudError,
  loadCloud,
  patchCloud,
  saveCloud,
} from "../cloud/client";
import {
  deltaEnvelope,
  mergeWorkspaceDelta,
  workspaceDelta,
  type DeltaRequest,
} from "../cloud/delta";
import {
  readTaskDrafts,
  sendTaskDraft,
  taskDraftPrefix,
  withTaskDrafts,
} from "../cloud/task-outbox";

export function useWorkspace(account?: Account, keepSampleInMemory = false) {
  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const previousFocus = useRef<HTMLElement | null>(null);
  const uncertain = useRef(false);
  const pendingRef = useRef<DeltaRequest | null>(null);
  const [pending, setPending] = useState<DeltaRequest | null>(null);
  const [calendarDraft, setCalendarDraft] = useState<AppState | null>(null);
  const [calendarSyncing, setCalendarSyncing] = useState(false);
  const calendarView = useRef<AppState | null>(null);
  const calendarOffset = useRef(0);
  const calendarAttempted = useRef(false);
  const calendarWrite = useRef<Promise<boolean> | null>(null);
  const [conflict, setConflict] = useState(false);
  const [online, setOnline] = useState(true);
  const retryAfterReconnect = useRef(true);
  const [syncIssue, setSyncIssue] = useState(false);
  const pendingKey = account ? `flowday.pending.${account.id}` : "";
  const current = useRef<AppState | null>(null);
  const flushingTasks = useRef(false);
  const [taskDrafts, setTaskDrafts] = useState<Task[]>([]);
  const displayedState = useMemo(
    () => state && withTaskDrafts(state, taskDrafts),
    [state, taskDrafts],
  );
  const [taskSyncError, setTaskSyncError] = useState("");
  const draftPrefix = account ? taskDraftPrefix(account) : "";
  const apply = useCallback((next: AppState) => {
    current.current = next;
    setState(next);
  }, []);
  const readDrafts = useCallback(() => {
    if (!draftPrefix) return [];
    return readTaskDrafts(localStorage, draftPrefix);
  }, [draftPrefix]);
  const flushTasks = useCallback(async () => {
    if (
      !account ||
      !current.current ||
      busy.current ||
      pendingRef.current ||
      !navigator.onLine
    )
      return;
    busy.current = true;
    flushingTasks.current = true;
    try {
      const attempted = new Set<string>();
      let failure = "";
      let queued = readDrafts();
      while (navigator.onLine) {
        const task = queued.find((item) => !attempted.has(item.id));
        if (!task) break;
        attempted.add(task.id);
        try {
          await sendTaskDraft(account, current.current, task, apply);
          localStorage.removeItem(draftPrefix + task.id);
        } catch (e) {
          failure =
            e instanceof CloudError
              ? e.message
              : "暂时无法确认云端保存，任务已保留在本机。";
          // Continue past a rejected draft, but stop on connectivity, session or revision errors.
          if (!(e instanceof CloudError) || ![400, 413, 415].includes(e.status))
            break;
        }
        queued = readDrafts();
      }
      if (attempted.size) setTaskDrafts(readDrafts());
      setTaskSyncError(failure);
    } catch {
      setTaskSyncError("无法读取本机的待同步任务，请检查浏览器存储权限。");
    } finally {
      flushingTasks.current = false;
      busy.current = false;
    }
  }, [account, apply, draftPrefix, readDrafts]);
  const queueTask = useCallback(
    (task: Task) => {
      if (!draftPrefix || !current.current) return false;
      try {
        taskSchema.parse(task);
        validateExecutionData(
          withTaskDrafts(current.current, [...readDrafts(), task]),
        );
        localStorage.setItem(draftPrefix + task.id, JSON.stringify(task));
        setTaskDrafts(readDrafts());
        setError("");
        void flushTasks();
        return true;
      } catch (e) {
        setError(
          e instanceof Error && !(e instanceof DOMException)
            ? e.message
            : "无法在本机保留待同步任务。请保留输入并检查浏览器存储。",
        );
        return false;
      }
    },
    [draftPrefix, flushTasks, readDrafts],
  );
  useEffect(() => {
    if (!draftPrefix) return;
    const restore = () => {
      try {
        setTaskDrafts(readDrafts());
      } catch {
        /* No browser storage. */
      }
    };
    const storage = (event: StorageEvent) => {
      // On another tab's save, keep the visible draft until the next cloud pull
      // supplies the record in the authoritative workspace.
      if (event.key?.startsWith(draftPrefix) && event.newValue !== null)
        restore();
    };
    restore();
    window.addEventListener("storage", storage);
    window.addEventListener("online", flushTasks);
    const timer = window.setInterval(flushTasks, 10000);
    return () => {
      window.removeEventListener("storage", storage);
      window.removeEventListener("online", flushTasks);
      window.clearInterval(timer);
    };
  }, [draftPrefix, flushTasks, readDrafts]);
  const remember = useCallback(
    (operation: DeltaRequest | null, requireStorage = false) => {
      try {
        if (pendingKey && operation)
          sessionStorage.setItem(pendingKey, JSON.stringify(operation));
        else if (pendingKey) sessionStorage.removeItem(pendingKey);
      } catch (error) {
        if (requireStorage) throw error;
        /* Keep the pending operation in memory if tab storage is unavailable. */
      }
      pendingRef.current = operation;
      setPending(operation);
    },
    [pendingKey],
  );
  useEffect(() => {
    setOnline(navigator.onLine);
    function status() {
      setOnline(navigator.onLine);
    }
    window.addEventListener("online", status);
    window.addEventListener("offline", status);
    return () => {
      window.removeEventListener("online", status);
      window.removeEventListener("offline", status);
    };
  }, []);
  useEffect(() => {
    if (!saving && previousFocus.current) {
      const element = previousFocus.current;
      const frame = requestAnimationFrame(() => {
        if (element.isConnected) element.focus({ preventScroll: true });
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [saving]);
  useEffect(() => {
    let active = true;
    if (pendingKey) {
      try {
        const operation = deltaEnvelope.safeParse(
          JSON.parse(sessionStorage.getItem(pendingKey) ?? "null"),
        );
        if (operation.success) remember(operation.data);
      } catch {
        /* Ignore unreadable draft metadata. */
      }
    }
    (async () => {
      try {
        const repo = new LocalWorkspaceRepository();
        const next = account
          ? await loadCloud(account)
          : (repo.load() ??
            (keepSampleInMemory ? seedState() : repo.save(seedState(), 0)));
        if (active) {
          apply(next);
          void flushTasks();
        }
      } catch (e) {
        if (active)
          setError(
            e instanceof Error
              ? e.message
              : "数据无法读取。请保留浏览器原始数据，不要清除存储。",
          );
      } finally {
        if (active) setReady(true);
      }
    })();
    const sync = (event: StorageEvent) => {
      if (!account && event.key === STORAGE_KEY) {
        try {
          const next = new LocalWorkspaceRepository().load();
          if (next) apply(next);
          setError(
            next
              ? "其他标签页的更改已同步。"
              : "其他标签页删除了本地数据。请导出当前数据并刷新，避免意外覆盖。",
          );
          if (!next) uncertain.current = true;
        } catch {
          setError("同步失败，请保留草稿后刷新。");
          uncertain.current = true;
        }
      }
    };
    window.addEventListener("storage", sync);
    return () => {
      active = false;
      window.removeEventListener("storage", sync);
    };
  }, [account, apply, flushTasks, keepSampleInMemory, pendingKey, remember]);
  useEffect(() => {
    if (!account) return;
    let active = true,
      running = false,
      lastDay = localDate();
    async function synchronize() {
      if (
        !active ||
        running ||
        busy.current ||
        (current.current && pendingRef.current) ||
        document.hidden ||
        !navigator.onLine
      )
        return;
      const base = current.current;
      running = true;
      try {
        const next = await loadCloud(account!);
        if (active) setSyncIssue(false);
        if (
          active &&
          !busy.current &&
          (!base || !pendingRef.current) &&
          current.current === base &&
          (!base || next.revision >= base.revision)
        ) {
          if (
            !base ||
            next.revision > base.revision ||
            lastDay !== localDate()
          ) {
            lastDay = localDate();
            apply(next);
          }
          try {
            setTaskDrafts(readDrafts());
          } catch {
            /* Keep current draft visibility. */
          }
          if (!base) {
            setError("");
            void flushTasks();
          }
        }
      } catch {
        if (active) setSyncIssue(true);
      } finally {
        running = false;
      }
    }
    window.addEventListener("focus", synchronize);
    window.addEventListener("online", synchronize);
    document.addEventListener("visibilitychange", synchronize);
    const timer = window.setInterval(synchronize, 30000);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", synchronize);
      window.removeEventListener("online", synchronize);
      document.removeEventListener("visibilitychange", synchronize);
    };
  }, [account, apply, draftPrefix, flushTasks, readDrafts]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if ((busy.current && !flushingTasks.current) || pendingRef.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  const refresh = useCallback(async () => {
    if (!account || busy.current || pendingRef.current) return false;
    previousFocus.current = document.activeElement as HTMLElement;
    busy.current = true;
    setSaving(true);
    try {
      apply(await loadCloud(account));
      setSyncIssue(false);
      uncertain.current = false;
      setError("");
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "同步失败，请重试。");
      return false;
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }, [account, apply]);
  const savePending = useCallback(
    async (operation: DeltaRequest, next?: AppState, keepRejected = false) => {
      if (!account) return false;
      remember(operation);
      if (!navigator.onLine) {
        setError("当前离线，更改已暂存，联网后会重试。");
        return false;
      }
      try {
        const receipt = await patchCloud(account, operation);
        const original = current.current;
        const saved =
          original?.revision === operation.revision &&
          receipt.revision === receipt.savedRevision
            ? {
                ...(next ?? mergeWorkspaceDelta(original, operation.changes)),
                revision: receipt.revision,
              }
            : await loadCloud(account);
        apply(saved);
        setSyncIssue(false);
        remember(null);
        setConflict(false);
        setError("");
        return true;
      } catch (error) {
        const clientError = error instanceof CloudError ? error : null;
        setConflict(clientError?.status === 409);
        if (
          !keepRejected &&
          clientError &&
          [400, 403, 413, 415].includes(clientError.status)
        )
          remember(null);
        setError(
          clientError?.message ??
            "连接中断，无法确认保存。更改保留在此标签页，可重新提交同一笔保存。",
        );
        return false;
      }
    },
    [account, apply, remember],
  );
  const flushCalendar = useCallback(() => {
    if (calendarWrite.current) return calendarWrite.current;
    const draft = calendarView.current;
    const request = pendingRef.current;
    if (!draft || !request || busy.current || !navigator.onLine)
      return Promise.resolve(false);
    busy.current = true;
    calendarAttempted.current = true;
    setCalendarSyncing(true);
    const saving = savePending(request, undefined, true)
      .then((saved) => {
        if (saved) {
          const revision = current.current!.revision;
          // Retain calendar undo and editor versions after one batch is acknowledged.
          calendarOffset.current =
            draft.revision +
            Number(revision !== request.revision + 1) -
            revision;
          calendarView.current = null;
          setCalendarDraft(null);
          calendarAttempted.current = false;
        }
        return saved;
      })
      .finally(() => {
        busy.current = false;
        calendarWrite.current = null;
        setCalendarSyncing(false);
      });
    calendarWrite.current = saving;
    return saving;
  }, [savePending]);
  useEffect(() => {
    if (!calendarDraft || !online || calendarAttempted.current) return;
    const timer = window.setTimeout(() => void flushCalendar(), 4000);
    return () => window.clearTimeout(timer);
  }, [calendarDraft, flushCalendar, online]);
  const retry = useCallback(async () => {
    if (calendarView.current) return flushCalendar();
    if (!pendingRef.current || busy.current) return false;
    busy.current = true;
    setSaving(true);
    try {
      return await savePending(pendingRef.current);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }, [flushCalendar, savePending]);
  useEffect(() => {
    if (!account) return;
    if (!online) {
      retryAfterReconnect.current = true;
      return;
    }
    if (
      !retryAfterReconnect.current ||
      !state ||
      saving ||
      calendarSyncing ||
      busy.current
    )
      return;
    // Only retry once on opening a recovered tab or reconnecting. A conflict
    // still requires the existing explicit resolution flow.
    retryAfterReconnect.current = false;
    if (pending && !conflict)
      void retry().then((saved) => {
        if (saved) void flushTasks();
      });
  }, [
    account,
    calendarSyncing,
    conflict,
    flushTasks,
    online,
    pending,
    retry,
    saving,
    state,
  ]);
  const discardPending = useCallback(() => {
    if (busy.current) return;
    if (calendarView.current && current.current) {
      calendarOffset.current =
        calendarView.current.revision + 1 - current.current.revision;
      calendarAttempted.current = false;
      calendarView.current = null;
      setCalendarDraft(null);
    }
    remember(null);
    setConflict(false);
    setError("");
  }, [remember]);
  const hydrate = useCallback(
    (patch: Pick<Partial<AppState>, "tasks" | "reviews">, revision: number) => {
      const source = current.current;
      if (
        !source ||
        source.revision !== revision ||
        busy.current ||
        pendingRef.current
      )
        return false;
      const next = { ...source };
      if (patch.tasks)
        next.tasks = [
          ...new Map(
            [...source.tasks, ...patch.tasks].map((row) => [row.id, row]),
          ).values(),
        ];
      if (patch.reviews)
        next.reviews = [
          ...new Map(
            [...source.reviews, ...patch.reviews].map((row) => [row.date, row]),
          ).values(),
        ];
      apply(next);
      return true;
    },
    [apply],
  );
  const update = useCallback(
    async (
      change: (s: AppState) => AppState,
      options?: { removeGoalsWithTasks?: string[] },
    ) => {
      if (!state || busy.current) {
        setError("正在保存，请稍候再操作。");
        return false;
      }
      if (uncertain.current) {
        setError("上次保存结果尚未确认。请先重新同步，防止重复写入。");
        return false;
      }
      if (pendingRef.current) {
        setError("上一笔保存尚未确认，请先重试或导出待保存变更。");
        return false;
      }
      if (current.current?.revision !== state.revision) {
        setError("数据已更新，请重新操作。");
        return false;
      }
      previousFocus.current = document.activeElement as HTMLElement;
      busy.current = true;
      setSaving(true);
      try {
        const changed = recordPlanChanges(
          state,
          change(structuredClone(state)),
        );
        changed.executionVersion = 1;
        validateExecutionData(changed);
        if (account) {
          const changes = workspaceDelta(state, changed);
          if (options?.removeGoalsWithTasks?.length)
            changes.removeGoalsWithTasks = options.removeGoalsWithTasks;
          if (!Object.values(changes).some((value) => value !== undefined))
            return true;
          return await savePending(
            {
              revision: state.revision,
              mutationId: crypto.randomUUID(),
              changes,
            },
            changed,
          );
        }
        const next = new LocalWorkspaceRepository().save(
          changed,
          state.revision,
        );
        apply(next);
        setError("");
        return true;
      } catch (e) {
        setError(
          e instanceof Error ? e.message : "保存未成功，请保留草稿后重试。",
        );
        return false;
      } finally {
        busy.current = false;
        setSaving(false);
      }
    },
    [state, account, apply, savePending],
  );
  const importLocal = useCallback(
    async (source: AppState) => {
      if (!account || !current.current || busy.current || pendingRef.current)
        throw new Error("请等待当前保存完成。");
      previousFocus.current = document.activeElement as HTMLElement;
      busy.current = true;
      setSaving(true);
      try {
        const result = await saveCloud(
          account,
          { ...source, revision: current.current.revision },
          true,
        );
        apply(await loadCloud(account).catch(() => result.state));
        uncertain.current = false;
        setError("");
        return result;
      } finally {
        busy.current = false;
        setSaving(false);
      }
    },
    [account, apply],
  );
  const calendarState = useMemo(() => {
    if (calendarDraft) return calendarDraft;
    if (!state || !calendarOffset.current) return state;
    return { ...state, revision: state.revision + calendarOffset.current };
  }, [calendarDraft, state]);
  const updateCalendar = useCallback(
    async (change: (s: AppState) => AppState) => {
      if (!account) return update(change);
      if (calendarWrite.current) await calendarWrite.current;
      const base = current.current;
      const draft = calendarView.current;
      if (
        !base ||
        busy.current ||
        uncertain.current ||
        (pendingRef.current && (!draft || calendarAttempted.current))
      ) {
        setError("请先处理待同步的更改，再继续安排。");
        return false;
      }
      try {
        const previous = draft ?? {
          ...base,
          revision: base.revision + calendarOffset.current,
        };
        if (previous.revision !== calendarState?.revision)
          throw new Error("日历已更新，请重新确认这段时间。");
        const next = recordPlanChanges(
          previous,
          change(structuredClone(previous)),
        );
        next.executionVersion = 1;
        validateExecutionData(next);
        const changes = workspaceDelta(base, next);
        if (!Object.values(changes).some((value) => value !== undefined)) {
          // An edit and its undo may cancel before the upload starts.
          if (draft) {
            calendarOffset.current = previous.revision + 1 - base.revision;
            remember(null);
            calendarView.current = null;
            setCalendarDraft(null);
          }
          return true;
        }
        remember(
          { revision: base.revision, mutationId: crypto.randomUUID(), changes },
          true,
        );
        const visible = { ...next, revision: previous.revision + 1 };
        calendarView.current = visible;
        setCalendarDraft(visible);
        setError("");
        return true;
      } catch (problem) {
        setError(
          problem instanceof DOMException
            ? "本机无法暂存本次安排，请检查浏览器存储后重试。"
            : problem instanceof Error
              ? problem.message
              : "保存未成功，请重试。",
        );
        return false;
      }
    },
    [account, calendarState, remember, update],
  );
  return {
    state: displayedState,
    calendarState,
    calendarDraft: !!calendarDraft,
    calendarSyncing,
    updateCalendar,
    taskDrafts,
    taskSyncError,
    queueTask,
    flushTasks,
    update,
    error,
    setError,
    ready,
    saving,
    refresh,
    importLocal,
    pending,
    conflict,
    online,
    syncIssue,
    retry,
    discardPending,
    hydrate,
  };
}
