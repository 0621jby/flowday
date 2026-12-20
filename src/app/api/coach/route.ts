import { coachInputSchema, type CoachAdvice } from "@/modules/coach/schema";
import { coachFailure, coachSession } from "@/modules/coach/server";
import {
  createProvider,
  PROMPT_VERSION,
  providerConfig,
} from "@/modules/coach/provider";
import {
  applyCoachGrowth,
  buildCoachContext,
  coachClock,
} from "@/modules/coach/context";
import { interpretTaskIntent } from "@/modules/coach/task-intent";
import { compileProposal, makeProposal } from "@/modules/coach/proposal";
import { hash, signProposal, verifyProposal } from "@/modules/coach/signing";
import { finish, reserve } from "@/modules/coach/limits";
import { failure, HttpError, json, readJson, sameOrigin } from "@/lib/http";
import { ModelCallError } from "@/modules/coach/completion-provider";

export async function GET() {
  try {
    const c = providerConfig();
    return json({ mode: c.mode, model: c.model, ready: true });
  } catch {
    return json({ mode: "unavailable", ready: false });
  }
}
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const raw = await readJson(request);
    const body = raw as { input?: unknown; state?: unknown };
    const parsed = coachInputSchema.safeParse(body?.input);
    if (!parsed.success)
      throw new HttpError(400, "请填写具体情况，输入上限1200字。");
    const input = parsed.data;
    const session = await coachSession(request, body.state, input);
    const context = buildCoachContext(session.state, input, !session.client);
    const intent =
      input.mode === "plan"
        ? interpretTaskIntent(
            session.state,
            input.text,
            coachClock(input.timezone),
          )
        : null;
    if (intent) {
      const action = "action" in intent ? intent.action : undefined;
      const advice: CoachAdvice = {
        analysis: action
          ? "已识别一项明确的任务操作。"
          : "任务操作需要补充信息。",
        recommendation: action
          ? "核对下方改动后确认。"
          : "补充任务名称或时间后重试。",
        adjustPlan: false,
        clarifications: "question" in intent ? [intent.question] : [],
        hypotheses: [],
        goalTitle: null,
        goalDescription: null,
        stages: [],
        steps: [],
        moves: [],
        scheduleTaskIds: [],
        cautions: [],
      };
      const proposal = {
        ...makeProposal(session.state, input, advice),
        taskAction: action,
      };
      const preview = action
        ? compileProposal(session.state, proposal)
        : { impact: [], hasChanges: false };
      return json({
        proposal,
        token: signProposal(session.actor, proposal),
        impact: preview.impact,
        hasChanges: preview.hasChanges,
        profile: context.profile,
        mode: "rules",
        model: null,
        usage: {
          inputTokens: 0,
          outputTokens: 0,
          estimatedCostUsd: 0,
          providerCalls: 0,
        },
        cached: false,
      });
    }
    if (session.client || context.growth)
      applyCoachGrowth(
        context,
        session.client ? session.growth : context.growth,
      );
    if (
      input.choices?.includes("profile-summary") &&
      !context.growth &&
      input.text.length < 2 &&
      !context.reviews.length
    )
      throw new HttpError(
        400,
        "没有可用于周报的近 7 天记录。请补充本周进展后重试，本次未调用模型。",
      );
    const provider = createProvider();
    while (JSON.stringify(context).length > 14000 && context.tasks.length > 1)
      context.tasks.pop();
    context.blocks = context.blocks.filter((b) =>
      context.tasks.some((t) => t.id === b.taskId),
    );
    const requestHash = hash({
      actor: session.actor,
      revision: session.state.revision,
      input,
      context: { ...context, nowMinute: undefined, planLoad: undefined },
      prompt: PROMPT_VERSION,
      provider: provider.name,
      model: provider.model,
    });
    const reservation = await reserve(
      session,
      requestHash,
      provider.name,
      provider.model,
    );
    if (reservation.cached) {
      const cached = reservation.cached as { token: string };
      const proposal = verifyProposal(session.actor, cached.token);
      compileProposal(session.state, proposal);
      return json({ ...(reservation.cached as object), cached: true });
    }
    let usage = null;
    try {
      const result = await provider.generate(input, context);
      usage = {
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        estimatedCostUsd: result.estimatedCostUsd,
        providerCalls: result.providerCalls,
      };
      const proposal = makeProposal(session.state, input, result.advice);
      const preview = compileProposal(session.state, proposal);
      const response = {
        proposal,
        token: signProposal(session.actor, proposal),
        impact: preview.impact,
        hasChanges: preview.hasChanges,
        profile: context.profile,
        mode: provider.name,
        model: provider.model,
        usage,
        cached: false,
      };
      await finish(session, reservation.id, response, usage);
      return json(response);
    } catch (e) {
      if (e instanceof ModelCallError) usage = e.usage;
      await finish(session, reservation.id, null, usage).catch(() => {});
      throw e;
    }
  } catch (e) {
    try {
      coachFailure(e);
    } catch (safe) {
      return failure(safe);
    }
  }
}
