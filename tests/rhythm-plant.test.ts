import { expect, test } from "vitest";
import { derivePlantStage } from "../src/modules/core/rhythm-plant";

const base = {
  todayDone: 0,
  todayTotal: 3,
  todayFocusMinutes: 0,
  recent7DaysDone: [0, 0, 0, 1, 0, 0, 0],
};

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
