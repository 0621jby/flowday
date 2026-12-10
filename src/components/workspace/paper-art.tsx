import { useId } from "react";

export function PaperRing({
  progress,
  className,
}: {
  progress: number;
  className?: string;
}) {
  const ink = useId();
  const fraction = Math.max(0, Math.min(1, progress));
  const turn = fraction * Math.PI * 2;
  return (
    <svg className={className} viewBox="0 0 120 120" aria-hidden="true">
      <defs>
        <linearGradient id={ink} x1="10%" y1="10%" x2="90%" y2="95%">
          <stop stopColor="var(--ring-ink, var(--green-dark))" />
          <stop offset="1" stopColor="var(--ring-moss, var(--green))" />
        </linearGradient>
      </defs>
      <circle
        cx="60"
        cy="60"
        r="54"
        fill="none"
        stroke="var(--ring-track, var(--border-strong))"
        strokeWidth="1"
        strokeDasharray="2 3 6 2"
      />
      <circle
        cx="60"
        cy="60"
        r="49"
        fill="none"
        stroke="var(--ring-track, var(--border-strong))"
        strokeWidth="4"
        opacity=".65"
      />
      {fraction > 0 && (
        <>
          <circle
            cx="60"
            cy="60"
            r="49"
            fill="none"
            stroke={`url(#${ink})`}
            strokeWidth="4.5"
            strokeLinecap="round"
            pathLength="100"
            strokeDasharray={`${fraction * 100} 101`}
            transform="rotate(-90 60 60)"
          />
          <circle
            cx={60 + 49 * Math.sin(turn)}
            cy={60 - 49 * Math.cos(turn)}
            r="2.6"
            fill="var(--amber-sun)"
          />
        </>
      )}
    </svg>
  );
}

export function PlantStamp({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
    >
      <circle
        cx="32"
        cy="32"
        r="27"
        stroke="currentColor"
        strokeDasharray="1 2 8 2"
        opacity=".7"
      />
      <path
        d="M20 48c7-7 14-18 18-31m-7 21c-10 1-15-4-16-11 9 0 15 2 16 11Zm4-8c1-9 7-13 14-12-2 8-8 11-14 12Zm-8 13c8-5 15-4 19 0-5 5-13 5-19 0Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.3"
      />
    </svg>
  );
}

export function EmptySketch() {
  return (
    <svg
      className="empty-sketch"
      viewBox="0 0 120 68"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M4 49C7 25 28 18 48 26c19 7 31 1 48 5 20 8 22 26 1 29H23C12 61 3 58 4 49Z"
        fill="var(--green-soft)"
      />
      <ellipse
        cx="78"
        cy="24"
        rx="19"
        ry="16"
        fill="var(--amber-sun)"
        opacity=".15"
      />
      <g
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M13 59c24-2 61-3 94-1M27 38c1 13 6 18 15 18s16-6 16-18H27Zm31 2c10-5 14 8-2 9M36 31c-8-6 8-8 2-15m10 14c-6-5 8-10 3-16" />
        <path d="M74 56c5-8 11-15 22-22m-11 9c-1-10 4-17 10-20 2 8-2 13-10 20Zm-3 5c7-4 13-4 17-1-5 5-12 6-17 1Z" />
      </g>
    </svg>
  );
}

export function InkCheck() {
  return (
    <svg
      className="ink-check"
      width="18"
      height="18"
      viewBox="0 0 20 20"
      aria-hidden="true"
    >
      <path
        d="m4.5 10 3.4 3.7 7.5-8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        pathLength="1"
      />
      <circle cx="3" cy="6" r=".9" />
      <circle cx="17" cy="9" r=".9" />
      <circle cx="13" cy="16" r=".9" />
    </svg>
  );
}
