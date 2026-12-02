/**
 * Pure scheduling rules (no I/O). The appointment service loads data and delegates decisions here,
 * which keeps the rules unit-testable and reusable by future features such as automated allocation.
 */

export const MIN_APPOINTMENT_MINUTES = 5;
export const MAX_APPOINTMENT_MINUTES = 8 * 60;

export interface MinuteWindow {
  startMinute: number;
  endMinute: number;
}

export interface WeeklyWindow extends MinuteWindow {
  weekday: number;
}

/** Half-open interval overlap: [aStart, aEnd) ∩ [bStart, bEnd) ≠ ∅. Back-to-back is not an overlap. */
export function intervalsOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/** True when [startMinute, endMinute) fits entirely inside one of the windows for that weekday. */
export function isWithinAvailability(
  windows: readonly WeeklyWindow[],
  weekday: number,
  startMinute: number,
  endMinute: number,
): boolean {
  return windows.some(
    (w) => w.weekday === weekday && w.startMinute <= startMinute && endMinute <= w.endMinute,
  );
}

export type DurationProblem = "END_BEFORE_START" | "TOO_SHORT" | "TOO_LONG";

export function validateDuration(startMinute: number, endMinute: number): DurationProblem | null {
  if (endMinute <= startMinute) return "END_BEFORE_START";
  const duration = endMinute - startMinute;
  if (duration < MIN_APPOINTMENT_MINUTES) return "TOO_SHORT";
  if (duration > MAX_APPOINTMENT_MINUTES) return "TOO_LONG";
  return null;
}

/**
 * Validates a set of weekly availability windows: each must be a valid range and windows on the
 * same weekday must not overlap. Returns the index of the first offending window, or null.
 */
export function findInvalidWindow(windows: readonly WeeklyWindow[]): { index: number; reason: string } | null {
  for (let i = 0; i < windows.length; i++) {
    const w = windows[i]!;
    if (w.weekday < 0 || w.weekday > 6 || !Number.isInteger(w.weekday)) {
      return { index: i, reason: "Invalid weekday." };
    }
    if (w.startMinute < 0 || w.endMinute > 1440 || w.endMinute <= w.startMinute) {
      return { index: i, reason: "End time must be after start time." };
    }
    for (let j = 0; j < i; j++) {
      const o = windows[j]!;
      if (o.weekday === w.weekday && intervalsOverlap(o.startMinute, o.endMinute, w.startMinute, w.endMinute)) {
        return { index: i, reason: "Working hours overlap with another period on the same day." };
      }
    }
  }
  return null;
}
