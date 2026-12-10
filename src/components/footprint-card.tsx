import { useEffect, useRef, useState } from "react";
import { formatDuration } from "@/modules/core/format";
import type { DoodleStroke } from "@/modules/core/model";
import { parseDay } from "@/modules/planning/calendar";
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
  const paper = context.createLinearGradient(0, 0, 600, 800);
  paper.addColorStop(0, "#f9f6eb");
  paper.addColorStop(1, "#eae8d9");
  context.fillStyle = paper;
  context.fillRect(0, 0, 600, 800);
  context.strokeStyle = "#b4bb9f";
  context.strokeRect(24, 24, 552, 752);
  context.fillStyle = "#53634d";
  context.font = `600 23px ${serif}`;
  context.fillText("FlowDay.", 52, 74);
  context.textAlign = "right";
  context.font = `18px ${sans}`;
  context.fillText(
    parseDay(date).toLocaleDateString("zh-CN", { weekday: "long" }),
    548,
    74,
  );
  context.textAlign = "left";
  context.fillStyle = "#263e31";
  context.font = `600 51px ${serif}`;
  context.fillText(date.replaceAll("-", "."), 52, 139);
  context.font = `18px ${sans}`;
  context.fillText(mood, 53, 178);
  context.strokeStyle = "#abb497";
  context.beginPath();
  context.moveTo(52, 201);
  context.lineTo(548, 201);
  context.stroke();
  context.font = `20px ${sans}`;
  context.fillText(`完成记录  ${stats?.completed ?? "—"} 次`, 52, 244);
  context.fillText(
    `专注  ${stats ? formatDuration(stats.focused) : "—"}`,
    265,
    244,
  );
  context.fillStyle = "#344d3b";
  if (stats?.repeatCompleted || stats?.repeatSkipped) {
    context.font = `16px ${sans}`;
    context.fillText(
      `重复行动 · 打卡 ${stats.repeatCompleted ?? 0} 次 · 跳过 ${stats.repeatSkipped ?? 0} 次`,
      52,
      274,
    );
    if (stats.habitGoals?.length)
      context.fillText(stats.habitGoals.join(" · "), 52, 298, 496);
  }
  context.font = `21px ${serif}`;
  textLines(context, text.trim(), 496, drawing.length ? 5 : 14).forEach(
    (line, index) => {
      context.fillText(line, 52, 326 + index * 30);
    },
  );
  if (!drawing.length) return;
  context.fillStyle = "#fcf9f0";
  context.fillRect(76, 460, 448, 269);
  context.strokeStyle = "#bcc3ac";
  context.strokeRect(76, 460, 448, 269);
  context.save();
  context.beginPath();
  context.rect(76, 460, 448, 269);
  context.clip();
  context.translate(76, 460);
  context.scale(0.448, 0.448);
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
