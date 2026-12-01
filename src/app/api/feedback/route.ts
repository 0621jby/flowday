import { feedbackSchema } from "@/modules/feedback";
import { cloudActor } from "@/lib/supabase/actor";
import { failure, HttpError, json, readJson, sameOrigin } from "@/lib/http";

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const { client } = await cloudActor(request);
    const input = feedbackSchema.safeParse(await readJson(request, 8192));
    if (!input.success)
      throw new HttpError(400, "请填写反馈内容，最多 1200 字。");
    const { error } = await client.rpc("flowday_submit_feedback", {
      p_id: input.data.id,
      p_view: input.data.view,
      p_message: input.data.message,
    });
    if (error?.message === "FEEDBACK_RATE_LIMIT")
      throw new HttpError(429, "反馈提交较频繁，请稍后再试。");
    if (error) throw new HttpError(503, "反馈暂未提交成功，请稍后重试。");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
