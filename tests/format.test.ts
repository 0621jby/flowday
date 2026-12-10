import { expect, test } from "vitest";
import { formatDuration, wholeMinutes } from "../src/modules/core/format";

test.each([
  [0, "0 分钟"],
  [59, "59 分钟"],
  [60, "1 小时"],
  [61, "1 小时 1 分钟"],
  [8716, "145 小时 16 分钟"],
])("formats %i minutes as %s", (minutes, label) => {
  expect(formatDuration(minutes)).toBe(label);
});

test("converts seconds to completed minutes", () => {
  expect(wholeMinutes(59)).toBe(0);
  expect(wholeMinutes(119)).toBe(1);
  expect(wholeMinutes(120)).toBe(2);
});
