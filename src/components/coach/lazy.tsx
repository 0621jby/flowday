import { useEffect, useState, type ComponentProps } from "react";

type Panel = (typeof import("../ai-coach"))["AiCoachPanel"];

// A failed chunk request must stay inside the coach, including when it is
// embedded in the task editor. Reconnection never resubmits a question.
export function AiCoachPanel(props: ComponentProps<Panel>) {
  const [Coach, setCoach] = useState<Panel>();
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (Coach) return;
    let active = true;
    const load = () => {
      if (!navigator.onLine) {
        setError("当前离线，联网后会自动打开教练。");
        return;
      }
      setError("");
      import("../ai-coach")
        .then((module) => {
          if (active) setCoach(() => module.AiCoachPanel);
        })
        .catch(() => {
          if (active) setError("暂时无法打开教练，请检查网络后重试。");
        });
    };
    load();
    window.addEventListener("online", load);
    return () => {
      active = false;
      window.removeEventListener("online", load);
    };
  }, [attempt, Coach]);
  if (Coach) return <Coach {...props} />;
  return (
    <div className="coach-load-status" role="status">
      {error || "正在打开教练…"}
      {error && (
        <button
          type="button"
          className="text-button"
          onClick={() => retry((n) => n + 1)}
        >
          重试
        </button>
      )}
    </div>
  );
}
