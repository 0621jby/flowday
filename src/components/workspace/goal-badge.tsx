import type { Goal } from "@/modules/core/model";

export function GoalBadge({ color }: Pick<Goal, "color">) {
  return (
    <span className="goal-icon goal-badge" aria-hidden="true">
      <svg viewBox="0 0 48 48" fill="none">
        {color === "green" ? (
          <>
            <path fill="#cde8d4" d="M0 0h48v48H0z" />
            <circle cx="34" cy="13" r="7" fill="#ffcc75" />
            <path fill="#73a993" d="m0 29 12-12 13 17 15-15 8 11v18H0z" />
            <path fill="#316e59" d="M-4 48 22 11l28 37Z" />
            <path fill="#fffde4" d="m14 22 8-11 9 12-7-3-3 4-3-4Z" />
            <path fill="#184d45" d="m22 24 2-4 22 28H18l6-15-6 4Z" />
            <path fill="#88b779" d="M0 35q17 5 28 13H0z" />
            <path fill="#599469" d="M48 32Q26 37 12 48h36z" />
          </>
        ) : color === "blue" ? (
          <>
            <path fill="#c9e8ed" d="M0 0h48v48H0z" />
            <circle cx="13" cy="13" r="6" fill="#ffc16a" />
            <path fill="#70b5c2" d="M0 29q7 2 22 0t26-2v21H0z" />
            <path fill="#346988" d="M10 30h29l-7 6H16Z" />
            <path stroke="#305968" strokeWidth="1.6" d="M25 7v23" />
            <path fill="#fffdf0" d="M23 8 10 28l13-1zM27 13l9 14h-9z" />
            <path fill="#418ca1" d="M0 32q10 5 24 3t24-2v15H0z" />
            <path
              stroke="#a2d8d8"
              strokeLinecap="round"
              strokeWidth="1.6"
              d="M4 37h10m3 4h15m2-4h8"
            />
          </>
        ) : (
          <>
            <path fill="#ffe5b8" d="M0 0h48v48H0z" />
            <circle cx="30" cy="17" r="10" fill="#f4a450" />
            <path d="M0 22Q13 17 28 26t20 3v19H0z" fill="#d77845" />
            <path d="M0 34q24-1 48-16v30H0z" fill="#a45436" />
            <path d="M0 28q22 0 48 14v6H0z" fill="#694037" />
            <path
              d="M6 13h17m12 7h8M18 16h12"
              stroke="#fff6d9"
              strokeLinecap="round"
              strokeWidth="1.8"
            />
          </>
        )}
      </svg>
    </span>
  );
}
