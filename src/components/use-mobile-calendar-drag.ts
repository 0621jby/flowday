import {
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type MouseEvent,
} from "react";
import type { AppState } from "@/modules/core/model";
import type { CalendarTaskOption } from "@/modules/planning/calendar-task-pool";

type Source =
  | { kind: "pool"; option: CalendarTaskOption; confirm?: boolean }
  | { kind: "move" | "resize"; block: AppState["blocks"][number] };
type Gesture = {
  source: Source;
  button: HTMLButtonElement;
  pointer: number;
  originX: number;
  originY: number;
  x: number;
  y: number;
  offset: number;
  frame: number;
  moved: boolean;
};
type Target = number | "return" | null;
type Preview = { source: Source; target: Target };

export function useMobileCalendarDrag(
  date: string,
  revision: number,
  nextMinute: (y: number) => number,
  onDrop: (source: Source, target: Exclude<Target, null>) => void,
) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);
  const lane = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLElement>(null);

  function clear() {
    const g = gesture.current;
    if (!g) return;
    gesture.current = null;
    cancelAnimationFrame(g.frame);
    g.button.removeAttribute("data-dragging");
    if (g.button.hasPointerCapture(g.pointer))
      g.button.releasePointerCapture(g.pointer);
    setPreview(null);
  }
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") clear();
    };
    window.addEventListener("blur", clear);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("blur", clear);
      window.removeEventListener("keydown", escape);
      clear();
    };
  }, [date, revision]);

  function targetAt(g: Gesture): Target {
    const hit = document.elementFromPoint(g.x, g.y);
    const track = lane.current;
    if (!track || !hit) return null;
    if (
      g.source.kind === "move" &&
      rail.current &&
      hit.closest(".mobile-arrange-grid") ===
        track.closest(".mobile-arrange-grid") &&
      g.x >= rail.current.getBoundingClientRect().left
    )
      return "return";
    if (!track.contains(hit)) return null;
    const y = g.y - track.getBoundingClientRect().top - g.offset;
    if (g.source.kind === "pool") {
      const slot = hit.closest<HTMLButtonElement>(".mobile-slot");
      return slot ? slotMinute(slot, g.y) : null;
    }
    return nextMinute(y);
  }

  function start(event: PointerEvent<HTMLButtonElement>, source: Source) {
    if (
      gesture.current ||
      !event.isPrimary ||
      event.button !== 0 ||
      !lane.current
    )
      return;
    const button = event.currentTarget;
    const { clientX: x, clientY: y, pointerId: pointer } = event;
    button.setPointerCapture(pointer);
    const box = button.getBoundingClientRect();
    const g: Gesture = {
      source,
      button,
      pointer,
      originX: x,
      originY: y,
      x,
      y,
      frame: 0,
      moved: false,
      offset:
        source.kind === "pool"
          ? 0
          : y - (source.kind === "resize" ? box.bottom : box.top),
    };
    gesture.current = g;
  }

  function tick(g: Gesture) {
    if (gesture.current !== g) return;
    if (!g.button.isConnected || !lane.current) return clear();
    g.frame = 0;
    const bounds = lane.current.getBoundingClientRect();
    if (g.x >= bounds.left && g.x <= bounds.right) {
      const delta = g.y < 54 ? -7 : g.y > window.innerHeight - 100 ? 7 : 0;
      if (delta) {
        const before = window.scrollY;
        window.scrollBy({ top: delta, behavior: "instant" });
        if (window.scrollY !== before)
          g.frame = requestAnimationFrame(() => tick(g));
      }
    }
    const target = targetAt(g);
    setPreview((old) =>
      old && old.source === g.source && old.target === target
        ? old
        : { source: g.source, target },
    );
  }

  function move(event: PointerEvent) {
    const g = gesture.current;
    if (!g || g.pointer !== event.pointerId) return;
    g.x = event.clientX;
    g.y = event.clientY;
    // One five-minute step occupies about five CSS pixels.
    if (!g.moved && Math.hypot(g.originX - g.x, g.originY - g.y) >= 5) {
      g.moved = true;
      suppressClick.current = true;
      g.button.setAttribute("data-dragging", "true");
    }
    if (g.moved && !g.frame) g.frame = requestAnimationFrame(() => tick(g));
  }
  function finish(event: PointerEvent, cancel = false) {
    const g = gesture.current;
    if (!g || g.pointer !== event.pointerId) return;
    g.x = event.clientX;
    g.y = event.clientY;
    const target = !cancel && g.moved ? targetAt(g) : null;
    clear();
    if (target !== null) onDrop(g.source, target);
  }
  return {
    lane,
    rail,
    preview,
    start,
    handlers: {
      onPointerDownCapture: (event: PointerEvent) => {
        if (!event.isPrimary) clear();
        else suppressClick.current = false;
      },
      onPointerMove: move,
      onPointerUp: (event: PointerEvent) => finish(event),
      onPointerCancel: (event: PointerEvent) => finish(event, true),
      onLostPointerCapture: (event: PointerEvent) => finish(event, true),
      onClickCapture: (event: MouseEvent) => {
        if (suppressClick.current && event.detail) {
          event.preventDefault();
          event.stopPropagation();
        }
      },
    },
  };
}

// A shortened gap may start between hours, after a visually enlarged short event.
export function slotMinute(button: HTMLButtonElement, y?: number) {
  const start = Number(button.dataset.start);
  const end = Number(button.dataset.end);
  if (y === undefined) return start;
  const box = button.getBoundingClientRect();
  const minutes = ((y - box.top) / box.height) * (end - start);
  return Math.min(end - 5, start + Math.max(0, Math.floor(minutes / 5)) * 5);
}
