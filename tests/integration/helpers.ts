import bcrypt from "bcryptjs";
import type { Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { addDays, startOfWeek, timeToMinutes, todayDateString } from "@/lib/time";
import type { Actor } from "@/types";
import { assertTestDatabaseUrl } from "../test-database";
import { TEST_PASSWORD } from "../test-credentials";

export const TZ = "America/New_York";

/** Empties every table of the dedicated test database (fast reset between tests). */
export async function resetDatabase() {
  assertTestDatabaseUrl(process.env.DATABASE_URL);
  await prisma.$executeRawUnsafe(
    `TRUNCATE "Notification", "WaitlistEntry", "ActivityLog", "Appointment", "ProfessionalAvailability", "_ProfessionalToSpecialty", "Professional", "Specialty", "Room", "Patient", "User", "Clinic" RESTART IDENTITY CASCADE`,
  );
}

/** Monday of next week in the clinic timezone — always in the future. */
export function nextMonday(): string {
  return startOfWeek(addDays(todayDateString(TZ), 7));
}

const passwordHash = bcrypt.hashSync(TEST_PASSWORD, 4);

async function createUser(clinicId: string, role: Role, name: string, email: string) {
  return prisma.user.create({ data: { clinicId, role, name, email, passwordHash } });
}

function toActor(user: { id: string; clinicId: string; role: Role; name: string }, professionalId: string | null = null): Actor {
  return { userId: user.id, clinicId: user.clinicId, role: user.role, name: user.name, professionalId };
}

/**
 * A clinic with one user per role, two professionals working Mon–Fri 09:00–12:00 and 13:00–17:00,
 * two patients and two rooms.
 */
export async function createFixture() {
  const clinic = await prisma.clinic.create({ data: { name: "Test Clinic", slug: `test-${Date.now()}`, timezone: TZ } });
  const adminUser = await createUser(clinic.id, "ADMIN", "Test Admin", "admin@test.local");
  const receptionUser = await createUser(clinic.id, "RECEPTIONIST", "Test Reception", "reception@test.local");

  const hours = [1, 2, 3, 4, 5].flatMap((weekday) => [
    { weekday, startMinute: timeToMinutes("09:00"), endMinute: timeToMinutes("12:00") },
    { weekday, startMinute: timeToMinutes("13:00"), endMinute: timeToMinutes("17:00") },
  ]);

  const makeProfessional = async (name: string, email: string) => {
    const user = await createUser(clinic.id, "PROFESSIONAL", name, email);
    const professional = await prisma.professional.create({
      data: { clinicId: clinic.id, userId: user.id, defaultDurationMinutes: 30, availability: { create: hours } },
    });
    return { user, professional, actor: toActor(user, professional.id) };
  };
  const proA = await makeProfessional("Dr. Test A", "pro.a@test.local");
  const proB = await makeProfessional("Dr. Test B", "pro.b@test.local");

  const patient1 = await prisma.patient.create({
    data: { clinicId: clinic.id, fullName: "Test Patient One", phone: "555-0100", dateOfBirth: new Date("1990-01-01") },
  });
  const patient2 = await prisma.patient.create({
    data: { clinicId: clinic.id, fullName: "Test Patient Two", phone: "555-0101", dateOfBirth: new Date("1985-06-15") },
  });
  const room1 = await prisma.room.create({ data: { clinicId: clinic.id, name: "Room 1" } });
  const room2 = await prisma.room.create({ data: { clinicId: clinic.id, name: "Room 2" } });

  return {
    clinic,
    admin: toActor(adminUser),
    reception: toActor(receptionUser),
    proA,
    proB,
    patient1,
    patient2,
    room1,
    room2,
  };
}

export type Fixture = Awaited<ReturnType<typeof createFixture>>;

export function appointmentInput(
  f: Fixture,
  overrides: Partial<{
    patientId: string;
    professionalId: string;
    roomId: string;
    date: string;
    startTime: string;
    endTime: string;
    type: string;
    notes: string;
  }> = {},
) {
  return {
    patientId: f.patient1.id,
    professionalId: f.proA.professional.id,
    roomId: "",
    date: nextMonday(),
    startTime: "10:00",
    endTime: "10:30",
    type: "CONSULTATION",
    notes: "",
    ...overrides,
  };
}
