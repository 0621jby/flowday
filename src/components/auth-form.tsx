"use client";
import { useEffect, useState } from "react";
import { ArrowRight, Eye, EyeOff, Leaf } from "lucide-react";
import { LocalWorkspaceRepository } from "@/modules/core/repository";
import "./cloud.css";

export function AuthForm({ configured }: { configured: boolean }) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [hasLocalData, setHasLocalData] = useState(false);
  useEffect(() => {
    try {
      setHasLocalData(!!new LocalWorkspaceRepository().loadUserData());
    } catch {}
    if (new URLSearchParams(location.search).has("verification"))
      setMessage(
        "验证链接未能完成登录，请在收到邮件的同一浏览器打开，或尝试使用密码登录。",
      );
  }, []);
  return (
    <main className="auth-shell">
      <section className="panel auth-card">
        <div className="auth-brand">
          <Leaf /> FlowDay.
        </div>
        <h1>{mode === "login" ? "登录 FlowDay" : "注册 FlowDay"}</h1>
        {!configured ? (
          <>
            <p role="status">
              云端服务尚未配置。当前数据仍保存在本浏览器，不会上传。
            </p>
            <a className="button primary" href="/try">
              继续本地体验
            </a>
          </>
        ) : (
          <>
            <div className="auth-tabs">
              <button
                type="button"
                aria-pressed={mode === "login"}
                className={
                  mode === "login" ? "button primary" : "button secondary"
                }
                disabled={busy}
                onClick={() => {
                  setMode("login");
                  setShowPassword(false);
                  setMessage("");
                }}
              >
                登录
              </button>
              <button
                type="button"
                aria-pressed={mode === "signup"}
                className={
                  mode === "signup" ? "button primary" : "button secondary"
                }
                disabled={busy}
                onClick={() => {
                  setMode("signup");
                  setShowPassword(false);
                  setMessage("");
                }}
              >
                注册
              </button>
            </div>
            <form
              data-pwa-watch-form
              data-pwa-update-blocked={busy ? "" : undefined}
              onSubmit={async (e) => {
                e.preventDefault();
                if (busy) return;
                const form = e.currentTarget;
                const data = new FormData(form);
                setBusy(true);
                setMessage("");
                try {
                  const response = await fetch(`/api/auth/${mode}`, {
                    signal: AbortSignal.timeout(25000),
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      email: data.get("email"),
                      password: data.get("password"),
                    }),
                  });
                  const result = await response.json();
                  if (!response.ok) throw new Error(result.error);
                  if (result.authenticated) {
                    window.location.assign("/");
                    return;
                  }
                  form.reset();
                  setMessage(result.message);
                } catch (e) {
                  setMessage(
                    e instanceof Error ? e.message : "网络连接失败，请重试。",
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label>
                邮箱
                <input
                  name="email"
                  type="email"
                  placeholder="name@example.com"
                  autoComplete="email"
                  required
                  maxLength={254}
                  disabled={busy}
                />
              </label>
              <div className="auth-password-field">
                <label htmlFor="auth-password">密码</label>
                <div className="auth-password">
                  <input
                    key={mode}
                    id="auth-password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    placeholder={mode === "login" ? "输入密码" : "设置账户密码"}
                    autoComplete={
                      mode === "login" ? "current-password" : "new-password"
                    }
                    minLength={mode === "signup" ? 12 : 1}
                    maxLength={128}
                    required
                    disabled={busy}
                  />
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={showPassword ? "隐藏密码" : "显示密码"}
                    onClick={() => setShowPassword(!showPassword)}
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>
              {mode === "signup" && (
                <small>至少 12 位，包含字母和数字。请使用独立密码。</small>
              )}
              <button className="button primary" type="submit" disabled={busy}>
                {busy
                  ? "正在处理…"
                  : mode === "login"
                    ? "登录 FlowDay"
                    : "创建账户"}
              </button>
            </form>
            {hasLocalData && (
              <p className="auth-local-notice">
                本地数据不会自动上传。登录后可以预览并确认迁移。
              </p>
            )}
            <a className="text-button auth-try-link" href="/try">
              先不登录，本地体验一下 <ArrowRight size={16} />
            </a>
          </>
        )}
        {message && (
          <p className="cloud-message" role="status">
            {message}
          </p>
        )}
      </section>
    </main>
  );
}
