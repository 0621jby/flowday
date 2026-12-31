import { useEffect, useRef, useState } from "react";
import { formatDuration } from "@/modules/core/format";
import type { DoodleStroke } from "@/modules/core/model";
import { parseDay } from "@/modules/planning/calendar";
import { paintLandscape } from "./footprint-landscape";
import { Modal } from "./workspace/dialog";

export type Footprint = {
  date: string;
  mood: string;
  text: string;
  drawing: DoodleStroke[];
  stats?: {
    completed: number;
    focused: number;
    repeatCompleted?: number;
    repeatSkipped?: number;
    habitGoals?: string[];
    periods?: { label: string; completed: number; focusMinutes: number }[];
  };
};

function textLines(
  context: CanvasRenderingContext2D,
  text: string,
  width: number,
  limit: number,
) {
  const lines = [""];
  const segments = new Intl.Segmenter("zh-CN", {
    granularity: "grapheme",
  }).segment(text);
  for (const { segment } of segments) {
    const last = lines.length - 1;
    const combined = lines[last] + segment;
    if (/\r?\n/.test(segment) || context.measureText(combined).width > width) {
      if (lines.length === limit) {
        let end = lines[last].trimEnd();
        while (context.measureText(`${end}…`).width > width)
          end = Array.from(end).slice(0, -1).join("");
        lines[last] = `${end}…`;
        break;
      }
      lines.push(/\s/.test(segment) ? "" : segment);
    } else lines[last] = combined;
  }
  return lines;
}

function drawFootprint(
  context: CanvasRenderingContext2D,
  { date, mood, text, drawing, stats }: Footprint,
) {
  const serif = '"Noto Serif SC", "Songti SC", SimSun, Georgia, serif';
  const sans = '"Microsoft YaHei", "PingFang SC", sans-serif';
  context.scale(2, 2);
  const c = context;
  const note = text.trim();
  c.font = `21px ${serif}`;
  const lines = note ? textLines(c, note, 508, drawing.length ? 5 : 14) : [];
  const habitRows =
    stats?.repeatCompleted || stats?.repeatSkipped
      ? stats.habitGoals?.length
        ? 2
        : 1
      : 0;
  const height =
    lines.length * 28 + (drawing.length ? 270 : 0) + habitRows * 26;
  const roomy = height < 220;
  const metricH = roomy ? 122 : 94;
  const periods = stats?.periods;
  const periodH = periods?.length === 3 && height < 350 ? (roomy ? 91 : 74) : 0;
  const landscapeH = Math.min(475, 734 - height - metricH - periodH);
  c.fillStyle = "#fdfbf2";
  c.fillRect(0, 0, 600, 800);
  paintLandscape(c, landscapeH);
  const label = (
    value: string,
    x: number,
    y: number,
    font: string,
    color: string,
    width = 516,
  ) => {
    c.fillStyle = color;
    c.font = font;
    c.fillText(value, x, y, width);
  };
  const rule = (y: number) => {
    c.fillStyle = "#cbd8c8";
    c.fillRect(42, y, 516, 1);
  };
  const ink = "#153e35";
  const muted = "#486c60";
  const weekday = parseDay(date).toLocaleDateString("zh-CN", {
    weekday: "long",
  });
  const dateY = Math.min(98, landscapeH * 0.23);
  const big = landscapeH >= 282;
  label(
    date.replaceAll("-", "."),
    38,
    dateY,
    `bold ${big ? 56 : 39}px Georgia,serif`,
    ink,
    315,
  );
  label(
    weekday + "   ·   " + mood,
    42,
    dateY + (big ? 40 : 28),
    `500 ${big ? 21 : 17}px ${sans}`,
    ink,
    262,
  );
  let y = landscapeH;
  label("完成记录", 42, y + 32, `18px ${sans}`, muted);
  label("专注时长", 261, y + 32, `18px ${sans}`, muted);
  const metricY = y + (roomy ? 88 : 74);
  const metricFont = `600 ${roomy ? 43 : 33}px ${sans}`;
  label(String(stats?.completed ?? "—"), 42, metricY, metricFont, ink, 136);
  const doneWidth = Math.min(
    136,
    c.measureText(String(stats?.completed ?? "—")).width,
  );
  label("次", 52 + doneWidth, metricY, `18px ${sans}`, muted);
  label(
    stats ? formatDuration(stats.focused) : "—",
    261,
    metricY,
    `600 ${roomy ? 36 : 30}px ${sans}`,
    ink,
    296,
  );
  c.fillStyle = "#d3ddcf";
  c.fillRect(222, y + 20, 1, metricH - 40);
  y += metricH;
  rule(y);
  if (periodH && periods) {
    periods.forEach((slot, i) => {
      const x = 42 + i * 175;
      c.fillStyle = ["#cd8244", "#4c9475", "#6876ac"][i];
      c.beginPath();
      c.arc(x + 6, y + 24, 5.5, 0, Math.PI * 2);
      c.fill();
      label(slot.label, x + 21, y + 30, `17px ${sans}`, muted);
      label(
        `${slot.completed} 次 · ${formatDuration(slot.focusMinutes)}`,
        x,
        y + (roomy ? 63 : 56),
        `600 18px ${sans}`,
        ink,
        162,
      );
    });
    y += periodH;
    rule(y);
  }
  if (habitRows && stats) {
    y += 26;
    label(
      `重复行动    打卡 ${stats.repeatCompleted ?? 0} 次   ·   跳过 ${stats.repeatSkipped ?? 0} 次`,
      42,
      y,
      `17px ${sans}`,
      muted,
    );
    if (stats.habitGoals?.length) {
      c.font = `16px ${sans}`;
      label(
        textLines(c, stats.habitGoals.join(" · "), 514, 1)[0],
        42,
        (y += 26),
        c.font,
        muted,
      );
    }
  }
  y += 10;
  for (const line of lines) label(line, 42, (y += 28), `21px ${serif}`, ink);
  rule(756);
  label("FlowDay.", 42, 785, "bold 23px Georgia, serif", ink);
  c.fillStyle = "#9baf90";
  for (let i = 0; i < 3; i++) {
    c.beginPath();
    c.ellipse(524 + i * 14, 777, 4, 8, 0.78, 0, Math.PI * 2);
    c.fill();
  }
  if (!drawing.length) return;
  c.save();
  c.translate(76, y + 9);
  c.beginPath();
  c.roundRect(0, 0, 448, 269, 12);
  c.clip();
  c.fillStyle = "#f5f2e8";
  c.fillRect(0, 0, 448, 269);
  c.scale(0.448, 0.448);
  for (const { color, size, points } of drawing) {
    context.beginPath();
    const [x, y] = points[0];
    if (points.length === 1) {
      context.fillStyle = color;
      context.arc(x, y, size / 2, 0, 2 * Math.PI);
      context.fill();
      continue;
    }
    context.lineCap = context.lineJoin = "round";
    context.strokeStyle = color;
    context.lineWidth = size;
    context.moveTo(x, y);
    for (const [x, y] of points.slice(1)) context.lineTo(x, y);
    context.stroke();
  }
  context.restore();
}

export function FootprintCard({
  data,
  onClose,
}: {
  data: Footprint;
  onClose: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [url, setUrl] = useState("");
  const [error, setError] = useState(false);
  useEffect(() => {
    const node = canvas.current;
    const context = node?.getContext("2d");
    if (!node || !context) {
      setError(true);
      return;
    }
    let disposed = false;
    let preview = "";
    context.resetTransform();
    drawFootprint(context, data);
    node.toBlob((blob) => {
      if (disposed) return;
      if (!blob) {
        setError(true);
        return;
      }
      preview = URL.createObjectURL(blob);
      setUrl(preview);
    }, "image/png");
    return () => {
      disposed = true;
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [data]);
  return (
    <Modal title="足迹卡预览" onClose={onClose} portal>
      <div className="footprint-preview">
        <canvas
          ref={canvas}
          width={1200}
          height={1600}
          role="img"
          aria-label={`${data.date} 足迹卡`}
        />
        {url && (
          <a
            className="button primary"
            tabIndex={0}
            href={url}
            download={`FlowDay-${data.date}.png`}
          >
            保存图片（PNG）
          </a>
        )}
        {error && <p role="alert">无法生成图片，请关闭预览后重试。</p>}
      </div>
    </Modal>
  );
}
