import { useEffect, useState } from "react";

const key = "flowday.coach.flower";

export function useCoachFlower() {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    try {
      setVisible(localStorage.getItem(key) !== "hidden");
    } catch {
      /* Storage may be unavailable in private windows. */
    }
  }, []);
  return [
    visible,
    () => {
      setVisible(!visible);
      try {
        localStorage.setItem(key, visible ? "hidden" : "shown");
      } catch {
        /* Keep the preference for the current page. */
      }
    },
  ] as const;
}

export function CoachFlower({ companion = false }: { companion?: boolean }) {
  return (
    <svg
      className="coach-flower"
      data-companion={companion || undefined}
      viewBox="0 0 44 44"
      width="30"
      height="30"
      aria-hidden="true"
    >
      <path
        d="M21.5 36Q19 30 22 21"
        stroke="#b6d493"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
      />
      <path
        className="flower-leaf-left"
        fill="#a5cc91"
        d="M21 36C13 37 7 33 6 26c8 0 14 3 15 10Z"
      />
      <path
        className="flower-leaf-right"
        fill="#d3e8b0"
        d="M21 37c1-8 9-11 16-11-1 7-8 12-16 11Z"
      />
      <g className="flower-head">
        <g transform="rotate(12 22 16)">
          {[0, 72, 144, 216, 288].map((angle) => (
            <ellipse
              key={angle}
              transform={`rotate(${angle} 22 16)`}
              fill="#fff9df"
              cx="22"
              cy="9"
              rx="4.8"
              ry="6.4"
            />
          ))}
          <circle cx="22" cy="16" r="5" fill="#edb556" />
        </g>
      </g>
      {companion && (
        <g className="flower-visitor" opacity="0" fill="#f9d581">
          <path d="M0 1Q-8 -6 -5 -7Q0 -8 0 1M0 1Q4 -9 7 -5Q8 -1 0 1" />
          <path
            d="M0 1Q-5 -1 -4 3Q-3 5 0 1M0 1Q5 -1 4 3Q3 5 0 1"
            fill="#fff0b4"
          />
        </g>
      )}
    </svg>
  );
}
