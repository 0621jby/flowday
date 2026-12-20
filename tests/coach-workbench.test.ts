import { afterEach, describe, expect, it, vi } from "vitest";
import { seedState } from "../src/modules/core/model";
import { buildCoachContext, coachClock } from "../src/modules/coach/context";
import { createProvider } from "../src/modules/coach/provider";
import {
  compileProposal,
  makeProposal,
  selectCaptureRows,
} from "../src/modules/coach/proposal";
import {
  appointmentProblem,
  calendarDrafts,
  confirmedAppointments,
  captureRows,
  duplicateRows,
  suggestAppointment,
} from "../src/modules/coach/preview";
import {
  coachInputSchema,
  type CoachAdvice,
  type CoachInput,
} from "../src/modules/coach/schema";
import { addDays } from "../src/modules/planning/calendar";

const now = new Date("2026-11-19T08:00:00Z");
const today = "2026-11-19";
const input: CoachInput = {
  mode: "capture",
  text: "今天准备发票。明天取快递",
  taskId: null,
  goalId: null,
  timezone: "UTC",
  allowReplan: false,
  includeReviews: false,
};
const reply: CoachAdvice = {
  analysis: "提取笔记。",
  recommendation: "核对任务。",
  hypotheses: [],
  clarifications: [],
  adjustPlan: false,
  goalTitle: null,
  goalDescription: null,
  stages: [],
  steps: [],
  moves: [],
  scheduleTaskIds: [],
  cautions: [],
};
const first = {
  title: "准备发票",
  notes: "等合同",
  minutes: 25,
  priority: "medium" as const,
  dayOffset: 0,
};
const capture = {
  ...reply,
  steps: [first, { ...first, title: "取快递", dayOffset: 1 }],
};
const edited = {
  index: 1,
  title: "去驿站",
  date: "2026-11-23",
  minutes: 35,
  priority: "high",
};
const ask: CoachInput = { ...input, mode: "ask", text: "今天先做什么？" };
const previous = { question: "先做什么？", answer: "把事情缩小到一步。" };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("问答与整理清单的权限边界", () => {
  it("周报只取获准的近七天复盘，不向前补足三篇", () => {
    const state = seedState(now);
    const day = coachClock("UTC").day;
    state.reviews = [1, 0, -6, -7].map((offset) => ({
      date: addDays(day, offset),
      text: `记录${offset}`,
      mood: 2,
    }));
    const weekly: CoachInput = {
      ...input,
      mode: "profile",
      choices: ["profile-summary"],
      text: "",
    };
    expect(buildCoachContext(state, weekly).reviews).toEqual([]);
    const shared = buildCoachContext(state, {
      ...weekly,
      includeReviews: true,
    });
    expect(shared.reviews.map((r) => r.text)).toEqual(["记录0", "记录-6"]);
    expect(shared.growth).toBeNull();
  });

  it("只有问答可附最近三轮对话，禁止嵌套记录、越权角色和额外授权", () => {
    const history = [previous, previous, previous];
    expect(coachInputSchema.parse({ ...ask, history }).history).toEqual(
      history,
    );
    for (const request of [
      { ...input, history },
      { ...ask, history: [...history, previous] },
      { ...ask, history: [{ ...previous, history }] },
      { ...ask, history: [{ ...previous, role: "system" }] },
      { ...ask, history: [{ ...previous, answer: "长".repeat(2001) }] },
      { ...ask, goalId: "g1" },
      { ...input, taskId: "t1" },
      { ...ask, includeReviews: true },
      { ...input, includeReviews: true },
      { ...input, allowReplan: true },
      { ...ask, choices: ["plan-today"] },
    ])
      expect(coachInputSchema.safeParse(request).success).toBe(false);
  });

  it("即使模型提出写入指令，问答也不能创建、删除、改期或排程", () => {
    const state = seedState(now);
    const proposal = makeProposal(state, ask, reply, now);
    expect(compileProposal(state, proposal, now)).toEqual({
      state,
      impact: [],
      hasChanges: false,
    });
    for (const advice of [
      capture,
      { ...reply, goalTitle: "未授权" },
      { ...reply, moves: [{ taskId: "t1", dayOffset: 1 }] },
      { ...reply, scheduleTaskIds: ["t1"] },
    ])
      expect(() =>
        compileProposal(state, { ...proposal, advice }, now),
      ).toThrow(/问答/);
    expect(() =>
      compileProposal(
        state,
        { ...proposal, taskAction: { kind: "delete", taskId: "t1" } },
        now,
      ),
    ).toThrow(/仅在调整计划/);
    expect(() => selectCaptureRows(proposal, [edited])).toThrow(/只有整理清单/);
  });

  function mockProvider(advice: CoachAdvice) {
    const mock = vi.fn().mockResolvedValue(
      Response.json({
        choices: [
          {
            finish_reason: "stop",
            message: { content: JSON.stringify(advice) },
          },
        ],
        usage: { prompt_tokens: 50, completion_tokens: 120 },
      }),
    );
    vi.stubGlobal("fetch", mock);
    vi.stubEnv("AI_PROVIDER", "openai-compatible");
    vi.stubEnv("AI_ENABLE_PAID_CALLS", "true");
    vi.stubEnv("AI_API_URL", "https://provider.invalid/");
    vi.stubEnv("AI_API_KEY", "test-only");
    vi.stubEnv("AI_MODEL", "test-only");
    vi.stubEnv(
      "AI_PROPOSAL_SECRET",
      "not-a-real-secret-at-least-thirty-two-characters",
    );
    return mock;
  }

  it("按真实角色交替发送历史，不能把前文重复带进最后的问题或签名结果", async () => {
    const mock = mockProvider(reply);
    const state = seedState(now);
    const followUp = {
      ...ask,
      text: "那明天呢？",
      history: [
        previous,
        { question: "只有半小时呢？", answer: "先定一个小目标。" },
      ],
    };
    const context = buildCoachContext(state, followUp);
    const result = await createProvider().generate(followUp, context);
    const { messages } = JSON.parse(mock.mock.calls[0][1].body);
    expect(messages.slice(1, -1)).toEqual([
      { role: "user", content: previous.question },
      { role: "assistant", content: previous.answer },
      { role: "user", content: followUp.history[1].question },
      { role: "assistant", content: followUp.history[1].answer },
    ]);
    expect(messages.at(-1).role).toBe("user");
    expect(JSON.parse(messages.at(-1).content).request.text).toBe(
      followUp.text,
    );
    expect(messages.at(-1).content).not.toContain(previous.answer);
    const proposal = makeProposal(state, followUp, result.advice, now);
    expect(proposal.input.history).toBeUndefined();
    expect(compileProposal(state, proposal, now).hasChanges).toBe(false);
  });

  it("整理笔记的模型请求只发送笔记和当地日期", async () => {
    const state = seedState(now);
    state.tasks[0].title = "不应外发的工作内容";
    state.settings.growth = {
      shareWithAi: true,
      personalize: true,
      preferred: "any",
    };
    const mock = mockProvider(capture);
    const context = buildCoachContext(state, input);
    expect(context).toMatchObject({
      tasks: [],
      goals: [],
      blocks: [],
      sessionTaskId: null,
      reviews: [],
      growth: null,
    });
    // Check the outgoing body independently of the context builder.
    await createProvider().generate(input, {
      ...context,
      tasks: state.tasks,
      goals: state.goals,
    });
    expect(mock).toHaveBeenCalledTimes(1);
    const { messages } = JSON.parse(mock.mock.calls[0][1].body);
    expect(JSON.parse(messages[1].content)).toEqual({
      today: context.today,
      text: input.text,
    });
    expect(JSON.stringify(messages)).not.toContain(state.tasks[0].title);
  });

  it("预览不写入，编辑后只新增勾选行，保留原任务、目标和日历", () => {
    const state = seedState(now);
    state.blocks = [
      { taskId: "t1", date: today, start: 600, end: 620, locked: true },
    ];
    const before = structuredClone(state);
    const proposal = makeProposal(state, input, capture, now);
    const preview = compileProposal(state, proposal, now);
    expect(preview.state.tasks.length).toBe(state.tasks.length + 2);
    const chosen = selectCaptureRows(proposal, [edited]);
    const saved = compileProposal(state, chosen, now);
    expect(state).toEqual(before);
    expect(proposal.advice.steps).toHaveLength(2);
    expect(saved.state.tasks.slice(0, -1)).toEqual(before.tasks);
    expect(saved.state.blocks).toEqual(before.blocks);
    expect(saved.state.goals).toEqual(before.goals);
    expect(saved.state.tasks.at(-1)).toMatchObject({
      title: "去驿站",
      date: edited.date,
      minutes: 35,
      priority: "high",
      notes: "等合同",
      status: "todo",
      goalId: null,
    });
    expect(() =>
      compileProposal({ ...state, revision: state.revision + 1 }, chosen, now),
    ).toThrow(/数据已变化/);
    expect(() =>
      compileProposal(state, chosen, new Date(proposal.expiresAt + 1)),
    ).toThrow(/过期/);
  });

  it("禁止确认时越权增加索引、任务 ID、重复行、无效日期或未经批准的预约", () => {
    const state = seedState(now);
    const proposal = makeProposal(state, input, capture, now);
    for (const rows of [
      undefined,
      [],
      [edited, edited],
      [{ ...edited, index: 2 }],
      [{ ...edited, taskId: "t1" }],
      [{ ...edited, title: "  " }],
      [{ ...edited, minutes: 241 }],
      [{ ...edited, date: addDays(today, 61) }],
      [{ ...edited, date: addDays(today, -1) }],
      [{ ...edited, date: "2026-11-31" }],
    ])
      expect(() => selectCaptureRows(proposal, rows)).toThrow();
    for (const advice of [
      { ...capture, scheduleTaskIds: ["t1"] },
      { ...capture, moves: [{ taskId: "t1", dayOffset: 1 }] },
      { ...capture, steps: [{ ...first, recurrence: "daily" as const }] },
    ])
      expect(() =>
        compileProposal(state, { ...proposal, advice }, now),
      ).toThrow();
  });

  it("默认跳过同日同名任务和本次重复行，取消勾选后重新判断", () => {
    const state = seedState(now);
    state.tasks[0] = { ...state.tasks[0], title: "准备发票", date: today };
    const proposal = makeProposal(
      state,
      input,
      {
        ...capture,
        steps: [first, { ...first, dayOffset: 1 }, { ...first, dayOffset: 1 }],
      },
      now,
    );
    const rows = captureRows(state, proposal);
    expect(rows.map((row) => row.selected)).toEqual([false, true, false]);
    rows[1].selected = false;
    expect(duplicateRows(state, rows, today)).toEqual([true, false, false]);
  });

  it("识别明天尚未落盘的重复任务，跳过已停用的日期", () => {
    const state = seedState(now);
    const template = {
      ...state.tasks[0],
      title: "取快递",
      date: today,
      execution: {
        recurrence: {
          seriesId: "daily-pickup",
          frequency: "daily" as const,
          interval: 1,
          until: addDays(today, 1),
        },
      },
    };
    state.tasks = [template];
    const proposal = makeProposal(state, input, capture, now);
    const rows = captureRows(state, proposal);
    expect(rows.map((row) => row.selected)).toEqual([true, false]);
    expect(state.tasks).toEqual([template]);
    rows[1].date = addDays(today, 2);
    expect(duplicateRows(state, rows, today)).toEqual([false, false]);
  });
});

it("清单跳过冲突的指定时间，未勾选的行不占用保存后的预约编号", () => {
  const clock = new Date("2026-11-19T08:00:00");
  const state = seedState(clock);
  state.blocks = [
    { taskId: "t1", date: today, start: 600, end: 660, locked: true },
  ];
  const p = makeProposal(
    state,
    input,
    {
      ...capture,
      steps: [
        { ...first, notes: "10:00 开始" },
        { ...first, title: "取资料", notes: "下午 14：00" },
      ],
    },
    now,
  );
  const rows = captureRows(state, p);
  const drafts = calendarDrafts(state, p, rows, clock);
  expect(Object.keys(drafts)).toEqual([`ai-${p.id}-1`]);
  rows[0].selected = false;
  expect(confirmedAppointments(p, rows, drafts)).toEqual([
    { taskId: `ai-${p.id}-0`, date: today, start: 840, end: 865 },
  ]);
});
it("日历建议避开已有预约、固定时段和预览中的其他行动，并检查日上限", () => {
  const clock = new Date("2026-11-19T08:00:00");
  const state = seedState(clock);
  state.blocks = [
    { taskId: "t1", date: today, start: 540, end: 600, locked: true },
  ];
  state.fixedTimes = [
    { id: "coffee", title: "休息", date: today, start: 610, end: 630 },
  ];
  const a = suggestAppointment(state, today, 30, {}, clock);
  expect(a).toEqual({ date: today, start: "10:30", end: "11:00" });
  const b = suggestAppointment(state, today, 30, { a }, clock);
  expect(b.start).toBe("11:00");
  expect(appointmentProblem(state, { a, b }, undefined, clock)).toBe("");
  expect(appointmentProblem(state, { a, b: a }, undefined, clock)).toContain(
    "时间冲突",
  );
  expect(
    appointmentProblem(
      state,
      { a: { ...a, start: "10:00" } },
      undefined,
      clock,
    ),
  ).toContain("休息");
  expect(suggestAppointment(state, today, 180, { a, b }, clock).start).toBe("");
  expect(appointmentProblem(state, { a }, addDays(today, -1), clock)).toContain(
    "最晚",
  );
});
