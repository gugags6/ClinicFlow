/**
 * Interval arithmetic on half-open integer intervals [start, end), measured in absolute minutes
 * (minutes since the Unix epoch). All functions are pure and return normalised lists: sorted by
 * start, non-overlapping, non-adjacent, non-empty.
 */

export interface Interval {
  start: number;
  end: number;
}

export const toMinute = (date: Date): number => Math.floor(date.getTime() / 60_000);
export const fromMinute = (minute: number): Date => new Date(minute * 60_000);

/** Sorts and merges overlapping or touching intervals; drops empty ones. */
export function normalize(intervals: readonly Interval[]): Interval[] {
  const sorted = intervals.filter((i) => i.end > i.start).sort((a, b) => a.start - b.start || a.end - b.end);
  const out: Interval[] = [];
  for (const i of sorted) {
    const last = out[out.length - 1];
    if (last && i.start <= last.end) last.end = Math.max(last.end, i.end);
    else out.push({ start: i.start, end: i.end });
  }
  return out;
}

/** Parts of `base` not covered by `remove`. */
export function subtract(base: readonly Interval[], remove: readonly Interval[]): Interval[] {
  const a = normalize(base);
  const b = normalize(remove);
  const out: Interval[] = [];
  let j = 0;
  for (const interval of a) {
    let cursor = interval.start;
    while (j < b.length && b[j]!.end <= cursor) j++;
    let k = j;
    while (k < b.length && b[k]!.start < interval.end) {
      if (b[k]!.start > cursor) out.push({ start: cursor, end: b[k]!.start });
      cursor = Math.max(cursor, b[k]!.end);
      k++;
    }
    if (cursor < interval.end) out.push({ start: cursor, end: interval.end });
  }
  return out;
}

/** Parts covered by both lists. */
export function intersect(a: readonly Interval[], b: readonly Interval[]): Interval[] {
  const x = normalize(a);
  const y = normalize(b);
  const out: Interval[] = [];
  let i = 0;
  let j = 0;
  while (i < x.length && j < y.length) {
    const start = Math.max(x[i]!.start, y[j]!.start);
    const end = Math.min(x[i]!.end, y[j]!.end);
    if (start < end) out.push({ start, end });
    if (x[i]!.end < y[j]!.end) i++;
    else j++;
  }
  return out;
}

/** True when [start, end) lies entirely inside one interval of a normalised list. */
export function covers(intervals: readonly Interval[], start: number, end: number): boolean {
  // Binary search for the last interval starting at or before `start`.
  let lo = 0;
  let hi = intervals.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (intervals[mid]!.start <= start) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found >= 0 && intervals[found]!.end >= end;
}

export function overlaps(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end;
}

export function totalLength(intervals: readonly Interval[]): number {
  return normalize(intervals).reduce((sum, i) => sum + (i.end - i.start), 0);
}

/**
 * Start times on a fixed grid (multiples of `granularity` minutes) such that [s, s + duration) fits
 * inside a free interval.
 */
export function* gridStarts(free: readonly Interval[], duration: number, granularity: number): Generator<number> {
  for (const interval of free) {
    let s = Math.ceil(interval.start / granularity) * granularity;
    for (; s + duration <= interval.end; s += granularity) yield s;
  }
}
