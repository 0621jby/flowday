import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Clock3,
  CornerDownLeft,
  ListChecks,
  Sprout,
  Square,
} from "lucide-react";
import { chatContextTurns } from "@/modules/coach/schema";
import { guideCopy } from "@/modules/coach/guidance";
import { CoachFlower } from "../workspace/coach-flower";
import { Advice, type Preview } from "./advice";
import type { CoachProps } from "./use-coach";
import "./chat.css";

const openers = [
  [ListChecks, "今天先做哪件事？"],
  [Clock3, "只剩 30 分钟，怎么安排？"],
  [Sprout, "哪些任务可以晚一点做？"],
] as const;

const followUps = [
  "再具体一点，第一步怎么做？",
  "只有 5 分钟呢？",
  "下一步呢？",
  "还有别的办法吗？",
];

type Props = {
  titles: ReadonlySet<string>;
  answers: Preview[];
  text: string;
  current: CoachProps["suggestedTask"];
  pending: boolean;
  error: string;
  canSend: boolean;
  remote: boolean;
  onEdit: (text: string) => void;
  onSend: () => void;
  onCancel: () => void;
  onTransfer?: () => void;
};

function useChatViewport() {
  const pane = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    const backdrop = pane.current?.closest<HTMLElement>(".coach-backdrop");
    if (!viewport || !backdrop) return;
    // On mobile the keyboard can resize the visual viewport alone.
    function resize() {
      if (!backdrop || !viewport || viewport.scale !== 1) return;
      backdrop.style.setProperty("--chat-height", `${viewport.height}px`);
      backdrop.style.setProperty("--chat-top", `${viewport.offsetTop}px`);
      backdrop.toggleAttribute("data-chat-short", viewport.height < 580);
    }
    resize();
    viewport.addEventListener("resize", resize);
    viewport.addEventListener("scroll", resize);
    return () => {
      viewport.removeEventListener("resize", resize);
      viewport.removeEventListener("scroll", resize);
      backdrop.style.removeProperty("--chat-height");
      backdrop.style.removeProperty("--chat-top");
      backdrop.removeAttribute("data-chat-short");
    };
  }, []);
  return pane;
}

export function CoachChat({
  titles,
  answers,
  text,
  current,
  pending,
  error,
  canSend,
  remote,
  onEdit,
  onSend,
  onCancel,
  onTransfer,
}: Props) {
  const pane = useChatViewport();
  const scroll = useRef<HTMLDivElement>(null);
  const latest = useRef<HTMLDivElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const follow = useRef(true);
  const [showLatest, setShowLatest] = useState(false);
  const value = pending ? "" : text;
  const prompts = followUps
    .filter((q) => !answers.some((item) => item.proposal.input.text === q))
    .slice(0, 2);

  useLayoutEffect(() => {
    const input = editor.current;
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${input.scrollHeight}px`;
  }, [value]);

  useLayoutEffect(() => {
    const el = scroll.current;
    if (!el) return;
    if (!answers.length && !pending) {
      el.scrollTop = 0;
      return;
    }
    if (pending) follow.current = true;
    if (!follow.current) return;
    // For a long answer, show the first line rather than skipping to its end.
    const reply = latest.current;
    const end = el.scrollHeight - el.clientHeight;
    const start =
      !pending && reply
        ? el.scrollTop +
          reply.getBoundingClientRect().top -
          el.getBoundingClientRect().top -
          12
        : end;
    el.scrollTop = Math.min(end, start);
    follow.current = end - el.scrollTop < 56;
  }, [answers, pending, error]);

  useEffect(() => {
    const el = scroll.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      if (follow.current && latest.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  function fill(message: string) {
    onEdit(message);
    editor.current?.focus({ preventScroll: true });
  }
  function send() {
    if (!canSend) return;
    editor.current?.focus({ preventScroll: true });
    onSend();
  }

  return (
    <div className="chat-pane" ref={pane}>
      <div className="chat-viewport">
        <div
          className="chat-scroll"
          tabIndex={0}
          aria-label="对话记录"
          role="region"
          ref={scroll}
          onScroll={(event) => {
            const el = event.currentTarget;
            follow.current =
              el.scrollHeight - el.clientHeight - el.scrollTop < 56;
            setShowLatest(!follow.current);
          }}
        >
          {!answers.length && !pending && (
            <div className="chat-welcome">
              <CoachFlower />
              <h3>{guideCopy.ask.label}</h3>
              {current && (
                <button
                  type="button"
                  className="coach-task-prompt"
                  onClick={() =>
                    fill(
                      `「${current.title}」预计 ${current.minutes} 分钟，怎么用 5 分钟开始？`,
                    )
                  }
                >
                  <span>
                    <small>这件事怎么开始？</small>
                    <strong>{current.title}</strong>
                  </span>
                  <CornerDownLeft size={16} aria-hidden="true" />
                </button>
              )}
              <div className="chat-openers">
                {openers.map(([Icon, prompt]) => (
                  <button
                    type="button"
                    key={prompt}
                    onClick={() => fill(prompt)}
                  >
                    <Icon size={16} aria-hidden="true" />
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div
            role="log"
            aria-label="本次对话"
            aria-live="polite"
            aria-relevant="additions"
          >
            {answers.map((item, index) => (
              <div key={item.proposal.id} className="chat-turn">
                <div className="question-bubble" role="article" aria-label="我">
                  {item.proposal.input.text}
                </div>
                <div
                  ref={index === answers.length - 1 ? latest : undefined}
                  className="chat-reply"
                  role="article"
                  aria-label="教练"
                >
                  <CoachFlower />
                  <Advice
                    titles={titles}
                    preview={item}
                    onTransfer={
                      index === answers.length - 1 && !pending
                        ? onTransfer
                        : undefined
                    }
                  />
                </div>
              </div>
            ))}
            {pending && (
              <div className="chat-turn">
                <div className="question-bubble" role="article" aria-label="我">
                  {text.trim()}
                </div>
                <div className="chat-reply">
                  <CoachFlower />
                  <div
                    className="chat-typing"
                    role="status"
                    aria-label="教练正在思考"
                  >
                    <i />
                    <i />
                    <i />
                  </div>
                </div>
              </div>
            )}
          </div>
          {!!answers.length && prompts.length > 0 && !pending && !text && (
            <div className="chat-followups">
              {prompts.map((q) => (
                <button key={q} type="button" onClick={() => fill(q)}>
                  {q}
                </button>
              ))}
            </div>
          )}
        </div>
        {showLatest && answers.length > 0 && (
          <button
            type="button"
            className="chat-latest"
            aria-label="回到最新消息"
            onClick={() => {
              const el = scroll.current;
              if (el) el.scrollTop = el.scrollHeight;
            }}
          >
            <ArrowDown size={17} />
          </button>
        )}
      </div>
      <div className="chat-compose">
        {error && (
          <div className="ai-error" role="alert">
            {error}
          </div>
        )}
        <div className="chat-field">
          <textarea
            ref={editor}
            rows={1}
            aria-label="给 AI 的情况说明"
            placeholder={
              pending
                ? "教练正在思考…"
                : answers.length
                  ? "继续聊聊…"
                  : "给教练发消息…"
            }
            readOnly={pending}
            maxLength={1200}
            value={value}
            enterKeyHint="send"
            onChange={(e) => onEdit(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (
                e.key !== "Enter" ||
                e.shiftKey ||
                e.nativeEvent.isComposing ||
                e.nativeEvent.keyCode === 229
              )
                return;
              e.preventDefault();
              if (!e.repeat) send();
            }}
          />
          {value.length >= 1000 && <small>{value.length}/1200</small>}
          <button
            type="button"
            className="chat-send"
            aria-label={pending ? "停止等待" : "发送"}
            title={
              pending ? "停止等待" : "发送（Enter），换行（Shift + Enter）"
            }
            disabled={!pending && !canSend}
            onClick={pending ? onCancel : send}
          >
            {pending ? (
              <Square size={15} fill="currentColor" />
            ) : (
              <ArrowUp size={21} strokeWidth={2.4} />
            )}
          </button>
        </div>
        <div className="chat-notice">
          <span>对话不会改动任务和日历</span>
          {remote ? (
            <details>
              <summary>追问附最近 {chatContextTurns} 轮 · 数据范围</summary>
              <p>
                模型服务会收到本次问题、最近 {chatContextTurns}{" "}
                轮问答、可用时间、相关任务（最多 40 项）、目标（最多 8
                个）、排程及已授权分享的数据。
              </p>
            </details>
          ) : (
            <span>追问附最近 {chatContextTurns} 轮</span>
          )}
        </div>
      </div>
    </div>
  );
}
