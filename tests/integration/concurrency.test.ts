import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { BusinessRuleError, ConflictError } from "@/lib/errors";
import { minutesToTime } from "@/lib/time";
import { appointmentService } from "@/services/appointment.service";
import { schedulingService } from "@/services/scheduling.service";
import { countOverlapViolations } from "../stress/invariants";
import { createFixture, nextMonday, resetDatabase, type Fixture } from "./helpers";
import { seededRandom } from "../stress/random";

/**
 * Concurrency guarantees of the booking store (smaller versions of `npm run stress`):
 *   G1  N simultaneous requests for the same slot → exactly one booking.
 *   G2  random simultaneous requests → zero overlapping active bookings per professional, room or
 *       patient, and every request ends in success or a typed conflict (no unexpected errors).
 *   G3  N simultaneous "first available" requests for a day with capacity C → exactly min(N, C)
 *       bookings, all in distinct slots.
 */

let f: Fixture;
let patients: { id: string }[];

beforeEach(async () => {
  await resetDatabase();
  f = await createFixture();
  patients = await Promise.all(
    Array.from({ length: 60 }, (_, i) =>
      prisma.patient.create({ data: { clinicId: f.clinic.id, fullName: `Concurrent ${i}`, phone: `555-2${String(i).padStart(3, "0")}`, dateOfBirth: new Date("1990-01-01") } }),
    ),
  );
});

afterAll(() => prisma.$disconnect());

const book = (patientId: string, professionalId: string, start: number, roomId = "") =>
  appointmentService.create(f.reception, {
    patientId,
    professionalId,
    roomId,
    date: nextMonday(),
    startTime: minutesToTime(start),
    endTime: minutesToTime(start + 30),
    type: "CONSULTATION",
  });

describe("booking store under concurrency", () => {
  it("G1: 50 simultaneous requests for one slot produce exactly one booking", async () => {
    const results = await Promise.allSettled(patients.slice(0, 50).map((p) => book(p.id, f.proA.professional.id, 600)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of results) if (r.status === "rejected") expect(r.reason).toBeInstanceOf(ConflictError);
    expect(await prisma.appointment.count()).toBe(1);
  });

  it("G2: 120 random simultaneous requests never create an overlap", async () => {
    const rnd = seededRandom(99).int;
    const pros = [f.proA.professional.id, f.proB.professional.id];
    const rooms = ["", f.room1.id, f.room2.id];
    const results = await Promise.allSettled(
      Array.from({ length: 120 }, () => {
        const start = 540 + rnd(12) * 15; // 09:00–11:45 on a 15-min grid, 30-min appointments
        return book(patients[rnd(patients.length)]!.id, pros[rnd(2)]!, start, rooms[rnd(3)]);
      }),
    );
    const ok = results.filter((r) => r.status === "fulfilled").length;
    expect(ok).toBeGreaterThan(0);
    // Rejections are conflicts, or slots that cross the lunch break (outside working hours).
    for (const r of results) {
      if (r.status === "rejected") expect(r.reason instanceof ConflictError || r.reason instanceof BusinessRuleError).toBe(true);
    }
    expect(await countOverlapViolations(prisma)).toBe(0);
    expect(await prisma.appointment.count()).toBe(ok);
  });

  it("G3: 40 simultaneous 'first available' requests fill the 14 free slots exactly", async () => {
    // Dr. A works 09–12 and 13–17 → 14 half-hour slots on the grid without overlaps… but the finder
    // uses a 15-min grid, so capacity is the max packing: 6 (morning) + 8 (afternoon) = 14.
    const results = await Promise.allSettled(
      patients.slice(0, 40).map((p) =>
        schedulingService.bookFirstAvailable(f.reception, {
          patientId: p.id,
          professionalId: f.proA.professional.id,
          date: nextMonday(),
          days: 1,
          durationMinutes: 30,
          type: "CONSULTATION",
        }),
      ),
    );
    const ok = results.filter((r) => r.status === "fulfilled").length;
    for (const r of results) {
      if (r.status === "rejected") expect(r.reason instanceof BusinessRuleError || r.reason instanceof ConflictError).toBe(true);
    }
    expect(await countOverlapViolations(prisma)).toBe(0);
    expect(ok).toBe(14);
  });
});
