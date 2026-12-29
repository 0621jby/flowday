import { taskSchema, type AppState, type Task } from "../core/model";
import { CloudError, loadCloud, patchCloud, type Account } from "./client";
import type { DeltaRequest } from "./delta";

export function taskDraftPrefix(account: Account) {
  return `flowday.task-outbox.${account.id}.`;
}

export function readTaskDrafts(storage: Storage, prefix: string): Task[] {
  const drafts: Task[] = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (!key?.startsWith(prefix)) continue;
    try {
      const result = taskSchema.safeParse(
        JSON.parse(storage.getItem(key) ?? "null"),
      );
      if (result.success && key === prefix + result.data.id)
        drafts.push(result.data);
    } catch {
      // An unreadable entry should not prevent other drafts from syncing.
    }
  }
  return drafts.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function withTaskDrafts(state: AppState, drafts: Task[]): AppState {
  if (!drafts.length) return state;
  const existing = new Set(state.tasks.map((task) => task.id));
  return {
    ...state,
    tasks: [...state.tasks, ...drafts.filter((task) => !existing.has(task.id))],
  };
}

// The task ID doubles as the receipt ID, including on reload after a lost reply.
export function taskDraftRequest(base: AppState, task: Task): DeltaRequest {
  return {
    revision: base.revision,
    mutationId: task.id,
    changes: { tasks: { put: [task], remove: [] } },
  };
}

export async function sendTaskDraft(
  account: Account,
  base: AppState,
  task: Task,
  adopt: (latest: AppState) => void,
) {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (base.tasks.some((existing) => existing.id === task.id)) return false;
    try {
      const receipt = await patchCloud(account, taskDraftRequest(base, task));
      const exact =
        receipt.revision === receipt.savedRevision &&
        receipt.savedRevision === base.revision + 1;
      adopt(
        exact
          ? {
              ...base,
              tasks: [...base.tasks, task],
              revision: receipt.revision,
            }
          : await loadCloud(account),
      );
      // The standalone create can be retried on a fresh baseline. Subsequent
      // edits may only follow the exact revision seen by the user.
      return exact && attempt === 0;
    } catch (error) {
      if (!(error instanceof CloudError) || error.status !== 409 || attempt > 0)
        throw error;
      base = await loadCloud(account);
      adopt(base);
    }
  }
  return false;
}
