/**
 * Timezone helpers built on the platform Intl API (no extra dependency).
 *
 * Conventions:
 * - "date string" = "YYYY-MM-DD" wall-calendar date in the clinic timezone.
 * - "time string" = "HH:mm" wall-clock time.
 * - minutes-of-day = minutes since local midnight (0–1440).
 */

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const MINUTES_PER_DAY = 1440;

export interface ZonedParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  weekday: number; // 0 = Sunday
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatterCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatterCache.set(timeZone, f);
  }
  return f;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** Wall-clock components of an instant in the given timezone. */
export function getZonedParts(date: Date, timeZone: string): ZonedParts {
  const parts: Record<string, number> = {};
  for (const p of formatter(timeZone).formatToParts(date)) {
    if (p.type !== "literal") parts[p.type] = Number(p.value);
  }
  const year = parts.year!;
  const month = parts.month!;
  const day = parts.day!;
  return {
    year,
    month,
    day,
    hour: parts.hour!,
    minute: parts.minute!,
    weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay(),
  };
}

/** Offset (ms) between the timezone's wall clock and UTC at the given instant. */
function offsetMs(date: Date, timeZone: string): number {
  const p = getZonedParts(date, timeZone);
  const wholeSecondsUtc = Math.floor(date.getTime() / 60000) * 60000;
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  return asUtc - wholeSecondsUtc;
}

export function parseDateString(value: string): { year: number; month: number; day: number } {
  const m = DATE_RE.exec(value);
  if (!m) throw new Error(`Invalid date string: ${value}`);
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    throw new Error(`Invalid calendar date: ${value}`);
  }
  return { year, month, day };
}

export function isValidDateString(value: string): boolean {
  try {
    parseDateString(value);
    return true;
  } catch {
    return false;
  }
}

export function isValidTimeString(value: string): boolean {
  return TIME_RE.test(value);
}

export function timeToMinutes(value: string): number {
  const m = TIME_RE.exec(value);
  if (!m) throw new Error(`Invalid time string: ${value}`);
  return Number(m[1]) * 60 + Number(m[2]);
}

export function minutesToTime(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Converts a wall-clock date + minutes-of-day in `timeZone` to a UTC instant (DST-aware). */
export function zonedTimeToUtc(dateString: string, minutesOfDay: number, timeZone: string): Date {
  const { year, month, day } = parseDateString(dateString);
  const guess = Date.UTC(year, month - 1, day, 0, minutesOfDay);
  let result = guess - offsetMs(new Date(guess), timeZone);
  // Re-evaluate once in case the guess and the result fall on different sides of a DST change.
  const corrected = guess - offsetMs(new Date(result), timeZone);
  if (corrected !== result) result = corrected;
  return new Date(result);
}

export function toDateString(date: Date, timeZone: string): string {
  const p = getZonedParts(date, timeZone);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

export function toTimeString(date: Date, timeZone: string): string {
  const p = getZonedParts(date, timeZone);
  return minutesToTime(p.hour * 60 + p.minute);
}

export function todayDateString(timeZone: string, now: Date = new Date()): string {
  return toDateString(now, timeZone);
}

export function addDays(dateString: string, days: number): string {
  const { year, month, day } = parseDateString(dateString);
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return d.toISOString().slice(0, 10);
}

export function weekdayOf(dateString: string): number {
  const { year, month, day } = parseDateString(dateString);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** Monday of the week containing the given date. */
export function startOfWeek(dateString: string): string {
  const weekday = weekdayOf(dateString);
  return addDays(dateString, weekday === 0 ? -6 : 1 - weekday);
}

/** UTC instants bounding a local calendar day: [start, end). */
export function zonedDayRange(dateString: string, timeZone: string): { start: Date; end: Date } {
  return {
    start: zonedTimeToUtc(dateString, 0, timeZone),
    end: zonedTimeToUtc(addDays(dateString, 1), 0, timeZone),
  };
}

/**
 * Describes an instant interval in local terms. `endMinute` is 1440 when the interval ends exactly
 * at the following midnight. Returns null when the interval spans more than one local day.
 */
export function toLocalInterval(
  startsAt: Date,
  endsAt: Date,
  timeZone: string,
): { date: string; weekday: number; startMinute: number; endMinute: number } | null {
  const date = toDateString(startsAt, timeZone);
  const s = getZonedParts(startsAt, timeZone);
  const e = getZonedParts(endsAt, timeZone);
  const endDate = toDateString(endsAt, timeZone);
  const startMinute = s.hour * 60 + s.minute;
  let endMinute = e.hour * 60 + e.minute;
  if (endDate !== date) {
    if (endDate === addDays(date, 1) && endMinute === 0) endMinute = MINUTES_PER_DAY;
    else return null;
  }
  return { date, weekday: s.weekday, startMinute, endMinute };
}

export const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export function formatDateLong(dateString: string): string {
  const { year, month, day } = parseDateString(dateString);
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

export function formatDateTime(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

/** Formats a date-only value stored as UTC midnight (e.g. date of birth). */
export function formatDateOnly(date: Date): string {
  return formatDateLong(date.toISOString().slice(0, 10));
}

/** Age in whole years for a date-of-birth stored as a UTC-midnight date. */
export function ageFromDateOfBirth(dob: Date, today: string): number {
  const t = parseDateString(today);
  let age = t.year - dob.getUTCFullYear();
  if (t.month - 1 < dob.getUTCMonth() || (t.month - 1 === dob.getUTCMonth() && t.day < dob.getUTCDate())) {
    age--;
  }
  return age;
}
