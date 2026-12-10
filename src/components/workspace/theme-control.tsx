import { useEffect, useState } from "react";
import { themeStorageKey } from "@/modules/core/theme";

export function ThemeControl() {
  const [theme, setTheme] = useState("system");
  useEffect(
    () => setTheme(document.documentElement.dataset.theme ?? "system"),
    [],
  );
  return (
    <label className="field theme-setting">
      外观
      <select
        value={theme}
        onChange={(event) => {
          const next = event.target.value;
          setTheme(next);
          if (next === "system") delete document.documentElement.dataset.theme;
          else document.documentElement.dataset.theme = next;
          try {
            localStorage.setItem(themeStorageKey, next);
          } catch {}
        }}
      >
        <option value="system">跟随系统</option>
        <option value="light">浅色</option>
        <option value="dark">深林</option>
      </select>
    </label>
  );
}
