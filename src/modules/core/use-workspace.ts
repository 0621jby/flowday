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
import { mergeWorkspaceDelta, workspaceDelta } from "../cloud/delta";
import {
  copyForAction,
  pendingSchema,
  previewBatch,
  stageBatch,
  type PendingSave,
  type SaveBatch,
} from "../cloud/save-queue";
import {
  readTaskDrafts,
  sendTaskDraft,
  taskDraftRequest,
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
  const pendingRef = useRef<PendingSave | null>(null);
  const [pending, setPending] = useState<PendingSave | null>(null);
  const batch = pending && "first" in pending ? pending : null;
  const [syncing, setSyncing] = useState(false);
  const [batchFailure, setBatchFailure] = useState<
    "uncertain" | "rejected" | null
  >(null);
  const sentBatch = useRef(false);
  const onConfirmed = useRef<(() => void) | undefined>(undefined);
  const calendarOffset = useRef(0);
  const [conflict, setConflict] = useState(false);
  const [online, setOnline] = useState(true);
  const retryAfterReconnect = useRef(true);
  const [syncIssue, setSyncIssue] = useState(false);
  const pendingKey = account ? `flowday.pending.${account.id}` : "";
  const current = useRef<AppState | null>(null);
  const flushingTasks = useRef(false);
  const [taskDrafts, setTaskDrafts] = useState<Task[]>([]);
  const visible = useMemo(
    () =>
      state && batch && batchFailure !== "rejected"
        ? previewBatch(state, batch)
        : state,
    [state, batch, batchFailure],
  );
  // A draft being uploaded is already in the editable preview. Overlaying
  // the stored copy as well would resurrect it on an immediate delete.
  const waitingDrafts = useMemo(
    () =>
      batch &&
      batchFailure !== "rejected" &&
      state?.revision === batch.first.revision
        ? taskDrafts.filter((task) => task.id !== batch.first.mutationId)
        : taskDrafts,
    [batch, batchFailure, state, taskDrafts],
  );
  const displayedState = useMemo(
    () => visible && withTaskDrafts(visible, waitingDrafts),
    [visible, waitingDrafts],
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
  const remember = useCallback(
    (operation: PendingSave | null, requireStorage = false) => {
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
  const savePending = useCallback(
    async (pendingSave: PendingSave, next?: AppState) => {
      if (!account) return false;
      const background = "first" in pendingSave;
      const operation = background ? pendingSave.first : pendingSave;
      const draft = background
        ? operation.changes.tasks?.put.find(
            (task) => task.id === operation.mutationId,
          )
        : undefined;
      if (!background) remember(operation);
      if (!navigator.onLine) {
        setError("当前离线，更改已暂存，联网后会重试。");
        return false;
      }
      try {
        const original = current.current;
        let saved: AppState;
        let changedElsewhere: boolean;
        if (draft && original && flushingTasks.current) {
          // Keep the existing outbox's one safe retry for a standalone create.
          // Never rebase edits made during that upload over another writer.
          saved = original;
          changedElsewhere = !(await sendTaskDraft(
            account,
            original,
            draft,
            (latest) => {
              saved = latest;
            },
          ));
        } else {
          const receipt = await patchCloud(account, operation);
          const exact =
            receipt.revision === receipt.savedRevision &&
            receipt.savedRevision === operation.revision + 1;
          saved =
            original?.revision === operation.revision && exact
              ? {
                  ...(next ?? mergeWorkspaceDelta(original, operation.changes)),
                  revision: receipt.revision,
                }
              : await loadCloud(account);
          changedElsewhere = !exact || saved.revision !== receipt.savedRevision;
        }
        if (draft) {
          try {
            localStorage.removeItem(draftPrefix + draft.id);
            setTaskDrafts(readDrafts());
          } catch {
            setTaskSyncError("任务已上传，本机草稿暂时无法清理。");
          }
        }
        // Take the tail *after* both awaits. A user can still tap or drag
        // while a request or its reconciliation read is in flight.
        const latest = pendingRef.current;
        const latestBatch =
          background && latest && "first" in latest ? latest : null;
        if (background) {
          // Cloud revisions count batches. Calendar revisions count gestures,
          // so an ACK alone must never invalidate a live drag or its undo.
          if (!changedElsewhere && original?.revision === operation.revision)
            calendarOffset.current--;
          sentBatch.current = false;
          setBatchFailure(null);
        }
        apply(saved);
        setSyncIssue(false);
        if (latestBatch?.following) {
          remember({ kind: latestBatch.kind, first: latestBatch.following });
          if (changedElsewhere) {
            onConfirmed.current = undefined;
            setConflict(true);
            setBatchFailure("rejected");
            setError("云端已有其他更新，后续更改没有覆盖云端。");
            return false;
          }
        } else {
          remember(null);
          const confirm = onConfirmed.current;
          onConfirmed.current = undefined;
          if (background && !changedElsewhere) confirm?.();
        }
        setConflict(false);
        setError("");
        return true;
      } catch (error) {
        const latest = pendingRef.current;
        if (
          draft &&
          flushingTasks.current &&
          latest &&
          "first" in latest &&
          !latest.following
        ) {
          // No dependent edits. Leave the standalone create in its durable
          // outbox so another draft can still be uploaded independently.
          sentBatch.current = false;
          calendarOffset.current++;
          remember(null);
          throw error;
        }
        const clientError = error instanceof CloudError ? error : null;
        const rejected =
          !!clientError && [400, 403, 413, 415].includes(clientError.status);
        setConflict(clientError?.status === 409);
        if (background) {
          const rollback =
            rejected ||
            clientError?.status === 409 ||
            clientError?.status === 401;
          if (rollback) {
            calendarOffset.current++;
            onConfirmed.current = undefined;
          }
          setBatchFailure(rollback ? "rejected" : "uncertain");
        } else if (rejected) remember(null);
        setError(
          clientError?.message ??
            "连接中断，无法确认保存。更改保留在此标签页，可重新提交同一笔保存。",
        );
        return false;
      }
    },
    [account, apply, draftPrefix, readDrafts, remember],
  );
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
      while (navigator.onLine && !pendingRef.current) {
        const task = queued.find((item) => !attempted.has(item.id));
        if (!task) break;
        attempted.add(task.id);
        try {
          if (current.current.tasks.some((row) => row.id === task.id)) {
            localStorage.removeItem(draftPrefix + task.id);
          } else {
            const request: SaveBatch = {
              kind: "action",
              first: taskDraftRequest(current.current, task),
            };
            // This is the first time the offline task enters the calendar.
            // A preview made before reconnect must not drop the new task.
            calendarOffset.current++;
            sentBatch.current = true;
            setSyncing(true);
            remember(request);
            if (!(await savePending(request))) break;
          }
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
      setSyncing(false);
      busy.current = false;
    }
  }, [account, draftPrefix, readDrafts, remember, savePending]);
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
        const operation = pendingSchema.safeParse(
          JSON.parse(sessionStorage.getItem(pendingKey) ?? "null"),
        );
        if (operation.success) {
          // After a reload the first receipt may have been lost. Never change
          // its mutation ID or payload before retrying.
          sentBatch.current = "first" in operation.data;
          remember(operation.data);
        }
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
  const retry = useCallback(async () => {
    const request = pendingRef.current;
    if (!request || busy.current || !navigator.onLine) return false;
    const background = "first" in request;
    busy.current = true;
    if (background) {
      sentBatch.current = true;
      setSyncing(true);
    } else setSaving(true);
    try {
      return await savePending(request);
    } finally {
      busy.current = false;
      if (background) setSyncing(false);
      else setSaving(false);
    }
  }, [savePending]);
  useEffect(() => {
    if (!account || !state) return;
    if (!online) {
      retryAfterReconnect.current = true;
      return;
    }
    if (saving || syncing || busy.current) return;
    const recovered = retryAfterReconnect.current;
    retryAfterReconnect.current = false;
    if (!pending || conflict) return;
    if (recovered || (batch && !sentBatch.current && !batchFailure)) {
      const flush = () =>
        void retry().then((saved) => {
          if (saved && !pendingRef.current) void flushTasks();
        });
      if (recovered || batch?.kind !== "calendar") return flush();
      const timer = window.setTimeout(flush, 1000);
      return () => window.clearTimeout(timer);
    }
  }, [
    account,
    batch,
    batchFailure,
    conflict,
    flushTasks,
    online,
    pending,
    retry,
    saving,
    state,
    syncing,
  ]);
  const discardPending = useCallback(() => {
    if (busy.current) return;
    if (pendingRef.current && "first" in pendingRef.current) {
      calendarOffset.current++;
      sentBatch.current = false;
      onConfirmed.current = undefined;
      setBatchFailure(null);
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
    if (!visible || !calendarOffset.current) return visible;
    return { ...visible, revision: visible.revision + calendarOffset.current };
  }, [visible]);
  const updateFast = useCallback(
    async (
      change: (s: AppState) => AppState,
      confirmed?: () => void,
      kind: SaveBatch["kind"] = "action",
    ) => {
      if (!account) {
        const ok = await update(change);
        if (ok) confirmed?.();
        return ok;
      }
      const base = current.current;
      const pendingNow = pendingRef.current;
      const active = pendingNow && "first" in pendingNow ? pendingNow : null;
      const previous = kind === "calendar" ? calendarState : visible;
      if (
        !base ||
        !previous ||
        uncertain.current ||
        conflict ||
        batchFailure === "rejected" ||
        (!active && (pendingNow || busy.current)) ||
        (active && active.first.revision !== base.revision)
      ) {
        setError("请先处理待同步的更改，再继续操作。");
        return false;
      }
      if (state !== base || pendingNow !== batch) {
        // An input can outrun React's render of our own receipt. Accept only
        // the exact promotion of this view's queue with no intervening edit,
        // rollback, hydration or remote revision. Render the new baseline at
        // the same priority as the click so its delta is immediately visible.
        const ownReceipt =
          batch &&
          state?.revision === batch.first.revision &&
          base.revision === batch.first.revision + 1 &&
          active?.first === batch.following &&
          !active?.following &&
          calendarState?.revision === base.revision + calendarOffset.current;
        if (!ownReceipt) {
          setError("数据已更新，请重新操作。");
          return false;
        }
        setState(base);
      }
      try {
        const next = recordPlanChanges(
          previous,
          change(copyForAction(previous)),
        );
        next.executionVersion = 1;
        validateExecutionData(next);
        const queue = stageBatch(
          base,
          next,
          kind,
          sentBatch.current ? active?.first : undefined,
        );
        // Persist both the exact request and any newer edits in one write
        // before acknowledging the interaction to a form or the calendar.
        remember(queue, true);
        calendarOffset.current++;
        onConfirmed.current = queue ? confirmed : undefined;
        if (!batchFailure) setError("");
        return true;
      } catch (problem) {
        setError(
          problem instanceof DOMException
            ? "本机无法暂存这次更改，请检查浏览器存储后重试。"
            : problem instanceof Error
              ? problem.message
              : "保存未成功，请保留草稿后重试。",
        );
        return false;
      }
    },
    [
      account,
      batch,
      batchFailure,
      calendarState,
      conflict,
      remember,
      state,
      update,
      visible,
    ],
  );
  const updateCalendar = useCallback(
    (change: (s: AppState) => AppState) =>
      updateFast(change, undefined, "calendar"),
    [updateFast],
  );
  return {
    state: displayedState,
    calendarState,
    batch,
    batchFailure,
    syncing,
    updateFast,
    updateCalendar,
    taskDrafts: waitingDrafts,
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
