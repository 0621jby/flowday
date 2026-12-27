import { useId } from "react";

// Keep the light source and the foreground trees on the right as the card resizes.
export function ForestLandscape() {
  const pine = useId();
  return (
    <svg
      className="forest-landscape"
      aria-hidden="true"
      viewBox="0 0 460 240"
      preserveAspectRatio="xMaxYMid slice"
    >
      <defs>
        <path
          id={pine}
          d="M0 0 3 12 2 11 6 19 3 18 9 28 5 26 11 36 6 34 14 46 8 43 17 56 9 53 19 65 2 61 1 72H-1L-2 61-18 65-10 54-16 56-7 43-13 46-6 34-11 36-5 26-9 28-3 18-6 19-2 11-3 12Z"
        />
      </defs>
      <g className="night-sky">
        <path d="M289 19l1 5 5 1-5 1-1 5-1-5-5-1 5-1zm147 45 1 4 4 1-4 1-1 4-1-4-4-1 4-1z" />
        <circle cx="349" cy="17" r="1.1" />
        <circle cx="319" cy="53" r="1.5" />
        <circle cx="371" cy="74" r="1" />
        <circle cx="450" cy="22" r="1.4" />
        <circle cx="247" cy="52" r="1" />
      </g>
      <g fill="#ffe2a0">
        <circle cx="400" cy="55" r="41" opacity=".09" />
        <circle cx="400" cy="55" r="31" opacity=".15" />
        <circle cx="400" cy="55" r="21" fill="#fff3c6" />
      </g>
      <path
        fill="none"
        stroke="#fff4d6"
        strokeLinecap="round"
        opacity=".58"
        d="M340 66h49m-24 4h49m14-22h32m-25 4h10M289 78h60"
      />
      <path
        transform="translate(44 -15)"
        stroke="var(--pine)"
        fill="none"
        strokeWidth="1.8"
        strokeLinecap="round"
        d="M325 44q5-2 9 3 2-6 9-7m4 12q4 0 6 3 2-4 6-4m-13-20q3-1 5 2 1-3 5-4"
      />
      <path
        fill="var(--ridge)"
        opacity=".56"
        d="M0 85 200 76 243 64 287 83 326 71 336 74 351 70 377 86 404 98 433 78 460 71V160H0Z"
      />
      <path
        fill="var(--ridge)"
        d="M0 115 232 99 283 74 297 77 306 86 335 95 365 111 398 124 448 107 460 107V159H0Z"
      />
      <path
        fill="var(--grove)"
        d="M460 80 446 93 440 91 410 110 384 115 350 130 311 149H460Z"
      />
      <g fill="var(--pine)">
        <use href={`#${pine}`} transform="translate(422 99) scale(.45)" />
        <use href={`#${pine}`} transform="translate(436 85) scale(.63)" />
        <use href={`#${pine}`} transform="translate(451 78) scale(.78)" />
        <path d="m460 112-28 8-14 1-11 6-26 7 15 4 64 3Z" />
      </g>
      <path fill="var(--water)" d="M0 139H460V210H0Z" />
      <path
        fill="var(--grove)"
        d="M0 113 215 104 238 96 293 107 317 119 361 129 377 140 291 148H0Z"
      />
      <path
        fill="none"
        stroke="#ffe9b6"
        strokeWidth="2"
        strokeLinecap="round"
        opacity=".72"
        d="M375 143h47m-33 4h40m-26 5h12m-61 0h24m-2 7h20m-66-5h8m93-10h8m-18 19h34"
      />
      <g fill="var(--pine)">
        <use href={`#${pine}`} transform="translate(277 73) scale(1.09)" />
        <use href={`#${pine}`} transform="translate(299 110) scale(.7)" />
        <use href={`#${pine}`} transform="translate(316 107) scale(.82)" />
        <use href={`#${pine}`} transform="translate(333 133) scale(.48)" />
        <path d="M0 134Q178 101 281 136T378 165L318 180H0Z" />
      </g>
      <g fill="var(--shore)">
        <use href={`#${pine}`} transform="translate(447 86) scale(1.45)" />
        <use href={`#${pine}`} transform="translate(426 131) scale(.9)" />
        <use href={`#${pine}`} transform="translate(248 66) scale(1.8)" />
        <use href={`#${pine}`} transform="translate(312 149) scale(.85)" />
        <path d="M0 155Q146 122 288 173C343 193 375 192 411 177L460 155V240H0Z" />
      </g>
      <path
        fill="#91bd87"
        opacity=".23"
        d="M250 235Q396 183 460 195V240H250Z"
      />
      <path
        fill="#f7da8f"
        d="M294 160l1.3 5 5 1-5 1-1.3 5-1.3-5-5-1 5-1zm141 31 1 4 4 1-4 1-1 4-1-4-4-1 4-1z"
      />
    </svg>
  );
}
