"use client";
import { useRef, useState } from "react";
import type { Account } from "@/modules/cloud/client";
import { feedbackMaxLength, type Feedback } from "@/modules/feedback";

export function FeedbackForm({
  account,
  view,
  onSaved,
}: {
  account?: Account;
  view: Feedback["view"];
  onSaved: (message: string) => void;
}) {
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const submission = useRef({ id: "", inFlight: false });
  return (
    <form
      className="feedback-form"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!message.trim() || submission.current.inFlight) return;
        const id = submission.current.id || crypto.randomUUID();
        const feedback: Feedback = { id, view, message: message.trim() };
        submission.current = { id, inFlight: true };
        setSending(true);
        setError("");
        try {
          if (account) {
            const response = await fetch("/api/feedback", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "x-flowday-account": account.id,
              },
              body: JSON.stringify(feedback),
              signal: AbortSignal.timeout(15000),
            });
            const result = await response.json();
            if (!response.ok) {
              setError(
                typeof result.error === "string"
                  ? result.error
                  : "反馈发送失败，请重试。",
              );
              return;
            }
            onSaved("反馈已发送");
          } else {
            localStorage.setItem(
              `flowday.feedback.v1.${id}`,
              JSON.stringify({
                ...feedback,
                createdAt: new Date().toISOString(),
              }),
            );
            onSaved("反馈已保存在此浏览器");
          }
        } catch {
          setError(
            account
              ? "未确认发送成功，内容仍保留，可重试。"
              : "浏览器无法保存反馈，内容仍保留。",
          );
        } finally {
          submission.current.inFlight = false;
          setSending(false);
        }
      }}
    >
      <label className="field">
        反馈内容
        <textarea
          value={message}
          onChange={(event) => {
            submission.current.id = "";
            setMessage(event.target.value);
          }}
          rows={5}
          required
          disabled={sending}
          maxLength={feedbackMaxLength}
          placeholder="哪里卡住了，或者你希望怎么改？"
        />
      </label>
      {!account && <p className="muted">本地体验的反馈保存在此浏览器。</p>}
      {error && (
        <p role="alert" className="execution-hint">
          {error}
        </p>
      )}
      <div className="form-footer">
        <button
          className="button primary"
          type="submit"
          disabled={sending || !message.trim()}
        >
          {sending ? "正在处理…" : account ? "发送反馈" : "保存反馈"}
        </button>
      </div>
    </form>
  );
}
