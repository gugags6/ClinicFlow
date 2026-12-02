/**
 * Demo seed. Every record created here is FICTIONAL demonstration data:
 * - names carry a "(Demo)" marker, emails use reserved domains (example.com / clinicflow.test),
 * - phone numbers use the fictional 555-01xx range,
 * - patient notes state that the record is fictional.
 *
 * The seed is idempotent: it does nothing if the demo clinic already exists.
 * Run with: npm run db:seed   (or automatically after `prisma migrate reset`)
 */
import { PrismaClient, type AppointmentStatus, type AppointmentType } from "@prisma/client";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { addDays, timeToMinutes, todayDateString, weekdayOf, zonedTimeToUtc } from "../src/lib/time";

const prisma = new PrismaClient();

const CLINIC_SLUG = "demo-clinic";
const TIMEZONE = process.env.SEED_CLINIC_TIMEZONE || "America/New_York";
// No default password is stored in the repository: use SEED_DEMO_PASSWORD, or generate one.
const PASSWORD = process.env.SEED_DEMO_PASSWORD || `Demo-${randomBytes(6).toString("hex")}-1`;
const GENERATED_PASSWORD = !process.env.SEED_DEMO_PASSWORD;

const PATIENT_NAMES = [
  "Avery Sample", "Jordan Placeholder", "Riley Example", "Casey Fictional", "Morgan Testcase", "Taylor Mockwell",
  "Quinn Dummyson", "Jamie Specimen", "Drew Prototype", "Skyler Demo", "Reese Template", "Parker Sandbox",
  "Rowan Fixture", "Emerson Stub", "Hayden Mockup", "Finley Pretend", "Sage Imaginary", "Dakota Madeup",
  "Kendall Notreal", "Logan Inventa", "Peyton Sampleton", "Cameron Facsimile", "Alexis Trialrun", "Blake Pilotcase",
];

/** Small deterministic PRNG so the demo data is the same on every machine. */
function prng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

async function main() {
  const existing = await prisma.clinic.findUnique({ where: { slug: CLINIC_SLUG } });
  if (existing) {
    console.log("Demo clinic already exists — skipping seed. Use `npm run db:reset` to start fresh.");
    return;
  }

  const rand = prng(42);
  const passwordHash = await bcrypt.hash(PASSWORD, 12);

  const clinic = await prisma.clinic.create({
    data: { name: "ClinicFlow Demo Clinic", slug: CLINIC_SLUG, timezone: TIMEZONE },
  });

  const admin = await prisma.user.create({
    data: { clinicId: clinic.id, name: "Alex Admin (Demo)", email: "admin@clinicflow.test", role: "ADMIN", passwordHash },
  });
  await prisma.user.create({
    data: { clinicId: clinic.id, name: "Robin Reception (Demo)", email: "reception@clinicflow.test", role: "RECEPTIONIST", passwordHash },
  });

  const specialtyNames = ["General Practice", "Cardiology", "Dermatology", "Pediatrics", "Physiotherapy"];
  const specialties = await Promise.all(
    specialtyNames.map((name) => prisma.specialty.create({ data: { clinicId: clinic.id, name } })),
  );
  const spec = (name: string) => ({ id: specialties.find((s) => s.name === name)!.id });

  const weekdayHours = [
    { startMinute: timeToMinutes("08:00"), endMinute: timeToMinutes("12:00") },
    { startMinute: timeToMinutes("13:00"), endMinute: timeToMinutes("17:00") },
  ];
  const professionalDefs = [
    { name: "Dr. Morgan Lee (Demo)", email: "dr.lee@clinicflow.test", license: "DEMO-1001", specialties: ["General Practice"], duration: 30, saturday: true },
    { name: "Dr. Sam Rivera (Demo)", email: "dr.rivera@clinicflow.test", license: "DEMO-1002", specialties: ["Cardiology", "General Practice"], duration: 45, saturday: false },
    { name: "Dr. Kai Novak (Demo)", email: "dr.novak@clinicflow.test", license: "DEMO-1003", specialties: ["Dermatology"], duration: 30, saturday: false },
  ];

  const professionals = [];
  for (const def of professionalDefs) {
    const user = await prisma.user.create({
      data: { clinicId: clinic.id, name: def.name, email: def.email, role: "PROFESSIONAL", passwordHash },
    });
    const availability = [1, 2, 3, 4, 5].flatMap((weekday) => weekdayHours.map((h) => ({ weekday, ...h })));
    if (def.saturday) availability.push({ weekday: 6, startMinute: timeToMinutes("09:00"), endMinute: timeToMinutes("13:00") });
    professionals.push(
      await prisma.professional.create({
        data: {
          clinicId: clinic.id,
          userId: user.id,
          licenseNumber: def.license,
          phone: `555-01${String(10 + professionals.length).padStart(2, "0")}`,
          bio: "Fictional demonstration practitioner.",
          defaultDurationMinutes: def.duration,
          specialties: { connect: def.specialties.map(spec) },
          availability: { create: availability },
        },
      }),
    );
  }

  const rooms = await Promise.all(
    [
      { name: "Consultation Room 1", floor: "Ground floor", isActive: true },
      { name: "Consultation Room 2", floor: "Ground floor", isActive: true },
      { name: "Procedure Room", floor: "First floor", isActive: true },
      { name: "Storage Annex", floor: "Basement", isActive: false, description: "Currently unavailable for appointments." },
    ].map((r) => prisma.room.create({ data: { clinicId: clinic.id, ...r } })),
  );

  const patients = await Promise.all(
    PATIENT_NAMES.map((name, i) => {
      const year = 1950 + Math.floor(rand() * 60);
      const month = 1 + Math.floor(rand() * 12);
      const day = 1 + Math.floor(rand() * 28);
      return prisma.patient.create({
        data: {
          clinicId: clinic.id,
          fullName: `${name} (Demo)`,
          email: `${name.toLowerCase().replace(/\s+/g, ".")}@example.com`,
          phone: `555-01${String(20 + i).padStart(2, "0")}`,
          dateOfBirth: new Date(Date.UTC(year, month - 1, day)),
          notes: "Fictional demonstration record — not a real person.",
        },
      });
    }),
  );

  // Appointments from two weeks ago to one week ahead, inside working hours, never overlapping.
  const today = todayDateString(TIMEZONE);
  const now = new Date();
  const slotStarts = ["08:30", "09:30", "10:30", "13:30", "14:30", "15:30"];
  const types: AppointmentType[] = ["CONSULTATION", "FOLLOW_UP", "EXAMINATION", "PROCEDURE"];
  let patientCursor = 0;
  let created = 0;

  for (let offset = -14; offset <= 7; offset++) {
    const date = addDays(today, offset);
    const weekday = weekdayOf(date);
    if (weekday === 0 || weekday === 6) continue;

    for (const startTime of slotStarts) {
      for (const [index, professional] of professionals.entries()) {
        if (rand() < 0.35) continue; // leave gaps in the schedule
        const startMinute = timeToMinutes(startTime);
        const startsAt = zonedTimeToUtc(date, startMinute, TIMEZONE);
        const endsAt = zonedTimeToUtc(date, startMinute + professional.defaultDurationMinutes, TIMEZONE);

        let status: AppointmentStatus;
        const r = rand();
        if (endsAt <= now) status = r < 0.78 ? "COMPLETED" : r < 0.92 ? "CANCELLED" : "NO_SHOW";
        else if (startsAt <= now) status = "IN_PROGRESS";
        else if (offset === 0) status = r < 0.5 ? "CONFIRMED" : "SCHEDULED";
        else status = r < 0.12 ? "CANCELLED" : r < 0.5 ? "CONFIRMED" : "SCHEDULED";

        const patient = patients[patientCursor++ % patients.length]!;
        const stamp = (minutesBefore: number) => new Date(startsAt.getTime() - minutesBefore * 60_000);
        await prisma.appointment.create({
          data: {
            clinicId: clinic.id,
            patientId: patient.id,
            professionalId: professional.id,
            roomId: rooms[index]!.id,
            startsAt,
            endsAt,
            status,
            type: types[Math.floor(rand() * types.length)]!,
            createdById: admin.id,
            confirmedAt: ["CONFIRMED", "COMPLETED"].includes(status) ? stamp(24 * 60) : null,
            checkedInAt: ["COMPLETED", "IN_PROGRESS"].includes(status) ? stamp(10) : null,
            startedAt: ["COMPLETED", "IN_PROGRESS"].includes(status) ? startsAt : null,
            completedAt: status === "COMPLETED" ? endsAt : null,
            cancelledAt: status === "CANCELLED" ? stamp(48 * 60) : null,
            cancellationReason: status === "CANCELLED" ? "Patient requested cancellation (demo)." : null,
          },
        });
        created++;
      }
    }
  }

  // Waiting list: patients the allocation engine can place (see /waitlist).
  const waitlist = [
    { patient: 0, specialty: "Cardiology", duration: 45, from: 1, to: 10, priority: 3, preferred: null },
    { patient: 3, specialty: "General Practice", duration: 30, from: 1, to: 7, priority: 1, preferred: [9 * 60, 12 * 60] },
    { patient: 6, specialty: "Dermatology", duration: 30, from: 2, to: 12, priority: 2, preferred: [13 * 60, 17 * 60] },
    { patient: 9, specialty: "General Practice", duration: 60, from: 3, to: 14, priority: 1, preferred: null },
    { patient: 12, specialty: null, duration: 30, from: 1, to: 5, priority: 2, preferred: null },
  ];
  for (const w of waitlist) {
    await prisma.waitlistEntry.create({
      data: {
        clinicId: clinic.id,
        patientId: patients[w.patient]!.id,
        specialtyId: w.specialty ? spec(w.specialty).id : null,
        durationMinutes: w.duration,
        earliestDate: new Date(`${addDays(today, w.from)}T00:00:00.000Z`),
        latestDate: new Date(`${addDays(today, w.to)}T00:00:00.000Z`),
        preferredStartMinute: w.preferred?.[0] ?? null,
        preferredEndMinute: w.preferred?.[1] ?? null,
        priority: w.priority,
        notes: "Fictional demo waiting-list entry.",
        createdById: admin.id,
      },
    });
  }

  await prisma.activityLog.create({
    data: {
      clinicId: clinic.id,
      actorId: admin.id,
      action: "system.seeded",
      entityType: "Clinic",
      entityId: clinic.id,
      summary: `Loaded fictional demo data (${patients.length} patients, ${created} appointments)`,
    },
  });

  console.log(`Seeded demo clinic (${TIMEZONE}): ${professionals.length} professionals, ${patients.length} patients, ${created} appointments.`);
  console.log(`Demo accounts: admin@clinicflow.test, reception@clinicflow.test, dr.lee@clinicflow.test`);
  console.log(GENERATED_PASSWORD
    ? `Generated demo password (shown once, not stored): ${PASSWORD}`
    : "Demo password: the value of SEED_DEMO_PASSWORD");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
