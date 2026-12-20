import { expect, test } from "vitest";
import {
  derivePlantStage,
  stageForFocus,
} from "../src/modules/core/rhythm-plant";

const base = {
  todayDone: 0,
  todayTotal: 3,
  todayFocusMinutes: 0,
  recent7DaysDone: [0, 0, 0, 1, 0, 0, 0],
};

test("正在专注的秒数与已保存的片段合并后再按整分钟计算，保存时不会重复计入", () => {
  const day = { ...base, recordedSeconds: 24 * 60 + 40 };
  expect(stageForFocus(day, 19)).toBe("sprout");
  expect(stageForFocus(day, 20)).toBe("growing");
  expect(stageForFocus({ ...day, recordedSeconds: 1500 })).toBe("growing");
  expect(stageForFocus(day, 90 * 60 - day.recordedSeconds)).toBe("blooming");
});

test.each([
  ["resting", {}],
  ["sprout", { todayFocusMinutes: 24 }],
  ["sprout", { recent7DaysDone: [0, 1, 0, 0, 0, 0, 0] }],
  ["growing", { todayDone: 1 }],
  ["growing", { todayFocusMinutes: 25 }],
  ["blooming", { todayDone: 3 }],
  ["blooming", { todayFocusMinutes: 90 }],
  ["resting", { todayTotal: 0 }],
] as const)("derives %s from recorded work", (stage, patch) => {
  expect(derivePlantStage({ ...base, ...patch })).toBe(stage);
});
