import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { createPortal } from "react-dom";
import { CoachFlower } from "./coach-flower";

export function Modal({
  title,
  onClose,
  children,
  fullscreen = false,
  coach = false,
  portal = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  fullscreen?: boolean;
  coach?: boolean;
  portal?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    const first = ref.current?.querySelector<HTMLElement>(
      "input,textarea,select,button",
    );
    first?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
      if (e.key === "Tab") {
        const elements = ref.current?.querySelectorAll<HTMLElement>(
          'button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),summary,a[href],[tabindex="0"]',
        );
        const visible = Array.from(elements ?? []).filter(
          (el) => el.getClientRects().length > 0,
        );
        if (!visible.length) return;
        const first = visible[0],
          last = visible[visible.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", key);
    const old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", key);
      document.body.style.overflow = old;
      previous?.focus();
    };
  }, []);
  const content = (
    <div
      className={
        fullscreen
          ? "modal-backdrop fullscreen-backdrop"
          : coach
            ? "modal-backdrop coach-backdrop"
            : "modal-backdrop"
      }
      onMouseDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (portal) e.preventDefault();
        onClose();
      }}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={ref}
      >
        <header>
          <h2>
            {coach && <CoachFlower />}
            {title}
          </h2>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">
            <X size={20} />
          </button>
        </header>
        {children}
      </div>
    </div>
  );
  return portal && typeof document !== "undefined"
    ? createPortal(content, document.body)
    : content;
}
