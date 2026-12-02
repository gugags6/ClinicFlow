import { describe, expect, it } from "vitest";
import { findSlots, type SlotContext, type SlotQuery } from "@/domain/engine/slot-finder";

const I = (start: number, end: number) => ({ start, end });
const H = (h: number, m = 0) => h * 60 + m; // "absolute" minutes on a test day starting at 0

const ctx = (over: Partial<SlotContext> = {}): SlotContext => ({
  professionals: [
    { id: "ana", working: [I(H(9), H(12))], busy: [I(H(9), H(10))] },
    { id: "bo", working: [I(H(9), H(17))], busy: [] },
  ],
  rooms: [{ id: "r1", busy: [I(H(10), H(11))] }],
  localMinuteOfDay: (m) => m % 1440,
  ...over,
});

const query = (over: Partial<SlotQuery> = {}): SlotQuery => ({
  durationMinutes: 30,
  window: I(0, H(24)),
  notBefore: 0,
  patientBusy: [],
  requiresRoom: false,
  granularity: 30,
  limit: 100,
  ...over,
});

describe("slot finder", () => {
  it("returns only slots inside working time and outside bookings (reference output)", () => {
    const slots = findSlots(query(), ctx({ professionals: [ctx().professionals[0]!] }));
    expect(slots.map((s) => [s.start / 60, s.end / 60])).toEqual([
      [10, 10.5],
      [10.5, 11],
      [11, 11.5],
      [11.5, 12],
    ]);
  });

  it("excludes the patient's own bookings", () => {
    const slots = findSlots(query({ patientBusy: [I(H(10), H(11))] }), ctx({ professionals: [ctx().professionals[0]!] }));
    expect(slots.map((s) => s.start)).toEqual([H(11), H(11, 30)]);
  });

  it("requires a free room when asked", () => {
    const slots = findSlots(query({ requiresRoom: true, window: I(H(9), H(12)) }), ctx({ professionals: [ctx().professionals[1]!] }));
    expect(slots.map((s) => s.start)).toEqual([H(9), H(9, 30), H(11), H(11, 30)]);
    expect(slots.every((s) => s.roomId === "r1")).toBe(true);
    expect(findSlots(query({ requiresRoom: true }), ctx({ rooms: [] }))).toEqual([]);
  });

  it("never proposes a start before notBefore", () => {
    const slots = findSlots(query({ notBefore: H(15, 10) }), ctx());
    expect(slots[0]!.start).toBe(H(15, 30));
  });

  it("ranks the preferred time of day ahead of earlier non-preferred slots", () => {
    const slots = findSlots(query({ preferred: { startMinuteOfDay: H(14), endMinuteOfDay: H(17) } }), ctx({ professionals: [ctx().professionals[1]!] }));
    expect(slots[0]!.start).toBe(H(14));
  });

  it("balances load between professionals on ties", () => {
    const slots = findSlots(query({ window: I(H(11), H(11, 30)) }), ctx());
    expect(slots.map((s) => s.professionalId)).toEqual(["bo", "ana"]); // ana already has a booking
  });
});
