import { afterEach, expect, it, vi } from "vitest";
import { seedState } from "../src/modules/core/model";
import {
  readTaskDrafts,
  sendTaskDraft,
  taskDraftPrefix,
  withTaskDrafts,
} from "../src/modules/cloud/task-outbox";

const account = { id: "account-a", email: "test@example.invalid" };
const task = {
  ...seedState().tasks[0],
  id: "85064fcb-a66d-49e0-a55b-075f92eacf4a",
};
const base = { ...seedState(), revision: 7 };
const receipt = (revision: number, savedRevision = revision) =>
  Response.json({ revision, savedRevision });

afterEach(() => vi.unstubAllGlobals());

it("restores only this account's drafts and displays each task at most once", () => {
  const prefix = taskDraftPrefix(account);
  const map = new Map([
    [prefix + task.id, JSON.stringify(task)],
    ["flowday.task-outbox.account-b." + task.id, JSON.stringify(task)],
    [prefix + "broken", "bad"],
  ]);
  const storage = {
    length: map.size,
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (key: string) => map.get(key) ?? null,
  } as Storage;
  const drafts = readTaskDrafts(storage, prefix);
  expect(drafts).toEqual([task]);
  expect(withTaskDrafts(base, drafts).tasks.at(-1)).toEqual(task);
  expect(
    withTaskDrafts(
      { ...base, tasks: [...base.tasks, task] },
      drafts,
    ).tasks.filter((item) => item.id === task.id),
  ).toHaveLength(1);
});

it("uses the patch receipt without rereading the workspace after a successful create", async () => {
  const fetch = vi.fn().mockResolvedValue(receipt(8));
  vi.stubGlobal("fetch", fetch);
  const adopt = vi.fn();
  expect(await sendTaskDraft(account, base, task, adopt)).toBe(true);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(adopt).toHaveBeenCalledWith({
    ...base,
    revision: 8,
    tasks: [...base.tasks, task],
  });
});

it("uses the identical mutation on a lost reply and preserves later cloud changes", async () => {
  const latest = {
    ...base,
    revision: 9,
    tasks: [...base.tasks, { ...task, title: "另一台设备已改名" }],
  };
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(new Error("connection reset"))
    .mockResolvedValueOnce(receipt(9, 8))
    .mockResolvedValueOnce(Response.json({ state: latest }));
  vi.stubGlobal("fetch", fetch);
  const adopt = vi.fn();
  await expect(sendTaskDraft(account, base, task, adopt)).rejects.toThrow(
    "connection reset",
  );
  expect(await sendTaskDraft(account, base, task, adopt)).toBe(false);
  expect(fetch.mock.calls[0][1].body).toBe(fetch.mock.calls[1][1].body);
  expect(adopt.mock.lastCall?.[0].tasks.at(-1)?.title).toBe("另一台设备已改名");
});

it("rebases a create once after a simultaneous save without overwriting the other writer", async () => {
  const other = { ...task, id: "other-task", title: "另一台设备创建的任务" };
  const latest = { ...base, revision: 8, tasks: [...base.tasks, other] };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ error: "版本冲突" }, { status: 409 }),
    )
    .mockResolvedValueOnce(Response.json({ state: latest }))
    .mockResolvedValueOnce(receipt(9));
  vi.stubGlobal("fetch", fetch);
  const adopt = vi.fn();
  expect(await sendTaskDraft(account, base, task, adopt)).toBe(false);
  const first = JSON.parse(fetch.mock.calls[0][1].body);
  const retry = JSON.parse(fetch.mock.calls[2][1].body);
  expect(retry).toEqual({ ...first, revision: 8 });
  expect(adopt.mock.lastCall?.[0].tasks.slice(-2)).toEqual([other, task]);
});
