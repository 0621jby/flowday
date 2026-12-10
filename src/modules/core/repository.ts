import { seedState, stateSchema, type AppState } from "./model";
export const STORAGE_KEY = "flowday.workspace.v1";

export function isUntouchedSample(state: AppState) {
  const first = state.tasks[0];
  if (state.revision !== 1 || !first) return false;
  const created = new Date(first.createdAt);
  if (!Number.isFinite(created.getTime())) return false;
  const initial = seedState(created);
  // An older version saved this exact starter state on load. Its day was local to that browser.
  initial.tasks.forEach((task) => {
    task.date = first.date;
  });
  return (
    JSON.stringify(stateSchema.parse(state)) ===
    JSON.stringify(stateSchema.parse({ ...initial, revision: 1 }))
  );
}

export class LocalWorkspaceRepository {
  load() {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return stateSchema.parse(JSON.parse(raw));
  }
  loadUserData() {
    const state = this.load();
    return state && !isUntouchedSample(state) ? state : null;
  }
  save(state: AppState, expectedRevision: number) {
    const current = this.load();
    if (current && current.revision !== expectedRevision)
      throw new Error("其他标签页更新了数据，请刷新后重试。");
    const next = stateSchema.parse({
      ...state,
      revision: expectedRevision + 1,
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    return next;
  }
}
