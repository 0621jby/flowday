import { useEffect, useMemo, useState } from "react";
import {
  cloudData,
  type Account,
  type HistoryPage,
} from "@/modules/cloud/client";
import type { AppState, Task } from "@/modules/core/model";

// Bootstrap is bounded by completion date. Even a future week may contain a
// reservation completed months in advance. Only read the visible date range.
export function useCalendarHistory(
  account: Account | undefined,
  state: AppState,
  dates: string[],
  today: string,
) {
  const first = dates[0];
  const days = dates.length;
  const [reload, setReload] = useState(0);
  const key =
    account && first
      ? JSON.stringify([account.id, first, days, today, reload])
      : "";
  const [result, setResult] = useState<{ key: string; tasks?: Task[] }>();
  useEffect(() => {
    if (!key || !account) return;
    let cancelled = false;
    async function read(owner: Account) {
      const tasks: Task[] = [];
      let cursor: Record<string, string> = {};
      try {
        do {
          const page = await cloudData<HistoryPage<Task>>(owner, {
            kind: "calendar-history",
            first,
            days: String(days),
            ...cursor,
          });
          if (cancelled) return;
          tasks.push(...page.items);
          if (!page.next) break;
          cursor = { afterId: page.next.afterId };
        } while (tasks.length < 10000);
        setResult({ key, tasks });
      } catch {
        if (!cancelled) setResult({ key });
      }
    }
    const timer = window.setTimeout(() => void read(account), 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [key, account, first, days]);
  const past = key && result?.key === key ? result.tasks : undefined;
  const detached = useMemo(() => {
    if (!past?.length) return past;
    const liveIds = new Set(state.tasks.map((task) => task.id));
    return past.filter((task) => !liveIds.has(task.id));
  }, [past, state.tasks]);
  // Opening a record for editing brings it into the workspace. Discard the
  // detached copy so a later deletion cannot make that record reappear.
  useEffect(() => {
    if (detached && detached.length !== past?.length) {
      setResult({ key, tasks: detached });
    }
  }, [detached, past, key]);
  const tasks = useMemo(
    () => (detached?.length ? [...state.tasks, ...detached] : state.tasks),
    [detached, state.tasks],
  );
  const status =
    key && result?.key === key && !past ? (
      <button
        type="button"
        className="text-button"
        onClick={() => setReload((n) => n + 1)}
      >
        历史日程读取失败，点击重试
      </button>
    ) : null;
  return { tasks, status };
}
