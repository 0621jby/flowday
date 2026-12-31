import {
  localDate,
  type AppState,
  type RepeatRule,
  type Task,
} from "../core/model";
import { hasActiveOccurrence, withOccurrences } from "../core/recurrence";
import { dayAvailability } from "../planning/availability";
import { addDays, parseDay, weekDays } from "../planning/calendar";
import type { coachClock } from "./context";
import { taskActionSchema, type TaskAction } from "./schema";

type Clock = ReturnType<typeof coachClock>;
type Intent = { action: TaskAction } | { question: string };
const number = "[0-9]+|[零〇一二两三四五六七八九十]+";
const dayPattern =
  /\d{4}-\d{1,2}-\d{1,2}|(?:\d{4}年)?\d{1,2}月\d{1,2}(?:日|号)|今天|明天|后天|(?:本|这|下)?(?:周|星期)[一二三四五六日天]/;
const durationPattern = new RegExp(
  `(?:半\\s*(?:个\\s*)?小时|(${number})\\s*(?:个\\s*)?小时(?:\\s*(半|(${number})\\s*分钟))?|(${number})\\s*分钟)`,
);
const clockPattern = new RegExp(
  `(凌晨|早上|上午|中午|下午|傍晚|晚上)?\\s*(?:(\\d{1,2}):(\\d{2})|(${number})\\s*[点时](?:钟)?(?:\\s*(半|一刻|三刻|(${number})\\s*分))?)`,
  "g",
);
const quote = /[「『“《"]([^」』”》"]+)[」』”》"]/;
const priorities = { 高: "high", 中: "medium", 低: "low" } as const;
type TimeChoice = { start: number; end: number };
type TaskTiming = {
  title: string;
  date?: string;
  priority?: Task["priority"];
  start?: number;
  duration?: number;
  minutes?: number;
  alternatives?: TimeChoice[];
};

function numeral(text: string) {
  if (/^\d+$/.test(text)) return Number(text);
  const digits = "零一二三四五六七八九";
  const char = (value: string) =>
    digits.indexOf(value.replace("两", "二").replace("〇", "零"));
  if (!text.includes("十")) return char(text);
  const [tens, ones] = text.split("十");
  return (tens ? char(tens) : 1) * 10 + (ones ? char(ones) : 0);
}

function resolveDay(text: string, today: string) {
  if (/^\d/.test(text)) {
    const chinese = text.match(/^(?:(\d{4})年)?(\d{1,2})月(\d{1,2})[日号]$/);
    const [year, month, day] = chinese
      ? [chinese[1] ?? today.slice(0, 4), chinese[2], chinese[3]]
      : text.split("-");
    const date = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
    parseDay(date);
    return date;
  }
  const offset = ["今天", "明天", "后天"].indexOf(text);
  if (offset >= 0) return addDays(today, offset);
  const weekday = "一二三四五六日".indexOf(text.at(-1)!.replace("天", "日"));
  const date = weekDays(today)[weekday];
  if (text.startsWith("下")) return addDays(date, 7);
  if (text.startsWith("本") || text.startsWith("这")) return date;
  return date < today ? addDays(date, 7) : date;
}

// A bare "31号" means the next actual 31st. Do not let Date roll an
// invalid day into the next month, or misread "2号线" as a calendar date.
function quickDate(text: string, today: string) {
  return text.replace(
    /(?<![\d月年周期])(\d{1,2}|[一二两三四五六七八九十]{1,3})\s*[号日](?!线|楼|室|门|站|车|机|房|店|桌|柜|码|记|程|常|报|志|历|期|游)/g,
    (original, digits: string) => {
      const day = numeral(digits);
      if (day < 1 || day > 31) return original;
      const month = parseDay(today);
      month.setDate(1);
      for (let i = 0; i < 3; i++) {
        const date = new Date(
          month.getFullYear(),
          month.getMonth() + i,
          day,
          12,
        );
        if (date.getDate() === day && localDate(date) >= today)
          return localDate(date);
      }
      return original;
    },
  );
}

function clockCandidates(match: RegExpMatchArray) {
  const [, period, digitalHour, digitalMinute, wordHour, fraction, wordMinute] =
    match;
  const hour = digitalHour ? Number(digitalHour) : numeral(wordHour);
  const minute = digitalMinute
    ? Number(digitalMinute)
    : fraction === "半"
      ? 30
      : fraction === "一刻"
        ? 15
        : fraction === "三刻"
          ? 45
          : wordMinute
            ? numeral(wordMinute)
            : 0;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59)
    throw new Error("请用 00:00 到 23:59 表示开始或结束时间。");
  if (period && hour <= 12) {
    const pm = /中午|下午|傍晚|晚上/.test(period);
    return [((hour % 12) + (pm ? 12 : 0)) * 60 + minute];
  }
  if (!period && !digitalHour && hour >= 1 && hour <= 12)
    return [(hour % 12) * 60 + minute, ((hour % 12) + 12) * 60 + minute];
  return [hour * 60 + minute];
}

function timing(
  state: AppState,
  text: string,
  clock: Pick<Clock, "day">,
  baseDate: string,
  fallbackMinutes?: number,
  offerAlternatives = false,
): TaskTiming {
  const explicitDate = text.match(dayPattern)?.[0];
  const date = explicitDate ? resolveDay(explicitDate, clock.day) : baseDate;
  const duration = text.match(durationPattern);
  const minutes = duration
    ? duration[1]
      ? numeral(duration[1]) * 60 +
        (duration[2] === "半" ? 30 : duration[3] ? numeral(duration[3]) : 0)
      : duration[4]
        ? numeral(duration[4])
        : 30
    : undefined;
  const remaining = text
    .replace(duration?.[0] ?? "", " ")
    .replace(dayPattern, " ");
  const times = [...remaining.matchAll(clockPattern)];
  const priorityMatch = remaining.match(/([高中低])优先级/);
  const priority = priorityMatch
    ? priorities[priorityMatch[1] as keyof typeof priorities]
    : undefined;
  let named = remaining;
  if (times.length === 2) {
    const first = times[0],
      last = times[1];
    const between = remaining.slice(first.index! + first[0].length, last.index);
    if (/^\s*(?:至|到|[-~—–])\s*$/.test(between))
      named =
        remaining.slice(0, first.index).replace(/从\s*$/, " ") +
        " " +
        remaining.slice(last.index! + last[0].length);
  }
  const title = named
    .replace(clockPattern, " ")
    .replace(/[高中低]优先级/, " ")
    .replace(/^[\s，,、：:]+|[\s，,、。；;]+$/g, "")
    .replace(
      /(?:开始|结束|持续|时长|用时|预计|从|到|至|为期)(?=[\s，,、：:～~—–-]*$)/g,
      "",
    )
    .replace(/[\s，,、。；;：:～~—–-]+$/g, "");
  if (!times.length)
    return { date: explicitDate ? date : undefined, minutes, priority, title };
  if (times.length > 2) throw new Error("一次请为一项任务指定一个时段。");
  const starts = clockCandidates(times[0]);
  let ends = times[1] ? clockCandidates(times[1]) : null;
  // A range such as 上午九点到十点 or 晚上 8:00–9:00 shares its period.
  if (ends && times[0][1] && !times[1][1]) {
    const next = ends.find((minute) => minute > starts[0]);
    if (next !== undefined) ends = [next];
    else if (starts[0] >= 720 && ends[0] < 720) ends = [ends[0] + 720];
  }
  const durationMinutes = minutes ?? fallbackMinutes;
  if (!ends && !durationMinutes)
    throw new Error("请补充持续多久，或直接写明结束时间。");
  const candidates = starts.flatMap((start) =>
    (ends ?? [start + durationMinutes!])
      .filter(
        (end) =>
          end > start &&
          end <= 1440 &&
          (!ends || minutes === undefined || minutes === end - start),
      )
      .map((end) => ({ start, end })),
  );
  const window = dayAvailability(state, date);
  const fitting = candidates.filter(
    ({ start, end }) => start >= window.start && end <= window.end,
  );
  // Quick entry has a local picker for ambiguous spoken hours. Coach actions
  // keep asking for clarification instead of choosing one on the user's behalf.
  const alternatives = offerAlternatives
    ? fitting.filter(({ start, end }) => end - start >= 5 && end - start <= 480)
    : [];
  const chosen =
    candidates.length === 1
      ? candidates[0]
      : fitting.length === 1
        ? fitting[0]
        : alternatives[0];
  if (!chosen) throw new Error("请用 24 小时制写清楚时段，例如 17:00–18:00。");
  const span = chosen.end - chosen.start;
  return {
    date,
    start: chosen.start,
    duration: span,
    ...(alternatives.length > 1 && { alternatives }),
    minutes: ends || minutes !== undefined ? span : undefined,
    priority,
    title,
  };
}

function tidy(text: string) {
  return text
    .trim()
    .replace(/^(?:任务(?:\s+|[：:]\s*|(?=[「『“《"]))|这项任务\s*)/, "")
    .replace(/[。！？!？\s]+$/, "")
    .replace(/^(?:「|『|“|《|")|(?:」|』|”|》|")$/g, "")
    .trim();
}

export function parseQuickTaskInput(
  input: string,
  state: AppState,
  now = new Date(),
): Pick<Task, "title"> &
  Partial<Pick<Task, "date" | "minutes" | "priority" | "goalId">> & {
    repeat?: RepeatRule;
    start?: number;
    alternatives?: TimeChoice[];
  } {
  const fallback = { title: input.trim() };
  const text = fallback.title.normalize("NFKC");
  const goalTags = [...text.matchAll(/(?:^|\s)#([^\s#]+)/g)];
  if (goalTags.length > 1) return fallback;
  const tag = goalTags[0];
  const goalName = tag?.[1].toLocaleLowerCase();
  const goals = goalName
    ? state.goals.filter((goal) =>
        goal.title.normalize("NFKC").toLocaleLowerCase().startsWith(goalName),
      )
    : [];
  const exact = goals.filter(
    (goal) => goal.title.normalize("NFKC").toLocaleLowerCase() === goalName,
  );
  const matches = exact.length ? exact : goals;
  if (tag && matches.length !== 1) return fallback;

  const untagged = (tag ? text.replace(tag[0], " ") : text).trim();
  const recurring = untagged.match(
    /^(每天|每隔?(\d{1,2})天|每周([一二三四五六日天](?:[、,，]?[一二三四五六日天])*))\s*/,
  );
  const interval = Number(recurring?.[2] ?? 1);
  if (interval < 1 || interval > 30) return fallback;
  const repeat: RepeatRule | undefined =
    (recurring &&
      (recurring[3]
        ? {
            frequency: "weekly",
            interval: 1,
            weekdays: [
              ...new Set(
                [...recurring[3]]
                  .filter((day) => "日一二三四五六天".includes(day))
                  .map((day) =>
                    "日一二三四五六".indexOf(day.replace("天", "日")),
                  ),
              ),
            ],
          }
        : { frequency: "daily", interval })) ||
    undefined;
  const day = localDate(now);
  const raw = recurring ? untagged.slice(recurring[0].length) : untagged;
  const quoted = raw.match(quote);
  const content = quickDate(
    quoted ? raw.replace(quoted[0], " ") : raw,
    day,
  ).replace(
    /(?<![\d:])(\d{1,2}|[一二两三四五六七八九十]{1,2})(?=\s*(?:到|至|[-~—–])\s*(?:\d{1,2}|[一二两三四五六七八九十]{1,2})点)/g,
    "$1点",
  );
  if (
    [dayPattern, durationPattern, /[高中低]优先级/].some(
      (pattern) =>
        [...content.matchAll(new RegExp(pattern.source, "g"))].length > 1,
    )
  )
    return fallback;
  try {
    const parsed = timing(state, content, { day }, day, 30, true);
    const timed = parsed.start !== undefined;
    const minutes = timed ? parsed.duration : parsed.minutes;
    const name =
      parsed.date || timed
        ? parsed.title
            .replace(/^(?:(?:请|帮我|我想要?|想要?|给我)\s*)*(?:在|从)\s+/, "")
            .replace(
              /^(?:(?:请|帮我|我想要?|想要?|给我|在|从)\s*)*(?:安排|新建|新增|添加|创建)\s*(?:一(?:个|项|场|次))?(?:任务[：: ]*)?\s*/,
              "",
            )
            .replace(/^(?:在|从)\s+|(?:安排在|安排到|定在|\s+在)\s*$/g, "")
        : parsed.title;
    const title = tidy(quoted?.[1] ?? name).replace(/\s+/g, " ");
    if (
      !title ||
      (timed && repeat) ||
      (minutes !== undefined &&
        (!Number.isInteger(minutes) || minutes < 5 || minutes > 480))
    )
      return fallback;
    if (!parsed.date && !parsed.minutes && !parsed.priority && !tag && !repeat)
      return fallback;
    return {
      title,
      date: parsed.date,
      minutes,
      ...(parsed.alternatives
        ? { alternatives: parsed.alternatives }
        : timed && { start: parsed.start }),
      priority: parsed.priority,
      goalId: matches[0]?.id,
      ...(repeat && { repeat }),
    };
  } catch {
    return fallback;
  }
}

export function interpretTaskIntent(
  state: AppState,
  original: string,
  clock: Clock,
): Intent | null {
  const text = original
    .normalize("NFKC")
    .trim()
    .replace(/^(?:(?:请(?:你)?|帮我|帮忙|麻烦(?:你)?|我想|给我)\s*)+/, "");
  const deletion =
    text.match(/^(?:删除|删掉|移除)\s*(.+)$/) ??
    text.match(/^(?:把|将)\s*(.+?)\s*(?:删除|删掉|删了|移除)[。！!]?$/);
  const update =
    text.match(
      /^(?:把|将)\s*(.+?)\s*(改名为|重命名为|改成|改为|改到|移到|延期到|调整到|安排到|的(?:标题|名称|时长|时段|优先级)改为|的(?:标题|名称|时长|时段|优先级)改成)\s*(.+)$/,
    ) ??
    text.match(
      /^(?:修改|编辑|调整|更改)\s*(.+?)\s*(改名为|重命名为|改为|改成|改到|到|为)\s*(.+)$/,
    );
  const leadingTime = text.match(
    /^(.+?)(?:安排|新增|新建|添加|增加|创建)\s*(.+)$/,
  );
  const create =
    text.match(/^(?:新增|新建|添加|增加|创建|加个|加一个)\s*(.+)$/) ??
    text.match(/^安排\s*(一(?:项|个|场).+)$/) ??
    (leadingTime &&
    !leadingTime[1]
      .replace(/^在/, "")
      .replace(clockPattern, "")
      .replace(dayPattern, "")
      .trim()
      ? leadingTime
      : null);
  if (!deletion && !update && !create) {
    if (/^(删除|删掉|移除|修改任务|编辑任务|更改任务)/.test(text))
      return {
        question: "请写明任务全名和要改什么，例如「把背单词改到明天 17:00」。",
      };
    return null;
  }
  try {
    if (deletion || update) {
      const candidates = withOccurrences(
        state,
        [clock.day],
        clock.day,
      ).tasks.filter(
        (task) =>
          !task.execution?.recurrence &&
          hasActiveOccurrence(state, task, clock.day),
      );
      const target = tidy((deletion ?? update)![1]);
      const exact = candidates.filter(
        (task) => task.title.normalize("NFKC") === target,
      );
      const hits = exact.length
        ? exact
        : candidates.filter(
            (task) =>
              target.startsWith("任务") &&
              task.title.normalize("NFKC") === tidy(target.slice(2)),
          );
      if (hits.length !== 1)
        return {
          question: hits.length
            ? `有 ${hits.length} 项任务叫「${target}」。请先在任务列表区分它们，再提交指令。`
            : `找不到「${target}」。请填写任务列表里的完整名称。`,
        };
      const task = hits[0];
      if (deletion) return { action: { kind: "delete", taskId: task.id } };
      const [, , verb, content] = update!;
      const quotedTitle = content.match(quote);
      const blocks = state.blocks.filter((block) => block.taskId === task.id);
      if (/名|标题/.test(verb))
        return {
          action: taskActionSchema.parse({
            kind: "update",
            taskId: task.id,
            title: tidy(quotedTitle?.[1] ?? content),
          }),
        };
      if (verb.includes("优先级")) {
        const priority = content
          .trim()
          .match(/^([高中低])(?:优先级)?[。！!]?$/)?.[1];
        return priority
          ? {
              action: {
                kind: "update",
                taskId: task.id,
                priority: priorities[priority as keyof typeof priorities],
              },
            }
          : { question: "请指定高、中或低优先级。" };
      }
      const { title, ...fields } = timing(
        state,
        content.replace(quotedTitle?.[0] ?? "", ""),
        clock,
        task.date >= clock.day ? task.date : clock.day,
        blocks.length === 1 ? blocks[0].end - blocks[0].start : task.minutes,
      );
      const hasTiming = Object.values(fields).some(
        (value) => value !== undefined,
      );
      if (verb.includes("时长") && fields.minutes === undefined)
        return { question: "请写明新的时长，例如 45 分钟。" };
      if (
        !fields.date &&
        fields.start === undefined &&
        /(?:到|延期|时段)/.test(verb)
      )
        return { question: "请写明改到哪一天或几点，例如明天 17:00。" };
      return {
        action: taskActionSchema.parse({
          kind: "update",
          taskId: task.id,
          ...fields,
          ...(quotedTitle
            ? { title: tidy(quotedTitle[1]) }
            : !hasTiming
              ? { title: tidy(title) }
              : {}),
        }),
      };
    }
    const content = create![2] ? `${create![2]} ${create![1]}` : create![1];
    const quotedTitle = content.match(quote);
    const { title, ...fields } = timing(
      state,
      content.replace(quotedTitle?.[0] ?? "", ""),
      clock,
      clock.day,
    );
    const name = tidy(quotedTitle?.[1] ?? title).replace(
      /^一(?:个|项|场)\s*/,
      "",
    );
    if (!name) return { question: "这项任务叫什么？" };
    return {
      action: taskActionSchema.parse({
        kind: "create",
        title: name,
        ...fields,
      }),
    };
  } catch (error) {
    return {
      question:
        error instanceof Error && error.name !== "ZodError"
          ? error.message
          : "请核对任务名称和时间，时长可填 5–480 分钟。",
    };
  }
}
