import { coachFailure, coachSession } from "@/modules/coach/server";
import { verifyProposal } from "@/modules/coach/signing";
import { compileProposal, selectCaptureRows } from "@/modules/coach/proposal";
import { failure, HttpError, json, readJson, sameOrigin } from "@/lib/http";
import { workspaceDelta } from "@/modules/cloud/delta";
import { z } from "zod";
import { applyCalendarChange } from "@/modules/planning/calendar";
import { occurrenceId } from "@/modules/core/recurrence";
import { coachClock } from "@/modules/coach/context";
import { validateWorkspace } from "@/modules/cloud/validation";

const appointments = z
  .array(
    z.object({
      taskId: z.string().min(1).max(128),
      date: z.iso.date(),
      start: z.number().int().min(0).max(1439),
      end: z.number().int().min(1).max(1440),
    }),
  )
  .max(16);

// Only validates the explicit confirmation. Persistence remains in the existing
// workspace use case / /api/workspace transaction; the model has no writer.
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const body = (await readJson(request)) as {
      token?: unknown;
      state?: unknown;
      appointments?: unknown;
      rows?: unknown;
    };
    if (typeof body?.token !== "string")
      throw new HttpError(400, "缺少建议确认凭据。");
    const session = await coachSession(request, body.state);
    const proposal = verifyProposal(session.actor, body.token);
    const preview = compileProposal(
      session.state,
      selectCaptureRows(proposal, body.rows),
    );
    const requested = appointments.safeParse(body.appointments ?? []);
    if (!requested.success)
      throw new HttpError(400, "请填写有效的日历日期、开始和结束时间。");
    const previous = new Set(session.state.tasks.map((task) => task.id));
    const seen = new Set<string>();
    const clock = coachClock(proposal.input.timezone);
    let next = preview.state;
    for (const { taskId, date, start, end } of requested.data) {
      const task = next.tasks.find((item) => item.id === taskId);
      if (
        (proposal.input.mode !== "goal" && proposal.input.mode !== "capture") ||
        (proposal.input.mode === "capture" && task?.date !== date) ||
        !task ||
        previous.has(taskId) ||
        seen.has(taskId) ||
        (proposal.input.latestDate && date > proposal.input.latestDate)
      )
        throw new HttpError(400, "仅可预约本次新增的任务，请核对日期。");
      seen.add(taskId);
      const rule = task.execution?.recurrence;
      next = applyCalendarChange(
        next,
        {
          type: "schedule",
          taskId: rule ? occurrenceId(rule.seriesId, date) : taskId,
          date,
          start,
          end,
        },
        clock.wall,
      );
    }
    if (seen.size) validateWorkspace(next);
    return json({
      changes: workspaceDelta(session.state, next),
      impact: preview.impact,
      revision: proposal.revision,
    });
  } catch (e) {
    try {
      coachFailure(e);
    } catch (safe) {
      return failure(safe);
    }
  }
}
