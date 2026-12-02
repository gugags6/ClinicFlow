import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { BusinessRuleError, ForbiddenError } from "@/lib/errors";
import { addDays } from "@/lib/time";
import { appointmentService } from "@/services/appointment.service";
import { schedulingService } from "@/services/scheduling.service";
import { waitlistService } from "@/services/waitlist.service";
import { appointmentInput, createFixture, nextMonday, resetDatabase, type Fixture } from "./helpers";

let f: Fixture;

beforeEach(async () => {
  await resetDatabase();
  f = await createFixture();
});

afterAll(() => prisma.$disconnect());

describe("slot finder service", () => {
  it("suggests the earliest slots that respect hours, bookings, rooms and the patient", async () => {
    await appointmentService.create(f.reception, appointmentInput(f, { startTime: "09:00", endTime: "09:30" }));
    const slots = await schedulingService.findSlots(f.reception, {
      patientId: f.patient2.id,
      professionalId: f.proA.professional.id,
      date: nextMonday(),
      days: 1,
      durationMinutes: 30,
      limit: 3,
    });
    expect(slots.map((s) => `${s.startTime}-${s.endTime}`)).toEqual(["09:30-10:00", "09:45-10:15", "10:00-10:30"]);
    expect(slots.every((s) => s.professionalName === "Dr. Test A" && s.date === nextMonday())).toBe(true);
  });

  it("never proposes a slot that overlaps the patient's other appointments", async () => {
    await appointmentService.create(f.reception, appointmentInput(f, { professionalId: f.proB.professional.id, startTime: "09:00", endTime: "11:00" }));
    const slots = await schedulingService.findSlots(f.reception, {
      patientId: f.patient1.id,
      professionalId: f.proA.professional.id,
      date: nextMonday(),
      days: 1,
      durationMinutes: 30,
      limit: 1,
    });
    expect(slots[0]!.startTime).toBe("11:00");
  });

  it("assigns a free room when requested and honours the preferred time of day", async () => {
    const slots = await schedulingService.findSlots(f.reception, {
      date: nextMonday(),
      days: 2,
      durationMinutes: 60,
      requiresRoom: true,
      preferredStart: "14:00",
      preferredEnd: "17:00",
      limit: 1,
    });
    expect(slots[0]).toMatchObject({ date: nextMonday(), startTime: "14:00", roomName: "Room 1" });
  });

  it("is not available to professionals", async () => {
    await expect(schedulingService.findSlots(f.proA.actor, { date: nextMonday(), durationMinutes: 30 })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("book first available", () => {
  it("books the best slot and reports when nothing is available", async () => {
    const booked = await schedulingService.bookFirstAvailable(f.reception, {
      patientId: f.patient1.id,
      professionalId: f.proA.professional.id,
      date: nextMonday(),
      days: 1,
      durationMinutes: 30,
      type: "CONSULTATION",
    });
    expect(booked.status).toBe("SCHEDULED");

    const saturday = addDays(nextMonday(), 5);
    await expect(
      schedulingService.bookFirstAvailable(f.reception, {
        patientId: f.patient2.id,
        professionalId: f.proA.professional.id,
        date: saturday,
        days: 2,
        durationMinutes: 30,
        type: "CONSULTATION",
      }),
    ).rejects.toBeInstanceOf(BusinessRuleError);
  });
});

describe("waiting-list allocation", () => {
  const entry = (patientId: string, over: Record<string, unknown> = {}) => ({
    patientId,
    professionalId: "",
    specialtyId: "",
    durationMinutes: 60,
    earliestDate: nextMonday(),
    latestDate: nextMonday(),
    requiresRoom: false,
    priority: 1,
    ...over,
  });

  it("plans an optimal allocation and applies it atomically", async () => {
    const extra = await prisma.patient.create({ data: { clinicId: f.clinic.id, fullName: "Urgent Patient", phone: "555-0109", dateOfBirth: new Date("1970-01-01") } });
    // Only Dr. A, only 09:00–11:00 preferred: two 60-min slots for three requests → urgent wins.
    const base = { professionalId: f.proA.professional.id, preferredStart: "09:00", preferredEnd: "11:00" };
    await waitlistService.create(f.reception, entry(f.patient1.id, base));
    await waitlistService.create(f.reception, entry(f.patient2.id, base));
    await waitlistService.create(f.reception, entry(extra.id, { ...base, priority: 3 }));

    const plan = await waitlistService.plan(f.reception, { from: nextMonday(), to: nextMonday() });
    expect(plan.optimal).toBe(true);
    expect(plan.objective).toBe(4); // urgent (3) + one routine (1)
    expect(plan.assignments.map((a) => a.patientName)).toContain("Urgent Patient");
    expect(plan.assignments.map((a) => a.startTime).sort()).toEqual(["09:00", "10:00"]);
    expect(plan.unassigned).toHaveLength(1);

    const applied = await waitlistService.apply(f.reception, { assignments: plan.assignments });
    expect(applied.booked).toBe(2);
    expect(await prisma.waitlistEntry.count({ where: { status: "SCHEDULED", appointmentId: { not: null } } })).toBe(2);
    expect(await prisma.appointment.count()).toBe(2);
  });

  it("rejects the whole plan if the calendar changed since planning", async () => {
    await waitlistService.create(f.reception, entry(f.patient1.id, { professionalId: f.proA.professional.id, preferredStart: "09:00", preferredEnd: "10:00" }));
    await waitlistService.create(f.reception, entry(f.patient2.id, { professionalId: f.proB.professional.id, preferredStart: "09:00", preferredEnd: "10:00" }));
    const plan = await waitlistService.plan(f.reception, { from: nextMonday(), to: nextMonday() });
    expect(plan.assignments).toHaveLength(2);

    // Someone books Dr. B's 09:00 slot manually in the meantime.
    const intruder = await prisma.patient.create({ data: { clinicId: f.clinic.id, fullName: "Walk In", phone: "555-0108", dateOfBirth: new Date("1980-01-01") } });
    await appointmentService.create(f.reception, appointmentInput(f, { patientId: intruder.id, professionalId: f.proB.professional.id, startTime: "09:00", endTime: "09:30" }));

    await expect(waitlistService.apply(f.reception, { assignments: plan.assignments })).rejects.toThrow(/already has an appointment/);
    // Atomic: Dr. A's assignment was rolled back too.
    expect(await prisma.waitlistEntry.count({ where: { status: "WAITING" } })).toBe(2);
    expect(await prisma.appointment.count()).toBe(1);
  });
});
