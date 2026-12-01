import { taskSchema, type AppState, type Task } from "../core/model";
import { CloudError, loadCloud, patchCloud, type Account } from "./client";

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

export async function sendTaskDraft(
  account: Account,
  base: AppState,
  task: Task,
  adopt: (latest: AppState) => void,
) {
  const changes = { tasks: { put: [task], remove: [] } };
  for (let attempt = 0; attempt < 2; attempt++) {
    // The task ID doubles as the receipt ID. Repeated requests carry identical data.
    if (base.tasks.some((existing) => existing.id === task.id)) return;
    try {
      const receipt = await patchCloud(account, {
        revision: base.revision,
        mutationId: task.id,
        changes,
      });
      adopt(
        receipt.revision === receipt.savedRevision &&
          receipt.savedRevision === base.revision + 1
          ? {
              ...base,
              tasks: [...base.tasks, task],
              revision: receipt.revision,
            }
          : await loadCloud(account),
      );
      return;
    } catch (error) {
      if (!(error instanceof CloudError) || error.status !== 409 || attempt > 0)
        throw error;
      base = await loadCloud(account);
      adopt(base);
    }
  }
}
