import { z } from "zod";
import { uid, type AppState } from "../core/model";
import {
  deltaEnvelope,
  mergeWorkspaceDelta,
  workspaceDelta,
  type DeltaRequest,
} from "./delta";

// Only one request may be in flight. Edits made while waiting are a single
// delta against the exact result of that request, never against a newer pull.
const batchSchema = z
  .strictObject({
    kind: z.enum(["calendar", "action"]),
    first: deltaEnvelope,
    following: deltaEnvelope.optional(),
  })
  .refine(
    ({ first, following }) =>
      !following ||
      (following.revision === first.revision + 1 &&
        following.mutationId !== first.mutationId),
  );

// Ordinary saves and drafts left by older clients use the original envelope.
export const pendingSchema = z.union([deltaEnvelope, batchSchema]);
export type SaveBatch = z.infer<typeof batchSchema>;
export type PendingSave = z.infer<typeof pendingSchema>;

// These actions only append history and never edit a journal entry. In
// particular, do not deep-copy every drawing for each tap or calendar drop.
export function copyForAction(state: AppState): AppState {
  const editable = structuredClone({
    ...state,
    reviews: [],
    events: [],
    executionLog: undefined,
  });
  return {
    ...editable,
    reviews: state.reviews,
    events: state.events.slice(),
    executionLog: state.executionLog?.slice(),
  };
}

export function previewBatch(base: AppState, batch: SaveBatch) {
  if (base.revision !== batch.first.revision) return base;
  const first = mergeWorkspaceDelta(base, batch.first.changes);
  return batch.following
    ? mergeWorkspaceDelta(first, batch.following.changes)
    : first;
}

export function stageBatch(
  base: AppState,
  next: AppState,
  kind: SaveBatch["kind"],
  sent?: DeltaRequest,
): SaveBatch | null {
  if (sent && sent.revision !== base.revision)
    throw new Error("数据已更新，请先核对同步状态。");
  const before = sent ? mergeWorkspaceDelta(base, sent.changes) : base;
  const changes = workspaceDelta(before, next);
  if (!Object.values(changes).some((value) => value !== undefined))
    return sent ? { kind, first: sent } : null;
  const request = {
    revision: base.revision + Number(!!sent),
    mutationId: uid(),
    changes,
  };
  // A draft must be readable on reload before a form can be dismissed.
  if (!deltaEnvelope.safeParse(request).success)
    throw new Error("更改内容未通过校验，请检查后重试。");
  return sent
    ? { kind, first: sent, following: request }
    : { kind, first: request };
}
