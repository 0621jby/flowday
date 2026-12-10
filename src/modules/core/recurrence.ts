import type { AppState, RepeatRule, Task } from "./model";

const dayMs = 86_400_000;
const occurrencePattern = /^repeat:(.{1,100}):(\d{4}-\d{2}-\d{2})$/;

export function occurrenceId(seriesId: string, date: string) {
  return `repeat:${seriesId}:${date}`;
}

export function occurrenceDate(taskId: string) {
  return occurrencePattern.exec(taskId)?.[2];
}

export function repeatLabel(rule: RepeatRule) {
  if (rule.frequency === "daily")
    return rule.interval === 1 ? "每天" : `每 ${rule.interval} 天`;
  const prefix = rule.interval === 1 ? "每周" : `每 ${rule.interval} 周`;
  return `${prefix} · ${(rule.weekdays ?? []).map((day) => "日一二三四五六"[day]).join("、")}`;
}

export function occursOn(template: Task, date: string) {
  const rule = template.execution?.recurrence;
  if (!rule || !inSeriesRange(template, date)) return false;
  const elapsed = (Date.parse(date) - Date.parse(template.date)) / dayMs;
  if (rule.frequency === "daily") return elapsed % rule.interval === 0;
  const fromMonday = (new Date(template.date).getUTCDay() + 6) % 7;
  return (
    Math.floor((elapsed + fromMonday) / 7) % rule.interval === 0 &&
    !!rule.weekdays?.includes(new Date(date).getUTCDay())
  );
}

function inSeriesRange(template: Task, date: string) {
  const until = template.execution?.recurrence?.until;
  return template.date <= date && (!until || date <= until);
}

function goalIsActive(state: AppState, task: Task) {
  return (
    !task.goalId ||
    (state.goals.find((goal) => goal.id === task.goalId)?.status ??
      "active") === "active"
  );
}

export function hasActiveOccurrence(
  state: AppState,
  task: Task,
  today: string,
) {
  const occurrence = task.execution?.occurrence;
  if (!occurrence) return true;
  return (
    task.date >= today &&
    state.tasks.some(
      (template) =>
        template.execution?.recurrence?.seriesId === occurrence.seriesId &&
        inSeriesRange(template, occurrence.date) &&
        goalIsActive(state, template),
    )
  );
}

export function withOccurrences(
  state: AppState,
  dates: readonly string[],
  today: string,
) {
  const templates = state.tasks.filter(
    (task) => task.execution?.recurrence && goalIsActive(state, task),
  );
  if (!templates.length) return state;
  const ids = new Set(state.tasks.map((task) => task.id));
  const extra: Task[] = [];
  for (const date of new Set(dates)) {
    if (date < today) continue;
    for (const template of templates) {
      if (!occursOn(template, date)) continue;
      const seriesId = template.execution!.recurrence!.seriesId;
      const id = occurrenceId(seriesId, date);
      if (ids.has(id)) continue;
      ids.add(id);
      extra.push({
        ...template,
        id,
        date,
        execution: {
          kind: template.execution?.kind,
          occurrence: { seriesId, date },
        },
      });
    }
  }
  return extra.length ? { ...state, tasks: [...state.tasks, ...extra] } : state;
}

export function materializeOccurrence(
  state: AppState,
  id: string,
  today: string,
) {
  const date = occurrenceDate(id);
  if (!date || state.tasks.some((task) => task.id === id)) return state;
  const task = withOccurrences(state, [date], today).tasks.find(
    (item) => item.id === id,
  );
  return task ? { ...state, tasks: [...state.tasks, task] } : state;
}

export function seriesTemplate(
  state: AppState,
  task: Task,
  date = task.execution?.occurrence?.date ?? "",
) {
  const seriesId =
    task.execution?.occurrence?.seriesId ??
    task.execution?.recurrence?.seriesId;
  return state.tasks.find(
    (item) =>
      item.execution?.recurrence?.seriesId === seriesId &&
      !!item.execution?.recurrence &&
      (!date || inSeriesRange(item, date)),
  );
}

export function visibleSeriesIds(tasks: readonly Task[], today: string) {
  const bySeries = new Map<string, Task>();
  for (const task of tasks) {
    const rule = task.execution?.recurrence;
    if (!rule) continue;
    const current = bySeries.get(rule.seriesId);
    const grade = (item: Task) =>
      inSeriesRange(item, today) ? 2 : item.date > today ? 1 : 0;
    if (
      !current ||
      grade(task) > grade(current) ||
      (grade(task) === grade(current) &&
        (grade(task) === 1
          ? task.date < current.date
          : task.date > current.date))
    )
      bySeries.set(rule.seriesId, task);
  }
  return new Set([...bySeries.values()].map((task) => task.id));
}

export function updateSeries(
  state: AppState,
  original: Task,
  edited: Task,
  date: string,
  scope: "future" | "all",
  today: string,
) {
  const rule = edited.execution?.recurrence;
  const seriesId = original.execution?.recurrence?.seriesId;
  if (!rule || !seriesId || date < today)
    throw new Error("请选择有效的重复规则和生效日期。");
  const templates = state.tasks.filter(
    (task) => task.execution?.recurrence?.seriesId === seriesId,
  );
  const earliest = templates.reduce(
    (first, task) => (task.date < first ? task.date : first),
    original.date,
  );
  const start = scope === "all" ? edited.date || earliest : date;
  if (rule.until && rule.until < start)
    throw new Error("重复结束日期不能早于开始日期。");
  const prior = new Date(Date.parse(start) - dayMs).toISOString().slice(0, 10);
  const replacement: Task = {
    ...edited,
    date: start,
    execution: {
      kind: edited.execution?.kind,
      recurrence: { ...rule, seriesId },
    },
  };
  const touched = new Set([
    ...state.blocks.map((block) => block.taskId),
    ...(state.executionLog ?? []).map((entry) => entry.taskId),
  ]);
  const tasks = state.tasks.flatMap((task) => {
    const occurrence = task.execution?.occurrence;
    if (
      occurrence?.seriesId === seriesId &&
      occurrence.date >= today &&
      occurrence.date >= start &&
      occurrence.date === task.date &&
      task.status === "todo" &&
      !task.execution?.abandonedAt &&
      !touched.has(task.id)
    ) {
      const previous = seriesTemplate(state, task);
      const inherited =
        previous &&
        task.title === previous.title &&
        task.notes === previous.notes &&
        task.minutes === previous.minutes &&
        task.goalId === previous.goalId &&
        task.priority === previous.priority &&
        task.execution?.kind === previous.execution?.kind;
      if (inherited)
        return occursOn(replacement, task.date)
          ? [
              {
                ...task,
                title: edited.title,
                notes: edited.notes,
                minutes: edited.minutes,
                priority: edited.priority,
                goalId: edited.goalId,
                execution: { ...task.execution, kind: edited.execution?.kind },
              },
            ]
          : [];
    }
    const previous = task.execution?.recurrence;
    if (previous?.seriesId !== seriesId) return [task];
    if (scope === "all" || task.date >= start) return [];
    return [
      !previous.until || previous.until >= start
        ? {
            ...task,
            execution: {
              ...task.execution,
              recurrence: { ...previous, until: prior },
            },
          }
        : task,
    ];
  });
  const next = {
    ...state,
    tasks: [...tasks, replacement],
  };
  return clearInactiveReservations(next, today);
}

export function clearInactiveReservations(state: AppState, today: string) {
  const byId = new Map(state.tasks.map((task) => [task.id, task]));
  const blocks = state.blocks.filter((block) => {
    const task = byId.get(block.taskId);
    if (
      !task?.execution?.occurrence ||
      block.date < today ||
      hasActiveOccurrence(state, task, today)
    )
      return true;
    if (block.locked)
      throw new Error("请先解锁受影响的重复行动时间块，再调整目标或重复规则。");
    return false;
  });
  return { ...state, blocks };
}
