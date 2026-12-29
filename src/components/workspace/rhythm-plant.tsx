import { useId, useState } from "react";
import type { PlantStage } from "@/modules/core/rhythm-plant";

const names = {
  resting: "安静蓄力中，回来浇水就好",
  sprout: "节奏盆栽 · 嫩芽",
  growing: "节奏盆栽 · 生长",
  blooming: "节奏盆栽 · 开花",
};
const tips = {
  resting: [
    "安静蓄力中，回来浇水就好。",
    "土还是湿的，慢慢来。",
    "挑一件最小的事，我陪你开始。",
    "有风吹过，先伸个懒腰吧。",
  ],
  sprout: [
    "小盆栽冒出嫩芽了。",
    "给我一点阳光，给你五分钟。",
    "完成一件事，就能看见新叶。",
    "今天的第一片叶子在等你。",
  ],
  growing: [
    "今天有推进，小盆栽长出了新叶。",
    "新叶舒展开了，喝口水吧。",
    "今天专注满 90 分钟，我就开花。",
    "叶子接住了一滴露水。",
  ],
  blooming: [
    "节奏很稳，小盆栽开花了。",
    "今天这朵小花，送给你。",
    "花开了，抬头看看远处吧。",
    "想把今天的花写进复盘吗？",
  ],
};

export function PlantArt({
  stage,
  className,
}: {
  stage: PlantStage;
  className: string;
}) {
  const id = useId();
  const grown = stage === "growing" || stage === "blooming";
  return (
    <svg
      className={className}
      data-stage={stage}
      viewBox="0 0 240 240"
      role="img"
      aria-label={names[stage]}
    >
      <title>{names[stage]}</title>
      <defs>
        <radialGradient id={`${id}-light`}>
          <stop stopColor="#dfd6a0" stopOpacity=".27" />
          <stop offset="1" stopColor="#a6c69a" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-pot`}>
          <stop stopColor="#885449" />
          <stop offset=".48" stopColor="#c79076" />
          <stop offset="1" stopColor="#945e4e" />
        </linearGradient>
        <linearGradient
          id={`${id}-leaf`}
          x1="0"
          y1="1"
          x2="1"
          y2="0"
          gradientUnits="objectBoundingBox"
        >
          <stop stopColor="#648c63" />
          <stop offset="1" stopColor="#c7d6a3" />
        </linearGradient>
      </defs>
      <circle cx="124" cy="107" r="102" fill={`url(#${id}-light)`} />
      <circle
        cx="124"
        cy="111"
        r="78"
        fill="none"
        stroke="#c5d4a4"
        strokeOpacity=".15"
        strokeDasharray="2 6 26 6"
      />
      <path
        className="plant-glints"
        d="M174 44v14m-7-7h14m-108 52v8m-4-4h8"
        stroke="#ded3a1"
        strokeLinecap="round"
        opacity=".55"
      />
      <ellipse cx="126" cy="213" rx="59" ry="9" fill="#192d21" opacity=".45" />
      <g className="plant-foliage">
        <path
          d={
            stage === "resting"
              ? "M122 178C126 146 119 128 97 125"
              : "M122 178C122 146 136 124 130 97C127 86 125 80 125 75"
          }
          fill="none"
          stroke="#aec399"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <path
          d="M123 157C102 154 92 146 78 139c7 21 29 25 45 18Z"
          fill={`url(#${id}-leaf)`}
          opacity=".77"
        />
        <path
          d="M125 149c11-22 27-24 47-26-13 16-24 27-47 26Z"
          fill={`url(#${id}-leaf)`}
          opacity=".92"
        />
        {grown && (
          <>
            <path
              d="M130 131c-25-3-39-21-42-43 23 9 40 20 42 43Z"
              fill={`url(#${id}-leaf)`}
              opacity=".9"
            />
            <path
              d="M131 118c6-26 24-37 50-42-10 24-23 37-50 42Z"
              fill={`url(#${id}-leaf)`}
            />
            <path
              d="M130 130c-10-13-20-24-33-34m34 22c14-14 26-23 42-36"
              fill="none"
              stroke="#e2e7bd"
              strokeOpacity=".55"
              strokeLinecap="round"
            />
          </>
        )}
        {stage === "sprout" && (
          <path
            d="M130 110c-18-7-23-20-21-34 16 9 23 19 21 34Z"
            fill={`url(#${id}-leaf)`}
          />
        )}
        {stage === "blooming" && (
          <g transform="translate(125 74)">
            <path
              d="M0-4C-13-23-26-5-10 2c-17 4-6 22 7 10 3 18 25 9 15-4 19-2 13-22-3-13C13-23-7-22 0-4Z"
              fill="#e2ba85"
            />
            <circle cx="3" cy="3" r="5" fill="#a87048" />
            <circle cx="2" cy="1" r="2" fill="#f2d6a7" />
          </g>
        )}
        <path
          d="M123 156c-15-3-28-11-38-15m41 7c13-8 27-18 39-22"
          fill="none"
          stroke="#e2e7bd"
          strokeOpacity=".44"
          strokeLinecap="round"
        />
      </g>
      <path
        d="M80 178h86l-10 30c-2 6-13 10-32 10s-31-4-33-10Z"
        fill={`url(#${id}-pot)`}
      />
      <path
        d="M83 188c23 5 53 6 80 0m-72 16c14 5 40 7 63 1"
        fill="none"
        stroke="#efc2a8"
        strokeOpacity=".42"
      />
      <ellipse cx="123" cy="177" rx="44" ry="9" fill="#cd9a80" />
      <ellipse cx="123" cy="177" rx="37" ry="5" fill="#584c3c" />
      <path
        d="M122 177c1-7 1-12 2-15"
        stroke="#aec399"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function RhythmPlant({ stage }: { stage: PlantStage }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [visits, setVisits] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const tip = visits % tips[stage].length;
  function nextTip() {
    setVisits((value) => value + 1);
  }
  function close() {
    if (open) nextTip();
    setOpen(false);
    setDismissed(true);
  }
  return (
    <div
      className="hero-visual plant-placement"
      data-reaction={open ? (visits % 2 ? "sparkle" : "water") : undefined}
    >
      <PlantArt stage={stage} className="rhythm-plant" />
      {open && (
        <span className="plant-particles" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      )}
      <button
        type="button"
        className="plant-trigger"
        aria-label="查看节奏盆栽状态"
        aria-describedby={`${id}-status`}
        aria-expanded={open}
        onClick={() => {
          if (open) return close();
          setDismissed(false);
          setOpen(true);
        }}
        onPointerEnter={() => setDismissed(false)}
        onPointerLeave={(event) => {
          if (event.pointerType === "mouse" && !open && !dismissed) nextTip();
        }}
        onFocus={() => setDismissed(false)}
        onBlur={close}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            close();
          }
        }}
      />
      <span
        id={`${id}-status`}
        role="tooltip"
        className="plant-tip"
        data-open={open || undefined}
        data-dismissed={dismissed || undefined}
      >
        {tips[stage][tip]}
      </span>
    </div>
  );
}
