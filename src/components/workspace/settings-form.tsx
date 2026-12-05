import { useState } from "react";
import { minutesPerDay, type AppState } from "@/modules/core/model";
import { HourSelect } from "../time-controls";

export function SettingsForm({
  state,
  onSave,
}: {
  state: AppState;
  onSave: (settings: AppState["settings"]) => Promise<boolean>;
}) {
  const [message, setMessage] = useState("");
  const [dirty, setDirty] = useState(false);
  return (
    <section className="panel settings-panel">
      <h2>基本偏好</h2>
      <form
        data-pwa-update-blocked={dirty ? "" : undefined}
        onChange={() => setDirty(true)}
        onSubmit={async (e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const dayStart = Number(data.get("dayStart")),
            dayEnd = Number(data.get("dayEnd"));
          const capacity = Number(data.get("capacity"));
          const name = String(data.get("name")).trim();
          if (dayEnd <= dayStart) {
            setMessage("结束时间需要晚于开始时间。");
            return;
          }
          if (capacity > (dayEnd - dayStart) * 60) {
            setMessage(
              `每日可用分钟不能超过所选时段的 ${(dayEnd - dayStart) * 60} 分钟。`,
            );
            return;
          }
          if (!name) {
            setMessage("请输入你的称呼。");
            return;
          }
          setMessage("");
          if (
            await onSave({
              ...state.settings,
              name,
              dayStart,
              dayEnd,
              capacity,
              bufferPercent: Number(data.get("bufferPercent")),
            })
          )
            setDirty(false);
        }}
      >
        <div className="form-grid">
          <label className="field">
            怎么称呼你
            <input
              name="name"
              required
              maxLength={30}
              defaultValue={state.settings.name}
            />
          </label>
          <label className="field">
            每日可用分钟
            <input
              name="capacity"
              type="number"
              required
              min={30}
              max={minutesPerDay}
              defaultValue={state.settings.capacity}
            />
          </label>
          <label className="field">
            默认开始
            <HourSelect
              name="dayStart"
              min={0}
              max={23}
              defaultValue={state.settings.dayStart}
            />
          </label>
          <label className="field">
            默认结束
            <HourSelect
              name="dayEnd"
              min={1}
              max={24}
              defaultValue={state.settings.dayEnd}
            />
          </label>
          <label className="field">
            自动排程缓冲
            <select
              name="bufferPercent"
              defaultValue={state.settings.bufferPercent ?? 20}
            >
              {[0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50].map((percent) => (
                <option key={percent} value={percent}>
                  {percent}%
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="muted">
          当前时区：{Intl.DateTimeFormat().resolvedOptions().timeZone} ·
          日期与日程遵循当前浏览器时区；跨时区旅行时请检查计划时间。
        </p>
        {message && (
          <p role="alert" className="delete-text">
            {message}
          </p>
        )}
        <div className="form-footer">
          <button className="button primary" type="submit">
            保存偏好
          </button>
        </div>
      </form>
    </section>
  );
}
