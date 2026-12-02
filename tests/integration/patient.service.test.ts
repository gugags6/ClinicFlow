import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { appointmentService } from "@/services/appointment.service";
import { patientService } from "@/services/patient.service";
import { appointmentInput, createFixture, resetDatabase, type Fixture } from "./helpers";

const validPatient = {
  fullName: "Avery Sample",
  email: "avery@example.com",
  phone: "555-0199",
  dateOfBirth: "1992-03-04",
  notes: "Prefers morning calls",
};

let f: Fixture;

beforeEach(async () => {
  await resetDatabase();
  f = await createFixture();
});

afterAll(() => prisma.$disconnect());

describe("patient creation and validation", () => {
  it("registers a patient, normalises data and records the activity", async () => {
    const patient = await patientService.create(f.reception, { ...validPatient, email: " Avery@Example.com " });

    expect(patient.email).toBe("avery@example.com");
    expect(patient.dateOfBirth.toISOString()).toBe("1992-03-04T00:00:00.000Z");
    expect(patient.clinicId).toBe(f.clinic.id);

    const log = await prisma.activityLog.findFirst({ where: { entityId: patient.id } });
    expect(log).toMatchObject({ action: "patient.created", actorId: f.reception.userId });
  });

  it("stores blank optional fields as null", async () => {
    const patient = await patientService.create(f.reception, { ...validPatient, email: "", notes: "   " });
    expect(patient.email).toBeNull();
    expect(patient.notes).toBeNull();
  });

  it("rejects invalid input with field errors and writes nothing", async () => {
    const error = await patientService
      .create(f.reception, { ...validPatient, fullName: "", phone: "abc" })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect(Object.keys((error as ValidationError).fieldErrors ?? {})).toEqual(expect.arrayContaining(["fullName", "phone"]));
    expect(await prisma.patient.count({ where: { fullName: "" } })).toBe(0);
  });

  it("rejects a duplicate email within the clinic", async () => {
    await patientService.create(f.reception, validPatient);
    await expect(patientService.create(f.reception, { ...validPatient, fullName: "Other Person" })).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it("updates a patient profile", async () => {
    const patient = await patientService.create(f.reception, validPatient);
    const updated = await patientService.update(f.reception, patient.id, { ...validPatient, phone: "555-0123" });
    expect(updated.phone).toBe("555-0123");
  });

  it("does not let professionals register patients", async () => {
    await expect(patientService.create(f.proA.actor, validPatient)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("patient search and listing", () => {
  it("searches by name, email or phone (case-insensitive) with pagination", async () => {
    for (let i = 0; i < 12; i++) {
      await patientService.create(f.reception, {
        ...validPatient,
        fullName: `Search Target ${String(i).padStart(2, "0")}`,
        email: `target${i}@example.com`,
      });
    }
    const page1 = await patientService.list(f.reception, { q: "search target", page: 1, pageSize: 5 });
    expect(page1.total).toBe(12);
    expect(page1.pageCount).toBe(3);
    expect(page1.items).toHaveLength(5);
    expect(page1.items[0]!.fullName).toBe("Search Target 00");

    const page3 = await patientService.list(f.reception, { q: "search target", page: 3, pageSize: 5 });
    expect(page3.items).toHaveLength(2);

    expect((await patientService.list(f.reception, { q: "TARGET7@" })).total).toBe(1);
    expect((await patientService.list(f.reception, { q: "555-0100" })).items[0]!.id).toBe(f.patient1.id);
  });

  it("only shows professionals the patients on their own schedule", async () => {
    await appointmentService.create(f.reception, appointmentInput(f, { patientId: f.patient1.id }));

    const list = await patientService.list(f.proA.actor, {});
    expect(list.items.map((p) => p.id)).toEqual([f.patient1.id]);
    await expect(patientService.get(f.proA.actor, f.patient2.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(patientService.get(f.proB.actor, f.patient1.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("returns the appointment history newest first", async () => {
    const first = await appointmentService.create(f.reception, appointmentInput(f, { startTime: "09:00", endTime: "09:30" }));
    const second = await appointmentService.create(f.reception, appointmentInput(f, { startTime: "14:00", endTime: "14:30" }));
    const history = await patientService.appointmentHistory(f.reception, f.patient1.id);
    expect(history.items.map((a) => a.id)).toEqual([second.id, first.id]);
  });
});
