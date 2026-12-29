"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import type { Task } from "@/modules/core/model";
import {
  photoThumbs,
  preparePhoto,
  readPhoto,
  writePhoto,
} from "@/modules/core/task-photos";
import { Modal } from "./dialog";
import "./task-photos.css";

type Target = Pick<Task, "id" | "title">;
type Preferences = { enabled: boolean; calendar: boolean };
const defaults = { enabled: true, calendar: true };
const Photos = createContext<{
  thumbs: Map<string, Blob>;
  preferences: Preferences;
  change: (next: Preferences) => void;
  choose: (task: Target) => void;
  open: (task: Target) => void;
  busy: boolean;
} | null>(null);

function readPreferences(key: string) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    return {
      enabled: saved?.enabled !== false,
      calendar: saved?.calendar !== false,
    };
  } catch {
    return defaults;
  }
}

function LocalImage({ blob, alt }: { blob: Blob; alt: string }) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(blob);
    ref.current!.src = url;
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  return <img ref={ref} alt={alt} draggable={false} />;
}

export function TaskPhotosProvider({
  owner,
  children,
  notify,
}: {
  owner: string;
  children: ReactNode;
  notify: (text: string) => void;
}) {
  const key = "flowday.photos." + owner;
  const [preferences, setPreferences] = useState(() => readPreferences(key));
  const [thumbs, setThumbs] = useState(new Map<string, Blob>());
  const [storage, setStorage] = useState<"loading" | "ready" | "blocked">(
    "loading",
  );
  const [target, setTarget] = useState<Target>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const upload = useRef<Target | null>(null);
  const channel = useRef<BroadcastChannel | undefined>(undefined);
  const version = useRef(0);

  useEffect(() => {
    async function refresh() {
      const ticket = ++version.current;
      try {
        const items = await photoThumbs(owner);
        if (ticket !== version.current) return;
        setThumbs(new Map(items.map(({ taskId, thumb }) => [taskId, thumb])));
        setStorage("ready");
      } catch {
        if (ticket === version.current) setStorage("blocked");
      }
    }
    function sync(event: StorageEvent) {
      if (event.key === key) {
        setPreferences(readPreferences(key));
        setTarget(undefined);
      }
    }
    void refresh();
    window.addEventListener("storage", sync);
    try {
      channel.current = new BroadcastChannel(key);
      channel.current.onmessage = (event) => {
        setTarget((current) =>
          current?.id === event.data ? undefined : current,
        );
        void refresh();
      };
    } catch {
      // Cross-tab updates are optional in private browsing.
    }
    return () => {
      version.current++;
      window.removeEventListener("storage", sync);
      channel.current?.close();
      channel.current = undefined;
    };
  }, [key, owner]);

  function change(next: Preferences) {
    setPreferences(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      notify("浏览器无法保存照片偏好，本次使用仍然生效。");
    }
  }
  function choose(task: Target) {
    if (!input.current || busy) return;
    if (storage === "blocked") {
      setError("无法访问本机照片。请允许此网站使用浏览器存储后刷新。");
      return;
    }
    upload.current = task;
    input.current.value = "";
    input.current.click();
  }
  async function save(task: Target, file: File | null) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const image = file && (await preparePhoto(file));
      await writePhoto(owner, task.id, image);
      version.current++;
      setThumbs((current) => {
        const next = new Map(current);
        if (image) next.set(task.id, image.thumb);
        else next.delete(task.id);
        return next;
      });
      channel.current?.postMessage(task.id);
      setTarget((current) => (current?.id === task.id ? undefined : current));
      notify(image ? "照片已保存在此浏览器" : "已移除本机照片");
    } catch (reason) {
      setError(
        reason instanceof Error && !(reason instanceof DOMException)
          ? reason.message
          : "照片未保存，请检查浏览器的存储权限和剩余空间。",
      );
    } finally {
      setBusy(false);
    }
  }
  const close = () => {
    setTarget(undefined);
    setError("");
  };
  return (
    <Photos.Provider
      value={{
        thumbs,
        preferences,
        change,
        choose,
        open: setTarget,
        busy: busy || storage === "loading",
      }}
    >
      {children}
      <input
        ref={input}
        hidden
        type="file"
        accept="image/jpeg,image/png,image/webp"
        aria-label="选择任务照片"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          const task = upload.current;
          event.currentTarget.value = "";
          upload.current = null;
          if (file && task) void save(task, file);
        }}
      />
      {(target || error) && (
        <Modal portal title="任务照片" onClose={close}>
          {error && (
            <p className="photo-error" role="alert">
              {error}
            </p>
          )}
          {target && (
            <PhotoPreview
              owner={owner}
              task={target}
              onRemove={() => void save(target, null)}
            />
          )}
        </Modal>
      )}
    </Photos.Provider>
  );
}

function PhotoPreview({
  owner,
  task,
  onRemove,
}: {
  owner: string;
  task: Target;
  onRemove: () => void;
}) {
  const { choose, busy } = useContext(Photos)!;
  const [photo, setPhoto] = useState<Blob | null>();
  const [confirm, setConfirm] = useState(false);
  const [zoom, setZoom] = useState(false);
  useEffect(() => {
    let active = true;
    void readPhoto(owner, task.id)
      .then((data) => {
        if (active) setPhoto(data ?? null);
      })
      .catch(() => {
        if (active) setPhoto(null);
      });
    return () => {
      active = false;
    };
  }, [owner, task.id]);
  return (
    <div className="photo-preview">
      <h3>{task.title}</h3>
      {photo ? (
        <div className="photo-scroll">
          <button
            type="button"
            aria-label={zoom ? "缩小照片" : "放大照片"}
            onClick={() => setZoom(!zoom)}
            data-zoom={zoom || undefined}
          >
            <LocalImage blob={photo} alt={task.title} />
          </button>
        </div>
      ) : (
        <p role="status">
          {photo === null ? "无法读取此照片，可重新选择。" : "正在读取照片…"}
        </p>
      )}
      {confirm ? (
        <>
          <p>从此浏览器移除照片后无法恢复，任务和日程会保留。</p>
          <div className="photo-actions">
            <button
              type="button"
              className="button secondary"
              onClick={() => setConfirm(false)}
            >
              取消
            </button>
            <button
              type="button"
              className="button danger"
              disabled={busy}
              onClick={onRemove}
            >
              确认移除
            </button>
          </div>
        </>
      ) : (
        <div className="photo-actions">
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={() => setConfirm(true)}
          >
            <Trash2 size={15} />
            移除照片
          </button>
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={() => choose(task)}
          >
            更换照片
          </button>
        </div>
      )}
    </div>
  );
}

export function TaskPhoto({
  task,
  calendar = false,
  slot,
  tapHandlers,
}: {
  task: Target;
  calendar?: boolean;
  slot?: { top: number; height: number };
  tapHandlers?: ButtonHTMLAttributes<HTMLButtonElement>;
}) {
  const photos = useContext(Photos);
  if (!photos?.preferences.enabled) return null;
  const thumb = photos.thumbs.get(task.id);
  if (calendar && (!thumb || !photos.preferences.calendar)) return null;
  const label = thumb
    ? `查看 ${task.title} 的照片`
    : `为 ${task.title} 添加照片`;
  return (
    <button
      type="button"
      className={calendar ? "calendar-photo" : "task-photo"}
      disabled={!thumb && photos.busy}
      style={
        slot && {
          top: slot.top + slot.height / 2,
          height: Math.min(36, slot.height - 2),
        }
      }
      title={label}
      aria-label={label}
      {...tapHandlers}
      onMouseDown={calendar ? (event) => event.preventDefault() : undefined}
      onClick={(event) => {
        event.stopPropagation();
        event.currentTarget.focus({ preventScroll: true });
        if (thumb) photos.open(task);
        else photos.choose(task);
      }}
    >
      {thumb ? (
        <LocalImage blob={thumb} alt="" />
      ) : (
        <ImagePlus size={16} aria-hidden />
      )}
    </button>
  );
}

export function PhotoRetention({ taskIds }: { taskIds: string[] }) {
  const photos = useContext(Photos);
  if (!photos || !taskIds.some((id) => photos.thumbs.has(id))) return null;
  return (
    <p className="dialog-description">
      照片仍保存在此浏览器，可在设置的「任务照片」中移除。
    </p>
  );
}

export function PhotoSettings({ tasks }: { tasks: Task[] }) {
  const { preferences, thumbs, change, open } = useContext(Photos)!;
  const [expanded, setExpanded] = useState(false);
  const byId = expanded && new Map(tasks.map((task) => [task.id, task]));
  return (
    <section className="panel integration-panel photo-settings">
      <h2>任务照片</h2>
      <label>
        显示任务照片和添加入口
        <input
          type="checkbox"
          checked={preferences.enabled}
          onChange={(event) =>
            change({ ...preferences, enabled: event.target.checked })
          }
        />
      </label>
      <label>
        在日历中显示照片
        <input
          type="checkbox"
          checked={preferences.enabled && preferences.calendar}
          disabled={!preferences.enabled}
          onChange={(event) =>
            change({ ...preferences, calendar: event.target.checked })
          }
        />
      </label>
      <p>
        照片仅存此浏览器，按账号隔离，不随任务同步或导出。删除任务仍保留照片，清除浏览器数据后无法恢复。
      </p>
      {thumbs.size > 0 && (
        <details onToggle={(event) => setExpanded(event.currentTarget.open)}>
          <summary>管理本机照片（{thumbs.size} 张）</summary>
          <div>
            {byId &&
              Array.from(thumbs, ([id, thumb], index) => {
                const task = byId.get(id) ?? {
                  id,
                  title: `本机照片 ${index + 1}`,
                };
                return (
                  <button
                    key={id}
                    type="button"
                    className="task-photo"
                    aria-label={`查看 ${task.title} 的照片`}
                    onClick={() => open(task)}
                  >
                    <LocalImage blob={thumb} alt="" />
                  </button>
                );
              })}
          </div>
        </details>
      )}
    </section>
  );
}
