import { z } from "zod";
import { supabaseServer } from "@/lib/supabase/server";
import { cloudConfig } from "@/lib/supabase/config";
import { failure, HttpError, json, readJson, sameOrigin } from "@/lib/http";

const credentials = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(128),
});
export async function POST(
  request: Request,
  context: { params: Promise<{ action: string }> },
) {
  try {
    sameOrigin(request);
    if (!cloudConfig())
      throw new HttpError(503, "云端服务尚未配置。当前仍可使用本地版本。");
    const { action } = await context.params;
    if (!["login", "signup", "logout", "forgot", "reset"].includes(action))
      throw new HttpError(404, "操作不存在。");
    const client = await supabaseServer();
    if (action === "logout") {
      const { error } = await client.auth.signOut({ scope: "local" });
      if (error) throw new HttpError(503, "退出未成功，请重试。");
      return json({ ok: true });
    }
    const body = await readJson(request, 4096);
    if (action === "forgot") {
      const input = credentials.pick({ email: true }).safeParse(body);
      if (!input.success) throw new HttpError(400, "请输入有效邮箱。");
      const { error } = await client.auth.resetPasswordForEmail(
        input.data.email,
        {
          redirectTo: new URL(
            "/auth/callback",
            process.env.APP_ORIGIN || request.url,
          ).href,
        },
      );
      if (error?.status === 429)
        throw new HttpError(429, "发送过于频繁，请稍后再试。");
      if (error && (error.status === undefined || error.status >= 500))
        throw new HttpError(503, "暂时无法发送邮件，请稍后再试。");
      return json({
        message:
          "如果邮箱已注册，请查收重置邮件，并用发起重置的浏览器打开链接。",
      });
    }
    if (action === "reset") {
      const input = z
        .object({ password: z.string().min(6).max(128) })
        .safeParse(body);
      if (!input.success)
        throw new HttpError(400, "新密码至少 6 位，最多 128 位。");
      const { data, error } = await client.auth.getUser();
      if (error || !data.user)
        throw new HttpError(401, "重置链接已失效，请重新申请。");
      const result = await client.auth.updateUser(input.data);
      if (result.error)
        throw new HttpError(
          400,
          "无法保存新密码。请换一个符合要求的密码，或重新申请重置链接。",
        );
      return json({ authenticated: true });
    }
    const parsed = credentials.safeParse(body);
    if (!parsed.success)
      throw new HttpError(400, "请输入有效邮箱和密码（最多 128 个字符）。");
    const { email, password } = parsed.data;
    if (action === "signup" && password.length < 6)
      throw new HttpError(400, "密码至少 6 位。");
    const result =
      action === "login"
        ? await client.auth.signInWithPassword({ email, password })
        : await client.auth.signUp({
            email,
            password,
            options: {
              emailRedirectTo: `${process.env.APP_ORIGIN || new URL(request.url).origin}/auth/callback`,
            },
          });
    if (result.error) {
      if (result.error.status === 429)
        throw new HttpError(429, "操作过于频繁，请稍后再试。");
      throw new HttpError(
        400,
        action === "login"
          ? "登录失败，请核对邮箱、密码及邮箱验证状态。"
          : "暂时无法完成注册。请稍后重试；已有账号可直接登录。",
      );
    }
    return json({
      ok: true,
      authenticated: !!result.data.session,
      message: "如果邮箱可用于注册，验证邮件将发送到你的邮箱。验证后回来登录。",
    });
  } catch (e) {
    return failure(e);
  }
}
