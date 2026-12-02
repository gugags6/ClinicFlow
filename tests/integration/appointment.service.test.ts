import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { BusinessRuleError, ConflictError, ForbiddenError, ValidationError } from "@/lib/errors";
import { addDays, zonedTimeToUtc } from "@/lib/time";
import { clock } from "@/lib/transaction";
import { appointmentService } from "@/services/appointment.service";
import { roomService } from "@/services/room.service";
import { TZ, appointmentInput, createFixture, nextMonday, resetDatabase, type Fixture } from "./helpers";

let f: Fixture;

beforeEach(async () => {
  await resetDatabase();
  f = await createFixture();
});

afterEach(() => vi.restoreAllMocks());

afterAll(() => prisma.$disconnect());

describe("appointment creation", () => {
  it("creates a scheduled appointment with correct UTC instants and an audit entry", async () => {
    const appointment = await appointmentService.create(f.reception, appointmentInput(f, { roomId: f.room1.id }));

    expect(appointment.status).toBe("SCHEDULED");
    expect(appointment.startsAt.toISOString()).toBe(zonedTimeToUtc(nextMonday(), 600, TZ).toISOString());
    expect(appointment.endsAt.toISOString()).toBe(zonedTimeToUtc(nextMonday(), 630, TZ).toISOString());
    expect(appointment.roomId).toBe(f.room1.id);
    expect(appointment.createdById).toBe(f.reception.userId);
    expect(await prisma.activityLog.count({ where: { entityId: appointment.id, action: "appointment.created" } })).toBe(1);
  });

  it("validates that the patient and the professional exist", async () => {
    await expect(appointmentService.create(f.reception, appointmentInput(f, { patientId: "missing" }))).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      fieldErrors: { patientId: ["Patient not found."] },
    });
    await expect(
      appointmentService.create(f.reception, appointmentInput(f, { professionalId: "missing" })),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR", fieldErrors: { professionalId: ["Professional not found."] } });
  });

  it("rejects invalid time ranges", async () => {
    await expect(
      appointmentService.create(f.reception, appointmentInput(f, { startTime: "10:30", endTime: "10:00" })),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      appointmentService.create(f.reception, appointmentInput(f, { startTime: "10:00", endTime: "10:00" })),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("rejects appointments in the past", async () => {
    const lastWeek = addDays(nextMonday(), -14);
    await expect(appointmentService.create(f.reception, appointmentInput(f, { date: lastWeek }))).rejects.toBeInstanceOf(
      BusinessRuleError,
    );
  });

  it("is not available to professionals", async () => {
    await expect(appointmentService.create(f.proA.actor, appointmentInput(f))).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("professional availability validation", () => {
  it.each([
    ["before working hours", "08:30", "09:00"],
    ["during the lunch break", "12:00", "12:30"],
    ["spanning the lunch break", "11:45", "13:15"],
    ["after working hours", "17:00", "17:30"],
  ])("rejects a slot %s", async (_label, startTime, endTime) => {
    await expect(appointmentService.create(f.reception, appointmentInput(f, { startTime, endTime }))).rejects.toMatchObject({
      code: "BUSINESS_RULE",
      fieldErrors: { startTime: ["Outside the professional's working hours."] },
    });
  });

  it("rejects days the professional does not work", async () => {
    const saturday = addDays(nextMonday(), 5);
    await expect(appointmentService.create(f.reception, appointmentInput(f, { date: saturday }))).rejects.toBeInstanceOf(
      BusinessRuleError,
    );
  });

  it("accepts slots touching the edges of a working window", async () => {
    await appointmentService.create(f.reception, appointmentInput(f, { startTime: "09:00", endTime: "09:30" }));
    await appointmentService.create(f.reception, appointmentInput(f, { patientId: f.patient2.id, startTime: "16:30", endTime: "17:00" }));
  });
});

describe("overlap prevention", () => {
  it("prevents overlapping appointments for the same professional", async () => {
    await appointmentService.create(f.reception, appointmentInput(f));
    await expect(
      appointmentService.create(f.reception, appointmentInput(f, { patientId: f.patient2.id, startTime: "10:15", endTime: "10:45" })),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("allows back-to-back appointments", async () => {
    await appointmentService.create(f.reception, appointmentInput(f));
    const next = await appointmentService.create(
      f.reception,
      appointmentInput(f, { patientId: f.patient2.id, startTime: "10:30", endTime: "11:00" }),
    );
    expect(next.status).toBe("SCHEDULED");
  });

  it("allows different professionals at the same time", async () => {
    await appointmentService.create(f.reception, appointmentInput(f));
    await appointmentService.create(
      f.reception,
      appointmentInput(f, { patientId: f.patient2.id, professionalId: f.proB.professional.id }),
    );
  });

  it("prevents double-booking the same patient", async () => {
    await appointmentService.create(f.reception, appointmentInput(f));
    await expect(
      appointmentService.create(f.reception, appointmentInput(f, { professionalId: f.proB.professional.id })),
    ).rejects.toThrow(/patient already has an appointment/);
  });

  it("frees the slot when an appointment is cancelled", async () => {
    const original = await appointmentService.create(f.reception, appointmentInput(f));
    await appointmentService.cancel(f.reception, original.id, { reason: "Patient unavailable" });
    const replacement = await appointmentService.create(f.reception, appointmentInput(f, { patientId: f.patient2.id }));
    expect(replacement.id).not.toBe(original.id);
  });

  it("enforces overlap prevention in the database even when the service check is bypassed", async () => {
    const existing = await appointmentService.create(f.reception, appointmentInput(f, { roomId: f.room1.id }));
    const base = {
      clinicId: f.clinic.id,
      patientId: f.patient2.id,
      startsAt: new Date(existing.startsAt.getTime() + 10 * 60_000),
      endsAt: new Date(existing.endsAt.getTime() + 10 * 60_000),
      type: "CONSULTATION" as const,
    };
    await expect(prisma.appointment.create({ data: { ...base, professionalId: f.proA.professional.id } })).rejects.toThrow(
      /Appointment_professional_no_overlap/,
    );
    await expect(
      prisma.appointment.create({ data: { ...base, professionalId: f.proB.professional.id, roomId: f.room1.id } }),
    ).rejects.toThrow(/Appointment_room_no_overlap/);
  });

  it("lets exactly one of two concurrent bookings for the same slot succeed", async () => {
    const results = await Promise.allSettled([
      appointmentService.create(f.reception, appointmentInput(f, { patientId: f.patient1.id })),
      appointmentService.create(f.reception, appointmentInput(f, { patientId: f.patient2.id })),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toBeInstanceOf(ConflictError);
    expect(await prisma.appointment.count()).toBe(1);
  });
});

describe("room reservation conflicts", () => {
  it("prevents two appointments from reserving the same room at overlapping times", async () => {
    await appointmentService.create(f.reception, appointmentInput(f, { roomId: f.room1.id }));
    await expect(
      appointmentService.create(
        f.reception,
        appointmentInput(f, { patientId: f.patient2.id, professionalId: f.proB.professional.id, roomId: f.room1.id, startTime: "10:15", endTime: "10:45" }),
      ),
    ).rejects.toMatchObject({ code: "CONFLICT", fieldErrors: { roomId: [expect.stringMatching(/room is already reserved/)] } });
  });

  it("allows another room at the same time", async () => {
    await appointmentService.create(f.reception, appointmentInput(f, { roomId: f.room1.id }));
    await appointmentService.create(
      f.reception,
      appointmentInput(f, { patientId: f.patient2.id, professionalId: f.proB.professional.id, roomId: f.room2.id }),
    );
  });

  it("checks room conflicts when changing the room of an existing appointment", async () => {
    await appointmentService.create(f.reception, appointmentInput(f, { roomId: f.room1.id }));
    const other = await appointmentService.create(
      f.reception,
      appointmentInput(f, { patientId: f.patient2.id, professionalId: f.proB.professional.id, roomId: f.room2.id }),
    );
    await expect(
      appointmentService.updateDetails(f.reception, other.id, { roomId: f.room1.id, type: "CONSULTATION", notes: "" }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("rejects bookings in an inactive room", async () => {
    await prisma.room.update({ where: { id: f.room2.id }, data: { isActive: false } });
    await expect(appointmentService.create(f.reception, appointmentInput(f, { roomId: f.room2.id }))).rejects.toBeInstanceOf(
      BusinessRuleError,
    );
  });

  it("does not deactivate a room with upcoming reservations", async () => {
    await appointmentService.create(f.reception, appointmentInput(f, { roomId: f.room1.id }));
    await expect(roomService.update(f.admin, f.room1.id, { name: "Room 1", isActive: false })).rejects.toBeInstanceOf(
      BusinessRuleError,
    );
  });

  it("shows the room's daily schedule", async () => {
    await appointmentService.create(f.reception, appointmentInput(f, { roomId: f.room1.id }));
    const { bookings } = await roomService.daySchedule(f.reception, f.room1.id, nextMonday());
    expect(bookings).toHaveLength(1);
    expect(bookings[0]!.patientName).toBe("Test Patient One");
  });
});

describe("cancellation and status transitions", () => {
  it("cancels an appointment with a reason", async () => {
    const appointment = await appointmentService.create(f.reception, appointmentInput(f));
    const cancelled = await appointmentService.cancel(f.reception, appointment.id, { reason: "Patient travelling" });
    expect(cancelled.status).toBe("CANCELLED");
    expect(cancelled.cancellationReason).toBe("Patient travelling");
    expect(cancelled.cancelledAt).toBeInstanceOf(Date);
  });

  it("requires a cancellation reason", async () => {
    const appointment = await appointmentService.create(f.reception, appointmentInput(f));
    await expect(appointmentService.cancel(f.reception, appointment.id, { reason: "" })).rejects.toBeInstanceOf(ValidationError);
  });

  it("runs the full lifecycle: confirm → check in → start → complete", async () => {
    const appointment = await appointmentService.create(f.reception, appointmentInput(f));
    await appointmentService.transition(f.reception, appointment.id, "confirm");

    // Check-in is only possible on the day of the appointment.
    await expect(appointmentService.transition(f.reception, appointment.id, "check_in")).rejects.toThrow(/day of the appointment/);
    vi.spyOn(clock, "now").mockReturnValue(new Date(appointment.startsAt.getTime() - 15 * 60_000));

    await appointmentService.transition(f.reception, appointment.id, "check_in");
    await appointmentService.transition(f.proA.actor, appointment.id, "start");
    const completed = await appointmentService.transition(f.proA.actor, appointment.id, "complete");

    expect(completed.status).toBe("COMPLETED");
    expect(completed.confirmedAt && completed.checkedInAt && completed.startedAt && completed.completedAt).toBeTruthy();
    const actions = await prisma.activityLog.findMany({ where: { entityId: appointment.id }, orderBy: { createdAt: "asc" } });
    expect(actions.map((a) => a.action)).toEqual([
      "appointment.created",
      "appointment.confirm",
      "appointment.check_in",
      "appointment.start",
      "appointment.complete",
    ]);
  });

  it.each([
    ["complete a scheduled appointment", [], "complete"],
    ["start an appointment that is not checked in", ["confirm"], "start"],
    ["confirm a cancelled appointment", ["cancel"], "confirm"],
    ["cancel a cancelled appointment", ["cancel"], "cancel"],
  ] as const)("refuses to %s", async (_label, previous, action) => {
    const appointment = await appointmentService.create(f.reception, appointmentInput(f));
    for (const step of previous) {
      await appointmentService.transition(f.admin, appointment.id, step, { reason: "Setup step" });
    }
    await expect(appointmentService.transition(f.admin, appointment.id, action, { reason: "Again" })).rejects.toBeInstanceOf(
      BusinessRuleError,
    );
  });

  it("only marks no-shows after the start time", async () => {
    const appointment = await appointmentService.create(f.reception, appointmentInput(f));
    await expect(appointmentService.transition(f.reception, appointment.id, "no_show")).rejects.toThrow(/after its start time/);
    vi.spyOn(clock, "now").mockReturnValue(new Date(appointment.startsAt.getTime() + 20 * 60_000));
    expect((await appointmentService.transition(f.reception, appointment.id, "no_show")).status).toBe("NO_SHOW");
  });
});

describe("rescheduling", () => {
  it("moves the appointment and requires a new confirmation", async () => {
    const appointment = await appointmentService.create(f.reception, appointmentInput(f));
    await appointmentService.transition(f.reception, appointment.id, "confirm");

    const moved = await appointmentService.reschedule(f.reception, appointment.id, {
      professionalId: f.proB.professional.id,
      roomId: f.room2.id,
      date: addDays(nextMonday(), 1),
      startTime: "14:00",
      endTime: "14:45",
    });
    expect(moved.status).toBe("SCHEDULED");
    expect(moved.confirmedAt).toBeNull();
    expect(moved.professionalId).toBe(f.proB.professional.id);
    expect(moved.startsAt.toISOString()).toBe(zonedTimeToUtc(addDays(nextMonday(), 1), 14 * 60, TZ).toISOString());
  });

  it("does not conflict with its own previous slot but does with others", async () => {
    const appointment = await appointmentService.create(f.reception, appointmentInput(f));
    // Extending into its own slot is fine.
    await appointmentService.reschedule(f.reception, appointment.id, {
      professionalId: f.proA.professional.id,
      date: nextMonday(),
      startTime: "10:15",
      endTime: "10:45",
    });
    await appointmentService.create(f.reception, appointmentInput(f, { patientId: f.patient2.id, startTime: "11:00", endTime: "11:30" }));
    await expect(
      appointmentService.reschedule(f.reception, appointment.id, {
        professionalId: f.proA.professional.id,
        date: nextMonday(),
        startTime: "11:15",
        endTime: "11:45",
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("refuses to reschedule a cancelled appointment", async () => {
    const appointment = await appointmentService.create(f.reception, appointmentInput(f));
    await appointmentService.cancel(f.reception, appointment.id, { reason: "No longer needed" });
    await expect(
      appointmentService.reschedule(f.reception, appointment.id, {
        professionalId: f.proA.professional.id,
        date: nextMonday(),
        startTime: "14:00",
        endTime: "14:30",
      }),
    ).rejects.toBeInstanceOf(BusinessRuleError);
  });
});
