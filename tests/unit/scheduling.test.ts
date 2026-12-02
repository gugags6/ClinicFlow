import { describe, expect, it } from "vitest";
import { findInvalidWindow, intervalsOverlap, isWithinAvailability, validateDuration } from "@/domain/scheduling";

const H = (h: number, m = 0) => h * 60 + m;

describe("intervalsOverlap", () => {
  it("detects partial and full overlaps", () => {
    expect(intervalsOverlap(H(9), H(10), H(9, 30), H(10, 30))).toBe(true);
    expect(intervalsOverlap(H(9), H(12), H(10), H(11))).toBe(true);
    expect(intervalsOverlap(H(10), H(11), H(9), H(12))).toBe(true);
    expect(intervalsOverlap(H(9), H(10), H(9), H(10))).toBe(true);
  });

  it("treats back-to-back intervals as not overlapping (half-open ranges)", () => {
    expect(intervalsOverlap(H(9), H(10), H(10), H(11))).toBe(false);
    expect(intervalsOverlap(H(10), H(11), H(9), H(10))).toBe(false);
  });
});

describe("isWithinAvailability", () => {
  const windows = [
    { weekday: 1, startMinute: H(9), endMinute: H(12) },
    { weekday: 1, startMinute: H(13), endMinute: H(17) },
  ];

  it("accepts slots fully inside a window, including its edges", () => {
    expect(isWithinAvailability(windows, 1, H(9), H(9, 30))).toBe(true);
    expect(isWithinAvailability(windows, 1, H(11, 30), H(12))).toBe(true);
    expect(isWithinAvailability(windows, 1, H(13), H(17))).toBe(true);
  });

  it("rejects slots outside or spanning across windows", () => {
    expect(isWithinAvailability(windows, 1, H(8, 30), H(9, 30))).toBe(false);
    expect(isWithinAvailability(windows, 1, H(11, 30), H(13, 30))).toBe(false); // spans lunch break
    expect(isWithinAvailability(windows, 1, H(16, 45), H(17, 15))).toBe(false);
  });

  it("rejects days without working hours", () => {
    expect(isWithinAvailability(windows, 2, H(10), H(10, 30))).toBe(false);
  });
});

describe("validateDuration", () => {
  it("validates appointment length", () => {
    expect(validateDuration(H(10), H(10, 30))).toBeNull();
    expect(validateDuration(H(10), H(10))).toBe("END_BEFORE_START");
    expect(validateDuration(H(10), H(9))).toBe("END_BEFORE_START");
    expect(validateDuration(H(10), H(10, 3))).toBe("TOO_SHORT");
    expect(validateDuration(H(8), H(17))).toBe("TOO_LONG");
  });
});

describe("findInvalidWindow", () => {
  it("accepts non-overlapping windows", () => {
    expect(
      findInvalidWindow([
        { weekday: 1, startMinute: H(9), endMinute: H(12) },
        { weekday: 1, startMinute: H(12), endMinute: H(17) },
        { weekday: 2, startMinute: H(9), endMinute: H(12) },
      ]),
    ).toBeNull();
  });

  it("rejects overlapping windows on the same day", () => {
    const result = findInvalidWindow([
      { weekday: 1, startMinute: H(9), endMinute: H(12) },
      { weekday: 1, startMinute: H(11), endMinute: H(14) },
    ]);
    expect(result?.index).toBe(1);
  });

  it("rejects inverted or out-of-range windows", () => {
    expect(findInvalidWindow([{ weekday: 1, startMinute: H(12), endMinute: H(9) }])).not.toBeNull();
    expect(findInvalidWindow([{ weekday: 7, startMinute: H(9), endMinute: H(10) }])).not.toBeNull();
    expect(findInvalidWindow([{ weekday: 1, startMinute: H(9), endMinute: 1500 }])).not.toBeNull();
  });
});
