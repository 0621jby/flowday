import { expect, it } from "vitest";
import {
  copyForAction,
  pendingSchema,
  previewBatch,
  stageBatch,
} from "../src/modules/cloud/save-queue";
import {
  executionCommand,
  recordPlanChanges,
} from "../src/modules/core/execution";
import { seedState } from "../src/modules/core/model";
import { occurrenceId } from "../src/modules/core/recurrence";

const now = new Date(2030, 0, 8, 9);

it("keeps a desktop preview from mutating confirmed history or a request in flight", () => {
  const base = seedState(now);
  base.executionLog = [];
  const preview = (state: typeof base, taskId: string, start: number) =>
    recordPlanChanges(
      state,
      {
        ...state,
        blocks: [
          ...state.blocks,
          { taskId, date: "2030-01-08", start, end: start + 30 },
        ],
      },
      +now,
    );
  const first = preview(base, "t1", 600);
  const sent = stageBatch(base, first, "calendar")!.first;
  const second = stageBatch(base, preview(first, "t2", 640), "calendar", sent)!;
  expect(base.executionLog).toEqual([]);
  expect(sent.changes.executionLog?.map((row) => row.taskId)).toEqual(["t1"]);
  expect(
    second.following?.changes.executionLog?.map((row) => row.taskId),
  ).toEqual(["t2"]);
});

it("rejects an invalid edit before it can replace a recoverable draft", () => {
  const base = seedState(now);
  const invalid = copyForAction(base);
  invalid.tasks[0].title = "";
  expect(() => stageBatch(base, invalid, "action")).toThrow(/校验/);
  expect(base.tasks[0].title).not.toBe("");
});

it("freezes an attempted save and replaces only its tail across repeated taps", () => {
  const base = seedState(now);
  const first = executionCommand(copyForAction(base), "t1", "complete", +now);
  const sent = stageBatch(base, first, "action")!.first;
  const body = JSON.stringify(sent);
  let visible = first;
  for (let i = 1; i <= 8; i++) {
    visible = executionCommand(
      copyForAction(visible),
      "t1",
      i % 2 ? "reopen" : "complete",
      +now + i,
    );
    const batch = stageBatch(base, visible, "action", sent)!;
    expect(JSON.stringify(batch.first)).toBe(body);
    expect(batch.following!.revision).toBe(1);
    expect(batch.following!.changes.events).toHaveLength(i);
    expect(previewBatch(base, batch).events).toEqual(visible.events);
  }
  expect(base.tasks[0].status).toBe("todo");
  expect(base.events).toHaveLength(0);
  expect(new Set(visible.events.map((event) => event.id)).size).toBe(9);
});

it("coalesces an unsent move and its undo, but never drops a sent change", () => {
  const base = seedState(now);
  const scheduled = {
    ...base,
    blocks: [{ taskId: "t1", date: "2030-01-08", start: 600, end: 645 }],
  };
  const sent = stageBatch(base, scheduled, "calendar")!.first;
  expect(stageBatch(base, base, "calendar")).toBeNull();
  const removed = stageBatch(base, base, "calendar", sent)!;
  expect(removed.following!.changes.blocks).toEqual({
    remove: ["t1"],
    put: [],
  });
  expect(previewBatch(base, removed).tasks).toEqual(base.tasks);
  expect(stageBatch(base, scheduled, "calendar", sent)).toEqual({
    first: sent,
    kind: "calendar",
  });
});

it("restores a pending focus completion and repeat check-in without duplicating history", () => {
  const base = seedState(now);
  base.tasks[1].execution = {
    recurrence: { seriesId: "t2", frequency: "daily", interval: 1 },
  };
  executionCommand(base, "t1", "start", +now);
  const done = executionCommand(
    copyForAction(base),
    "t1",
    "complete",
    +now + 5000,
  );
  const sent = stageBatch(base, done, "action")!.first;
  const repeat = occurrenceId("t2", base.tasks[1].date);
  const checked = executionCommand(
    copyForAction(done),
    repeat,
    "complete",
    +now + 6000,
  );
  const batch = stageBatch(base, checked, "action", sent)!;
  const saved = pendingSchema.parse(JSON.parse(JSON.stringify(batch)));
  if (!("first" in saved)) throw new Error("Expected a queued save");
  const view = previewBatch(base, saved);
  expect(base.session?.taskId).toBe("t1");
  expect(view.session).toBeNull();
  expect(view.events.map((e) => e.type)).toEqual([
    "focus",
    "complete",
    "complete",
  ]);
  expect(view.events[0].seconds).toBe(5);
  expect(
    view.tasks.filter((t) => t.id === repeat && t.status === "done"),
  ).toHaveLength(1);
  expect(view.executionLog).toHaveLength(3);
  expect(base.executionLog).toHaveLength(1);
});

it("accepts old pending envelopes but never overlays stale changes on a newer revision", () => {
  const base = seedState(now);
  const sent = stageBatch(
    base,
    executionCommand(copyForAction(base), "t1", "complete"),
    "action",
  )!;
  expect(pendingSchema.safeParse(sent.first).success).toBe(true);
  expect(
    pendingSchema.safeParse({ ...sent, following: sent.first }).success,
  ).toBe(false);
  const newer = { ...base, revision: 2 };
  expect(previewBatch(newer, sent)).toBe(newer);
  expect(() => stageBatch(newer, base, "action", sent.first)).toThrow(
    /数据已更新/,
  );
});
