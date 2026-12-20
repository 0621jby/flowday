import { useEffect, useRef, useState } from "react";
import { Check, Pause, Play, Volume2 } from "lucide-react";
import {
  createAmbientAudio,
  type AmbientSound,
} from "@/modules/core/ambient-audio";
import { formatTimer } from "@/modules/core/format";
import type { AppState, Task } from "@/modules/core/model";
import { focusSeconds } from "@/modules/core/execution";
import { Modal } from "./dialog";
import { PaperRing } from "./paper-art";
import { PlantArt } from "./rhythm-plant";
import { stageForFocus, type PlantDay } from "@/modules/core/rhythm-plant";

type Session = NonNullable<AppState["session"]>;

function useElapsed(session: Session) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!session.running) return;
    const refresh = () => {
      if (!document.hidden) tick((value) => value + 1);
    };
    const timer = window.setInterval(refresh, 1000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [session.running]);
  return focusSeconds(session, Date.now());
}

export function SessionTime({
  session,
  day,
  title,
}: {
  session: Session;
  day: PlantDay;
  title: string;
}) {
  const elapsed = useElapsed(session);
  const stage = stageForFocus(day, elapsed);
  return (
    <>
      <PlantArt key={stage} stage={stage} className="mini-plant" />
      <span>{title}</span>
      <strong>
        {!session.running && "已暂停 · "}
        {formatTimer(elapsed)}
      </strong>
    </>
  );
}

export function FocusZen({
  task,
  day,
  session,
  saving,
  onClose,
  onToggle,
  onComplete,
  onStop,
}: {
  task: Task;
  day: PlantDay;
  session: Session;
  saving: boolean;
  onClose: () => void;
  onToggle: () => void;
  onComplete: () => void;
  onStop: () => void;
}) {
  const { running } = session;
  const elapsed = useElapsed(session);
  const [warmupStart, setWarmupStart] = useState<number | null>(null);
  const [sound, setSound] = useState<AmbientSound | "off">("off");
  const [level, setLevel] = useState(35);
  const [audioError, setAudioError] = useState(false);
  const audio = useRef<ReturnType<typeof createAmbientAudio> | null>(null);
  useEffect(
    () => () => {
      const playback = audio.current;
      audio.current = null;
      playback?.close();
    },
    [],
  );

  async function chooseSound(next: AmbientSound | "off") {
    setAudioError(false);
    if (next === "off") {
      audio.current?.close();
      audio.current = null;
      setSound("off");
      return;
    }
    let playback;
    try {
      playback = audio.current ?? createAmbientAudio();
      audio.current = playback;
      playback.setSound(next);
      playback.setVolume(level / 100);
      setSound(next);
      await playback.resume();
    } catch {
      if (audio.current !== (playback ?? null)) return;
      playback?.close();
      audio.current = null;
      setSound("off");
      setAudioError(true);
    }
  }

  const remaining =
    warmupStart === null ? null : Math.max(0, 300 - (elapsed - warmupStart));
  const warmingUp = remaining !== null && remaining > 0;
  const overtime = elapsed >= task.minutes * 60;
  const stage = stageForFocus(day, elapsed);
  return (
    <Modal title="此刻，只做这一件事" fullscreen onClose={onClose}>
      <div className="focus-zen">
        <div className="focus-zen-heading">
          <h2>{task.title}</h2>
          {task.notes && <p>{task.notes}</p>}
        </div>
        <div
          className="focus-dial"
          data-breathing={(overtime && running && !warmingUp) || undefined}
        >
          <PaperRing
            progress={
              warmingUp
                ? (300 - remaining) / 300
                : elapsed / (task.minutes * 60)
            }
          />
          <div className="focus-clock">
            <PlantArt key={stage} stage={stage} className="focus-plant" />
            <span>
              {warmingUp ? "起步剩余" : running ? "正在专注" : "已暂停"}
            </span>
            <strong
              className="timer"
              aria-label={warmingUp ? "起步倒计时" : "已专注时间"}
            >
              {formatTimer(warmingUp ? remaining : elapsed)}
            </strong>
            {warmingUp && <small>已专注 {formatTimer(elapsed)}</small>}
          </div>
        </div>
        {remaining === 0 && (
          <p className="focus-encouragement" role="status">
            已经跨过最难的开头了。可以接着做，也可以在这里休息。
          </p>
        )}
        <label className="focus-warmup">
          <input
            type="checkbox"
            checked={warmupStart !== null}
            onChange={(event) =>
              setWarmupStart(event.target.checked ? elapsed : null)
            }
          />
          先做 5 分钟
        </label>
        <div className="focus-controls">
          <button
            type="button"
            className="button secondary"
            disabled={saving}
            onClick={onToggle}
          >
            {running ? <Pause size={17} /> : <Play size={17} />}
            {running ? "暂停" : "继续"}
          </button>
          <button
            type="button"
            className="button primary"
            disabled={saving}
            onClick={onComplete}
          >
            <Check size={17} />{" "}
            {task.execution?.occurrence ? "完成本次打卡" : "完成任务"}
          </button>
        </div>
        <button
          type="button"
          className="button secondary"
          disabled={saving}
          onClick={onStop}
        >
          结束本次专注，保留任务
        </button>
        <div className="focus-audio">
          <Volume2 size={17} aria-hidden="true" />
          <label>
            环境音
            <select
              value={sound}
              onChange={(event) =>
                void chooseSound(event.target.value as AmbientSound | "off")
              }
            >
              <option value="off">关闭</option>
              <option value="rain">细雨</option>
              <option value="wind">林风</option>
            </select>
          </label>
          <label>
            音量
            <input
              type="range"
              min="0"
              max="100"
              value={level}
              disabled={sound === "off"}
              onChange={(event) => {
                const next = Number(event.target.value);
                setLevel(next);
                audio.current?.setVolume(next / 100);
              }}
            />
          </label>
        </div>
        {audioError && <p role="status">环境音无法播放，可继续专注。</p>}
      </div>
    </Modal>
  );
}
