import { afterAll, beforeEach, describe, expect, it } from "vitest";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { BusinessRuleError, ConflictError, ForbiddenError, ValidationError } from "@/lib/errors";
import { appointmentService } from "@/services/appointment.service";
import { professionalService, specialtyService } from "@/services/professional.service";
import { userService } from "@/services/user.service";
import { appointmentInput, createFixture, resetDatabase, type Fixture } from "./helpers";
import { TEST_PASSWORD } from "../test-credentials";

let f: Fixture;

beforeEach(async () => {
  await resetDatabase();
  f = await createFixture();
});

afterAll(() => prisma.$disconnect());

const newProfessional = (overrides: Record<string, unknown> = {}) => ({
  name: "Dr. New Hire",
  email: "new.hire@test.local",
  password: TEST_PASSWORD,
  licenseNumber: "LIC-77",
  phone: "",
  bio: "",
  defaultDurationMinutes: "45",
  specialtyIds: [] as string[],
  ...overrides,
});

describe("professional registration", () => {
  it("creates the login account and the professional profile atomically", async () => {
    const cardiology = await specialtyService.create(f.admin, { name: "Cardiology" });
    const professional = await professionalService.create(f.admin, newProfessional({ specialtyIds: [cardiology.id] }));

    const stored = await professionalService.get(f.admin, professional.id);
    expect(stored.user).toMatchObject({ name: "Dr. New Hire", email: "new.hire@test.local", isActive: true });
    expect(stored.defaultDurationMinutes).toBe(45);
    expect(stored.specialties.map((s) => s.name)).toEqual(["Cardiology"]);

    const user = await prisma.user.findUniqueOrThrow({ where: { id: stored.userId } });
    expect(user.role).toBe("PROFESSIONAL");
    expect(await bcrypt.compare(TEST_PASSWORD, user.passwordHash)).toBe(true);

    // The new account can sign in and resolves to its professional profile.
    const authenticated = await userService.authenticate("new.hire@test.local", TEST_PASSWORD);
    expect(authenticated?.professionalId).toBe(professional.id);
  });

  it("rolls back the user when the profile cannot be created", async () => {
    await professionalService.create(f.admin, newProfessional());
    // Same license number, different email: the professional insert fails after the user insert.
    await expect(
      professionalService.create(f.admin, newProfessional({ email: "second@test.local" })),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(await prisma.user.findUnique({ where: { email: "second@test.local" } })).toBeNull();
  });

  it("rejects duplicate emails and unknown specialties", async () => {
    await expect(professionalService.create(f.admin, newProfessional({ email: "pro.a@test.local" }))).rejects.toBeInstanceOf(
      ConflictError,
    );
    await expect(professionalService.create(f.admin, newProfessional({ specialtyIds: ["missing"] }))).rejects.toBeInstanceOf(
      ValidationError,
    );
  });

  it("is restricted to administrators", async () => {
    await expect(professionalService.create(f.reception, newProfessional())).rejects.toBeInstanceOf(ForbiddenError);
    await expect(professionalService.create(f.proA.actor, newProfessional())).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("searches professionals by name and specialty", async () => {
    const derm = await specialtyService.create(f.admin, { name: "Dermatology" });
    await professionalService.create(f.admin, newProfessional({ specialtyIds: [derm.id] }));
    expect((await professionalService.list(f.reception, { q: "derma" })).items.map((p) => p.user.name)).toEqual(["Dr. New Hire"]);
    expect((await professionalService.list(f.reception, { q: "test a" })).items.map((p) => p.user.name)).toEqual(["Dr. Test A"]);
    expect((await professionalService.list(f.reception, { specialtyId: derm.id })).total).toBe(1);
  });
});

describe("professional availability", () => {
  it("replaces the weekly working hours", async () => {
    const result = await professionalService.setAvailability(f.admin, f.proA.professional.id, {
      windows: [
        { weekday: 2, startTime: "13:00", endTime: "18:00" },
        { weekday: 2, startTime: "08:00", endTime: "12:00" },
      ],
    });
    expect(result).toEqual([
      { weekday: 2, startMinute: 480, endMinute: 720 },
      { weekday: 2, startMinute: 780, endMinute: 1080 },
    ]);
    expect(await prisma.professionalAvailability.count({ where: { professionalId: f.proA.professional.id } })).toBe(2);
  });

  it("rejects overlapping working periods on the same day", async () => {
    await expect(
      professionalService.setAvailability(f.admin, f.proA.professional.id, {
        windows: [
          { weekday: 1, startTime: "09:00", endTime: "12:00" },
          { weekday: 1, startTime: "11:00", endTime: "14:00" },
        ],
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    // Original hours are untouched.
    expect(await prisma.professionalAvailability.count({ where: { professionalId: f.proA.professional.id } })).toBe(10);
  });

  it("cannot be changed by receptionists", async () => {
    await expect(
      professionalService.setAvailability(f.reception, f.proA.professional.id, { windows: [] }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("blocks deactivating a professional with upcoming appointments", async () => {
    await appointmentService.create(f.reception, appointmentInput(f));
    const stored = await professionalService.get(f.admin, f.proA.professional.id);
    await expect(
      professionalService.update(f.admin, stored.id, {
        name: stored.user.name,
        email: stored.user.email,
        defaultDurationMinutes: 30,
        specialtyIds: [],
        isActive: false,
      }),
    ).rejects.toBeInstanceOf(BusinessRuleError);
  });
});
