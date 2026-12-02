import { describe, expect, it } from "vitest";
import {
  addDays,
  ageFromDateOfBirth,
  isValidDateString,
  startOfWeek,
  toDateString,
  toLocalInterval,
  toTimeString,
  weekdayOf,
  zonedDayRange,
  zonedTimeToUtc,
} from "@/lib/time";

describe("timezone conversion", () => {
  it("converts local wall time to UTC (standard time)", () => {
    // New York is UTC-5 in January.
    expect(zonedTimeToUtc("2026-01-15", 9 * 60, "America/New_York").toISOString()).toBe("2026-01-15T14:00:00.000Z");
  });

  it("converts local wall time to UTC (daylight-saving time)", () => {
    // New York is UTC-4 in July.
    expect(zonedTimeToUtc("2026-07-15", 9 * 60, "America/New_York").toISOString()).toBe("2026-07-15T13:00:00.000Z");
  });

  it("handles the day of a DST change", () => {
    // DST starts 2026-03-08 at 02:00 local in New York.
    expect(zonedTimeToUtc("2026-03-08", 1 * 60, "America/New_York").toISOString()).toBe("2026-03-08T06:00:00.000Z");
    expect(zonedTimeToUtc("2026-03-08", 10 * 60, "America/New_York").toISOString()).toBe("2026-03-08T14:00:00.000Z");
  });

  it("works for timezones east of UTC and with half-hour offsets", () => {
    expect(zonedTimeToUtc("2026-05-01", 9 * 60, "Asia/Kolkata").toISOString()).toBe("2026-05-01T03:30:00.000Z");
    expect(zonedTimeToUtc("2026-05-01", 0, "UTC").toISOString()).toBe("2026-05-01T00:00:00.000Z");
  });

  it("round-trips through local date and time strings", () => {
    const instant = zonedTimeToUtc("2026-11-20", 15 * 60 + 45, "Europe/Lisbon");
    expect(toDateString(instant, "Europe/Lisbon")).toBe("2026-11-20");
    expect(toTimeString(instant, "Europe/Lisbon")).toBe("15:45");
  });

  it("returns local-day bounds", () => {
    const { start, end } = zonedDayRange("2026-07-15", "America/New_York");
    expect(start.toISOString()).toBe("2026-07-15T04:00:00.000Z");
    expect(end.toISOString()).toBe("2026-07-16T04:00:00.000Z");
  });
});

describe("toLocalInterval", () => {
  const tz = "America/New_York";

  it("describes an interval in local minutes", () => {
    const start = zonedTimeToUtc("2026-06-01", 600, tz);
    const end = zonedTimeToUtc("2026-06-01", 630, tz);
    expect(toLocalInterval(start, end, tz)).toEqual({ date: "2026-06-01", weekday: 1, startMinute: 600, endMinute: 630 });
  });

  it("represents an interval ending at midnight as minute 1440", () => {
    const start = zonedTimeToUtc("2026-06-01", 23 * 60, tz);
    const end = zonedTimeToUtc("2026-06-02", 0, tz);
    expect(toLocalInterval(start, end, tz)?.endMinute).toBe(1440);
  });

  it("returns null for intervals spanning two days", () => {
    const start = zonedTimeToUtc("2026-06-01", 23 * 60, tz);
    const end = zonedTimeToUtc("2026-06-02", 60, tz);
    expect(toLocalInterval(start, end, tz)).toBeNull();
  });
});

describe("calendar helpers", () => {
  it("adds days across month and year boundaries", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("computes weekdays and the Monday of a week", () => {
    expect(weekdayOf("2026-12-01")).toBe(2); // Tuesday
    expect(startOfWeek("2026-12-01")).toBe("2026-11-30");
    expect(startOfWeek("2026-12-06")).toBe("2026-11-30"); // Sunday belongs to the week starting Monday
    expect(startOfWeek("2026-11-30")).toBe("2026-11-30");
  });

  it("validates date strings including impossible dates", () => {
    expect(isValidDateString("2026-02-28")).toBe(true);
    expect(isValidDateString("2026-02-30")).toBe(false);
    expect(isValidDateString("2026-13-01")).toBe(false);
    expect(isValidDateString("01/02/2026")).toBe(false);
  });

  it("computes age from a date of birth", () => {
    const dob = new Date("1990-06-15T00:00:00.000Z");
    expect(ageFromDateOfBirth(dob, "2026-06-14")).toBe(35);
    expect(ageFromDateOfBirth(dob, "2026-06-15")).toBe(36);
  });
});
