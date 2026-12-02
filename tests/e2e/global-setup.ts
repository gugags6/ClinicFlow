import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { loadEnvConfig } from "@next/env";
import { assertTestDatabaseUrl } from "../test-database";
import { todayDateString, zonedTimeToUtc } from "../../src/lib/time";
import { E2E } from "./fixtures";
import { generateTestPassword } from "../test-credentials";

/**
 * Prepares the isolated e2e database: applies migrations, clears it, loads the fictional demo seed and
 * adds a few records the scenarios rely on (a professional available every day and an appointment today).
 */
export default async function globalSetup() {
  loadEnvConfig(process.cwd());
  // Fresh random password for every run (seeded accounts and logins); never stored in the repo.
  process.env.E2E_PASSWORD = generateTestPassword();
  const url = assertTestDatabaseUrl(
    process.env.TEST_DATABASE_URL ?? "postgresql://clinicflow:clinicflow@localhost:5432/clinicflow_test?schema=public",
  );
  const env = { ...process.env, DATABASE_URL: url, SEED_CLINIC_TIMEZONE: E2E.timeZone, SEED_DEMO_PASSWORD: E2E.password };

  execSync("npx prisma migrate deploy", { stdio: "inherit", env });

  const prisma = new PrismaClient({ datasources: { db: { url } } });
  try {
    await prisma.$executeRawUnsafe(
      `TRUNCATE "Notification", "WaitlistEntry", "ActivityLog", "Appointment", "ProfessionalAvailability", "_ProfessionalToSpecialty", "Professional", "Specialty", "Room", "Patient", "User", "Clinic" RESTART IDENTITY CASCADE`,
    );
    execSync("npx tsx prisma/seed.ts", { stdio: "inherit", env });

    const clinic = await prisma.clinic.findUniqueOrThrow({ where: { slug: "demo-clinic" } });
    const user = await prisma.user.create({
      data: {
        clinicId: clinic.id,
        role: "PROFESSIONAL",
        name: E2E.professionalName,
        email: E2E.professionalEmail,
        passwordHash: await bcrypt.hash(E2E.password, 10),
      },
    });
    const professional = await prisma.professional.create({
      data: {
        clinicId: clinic.id,
        userId: user.id,
        defaultDurationMinutes: 30,
        availability: { create: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, startMinute: 0, endMinute: 1440 })) },
      },
    });
    const patient = await prisma.patient.create({
      data: {
        clinicId: clinic.id,
        fullName: E2E.todayPatientName,
        phone: "555-0190",
        dateOfBirth: new Date("1988-08-08"),
        notes: "Fictional end-to-end test record.",
      },
    });
    const today = todayDateString(E2E.timeZone);
    await prisma.appointment.create({
      data: {
        clinicId: clinic.id,
        patientId: patient.id,
        professionalId: professional.id,
        startsAt: zonedTimeToUtc(today, 23 * 60, E2E.timeZone),
        endsAt: zonedTimeToUtc(today, 23 * 60 + 30, E2E.timeZone),
        status: "CONFIRMED",
        confirmedAt: new Date(),
        type: "FOLLOW_UP",
      },
    });
  } finally {
    await prisma.$disconnect();
  }
}
