/**
 * Booking-store stress test:  npm run stress [-- --requests 200 --scenario all]
 *
 * Runs against the dedicated TEST database (TEST_DATABASE_URL) and fires N booking requests
 * simultaneously through the real service layer. After each scenario an independent SQL query checks
 * the core invariant: no two active appointments overlap on the same professional, room or patient.
 *
 *   same-slot        N requests for one professional, same 30-min slot  → exactly 1 succeeds
 *   random           N requests over 4 professionals × 3 rooms, random  → 0 overlaps, only typed errors
 *   first-available  N "book first available" requests for one day       → exactly min(N, capacity)
 *
 * Exits with code 1 if any guarantee is violated.
 */
import { execSync } from "node:child_process";
import { loadEnvConfig } from "@next/env";
import { assertTestDatabaseUrl } from "../tests/test-database";
import { seededRandom } from "../tests/stress/random";

loadEnvConfig(process.cwd());

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
}

const N = Number(arg("requests", "200"));
const SCENARIO = arg("scenario", "all");
const POOL = Number(arg("pool", "20"));

const baseUrl = assertTestDatabaseUrl(
  process.env.TEST_DATABASE_URL ?? "postgresql://clinicflow:clinicflow@localhost:5432/clinicflow_test?schema=public",
);
const url = new URL(baseUrl);
url.searchParams.set("connection_limit", String(POOL));
url.searchParams.set("pool_timeout", "60");
process.env.DATABASE_URL = url.toString();

interface Outcome {
  ok: boolean;
  code: string;
  message?: string;
  ms: number;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]!;
}

async function main() {
  execSync("npx prisma migrate deploy", { stdio: "ignore", env: { ...process.env, DATABASE_URL: baseUrl } });

  const { prisma } = await import("@/lib/db");
  const { normalizeError } = await import("@/lib/errors");
  const { minutesToTime } = await import("@/lib/time");
  const { appointmentService } = await import("@/services/appointment.service");
  const { schedulingService } = await import("@/services/scheduling.service");
  const { countOverlapViolations } = await import("../tests/stress/invariants");
  const { createFixture, nextMonday, resetDatabase } = await import("../tests/integration/helpers");

  await resetDatabase();
  const f = await createFixture();
  const extraPros = await Promise.all(
    ["C", "D"].map(async (x) => {
      const user = await prisma.user.create({
        data: { clinicId: f.clinic.id, role: "PROFESSIONAL", name: `Dr. Test ${x}`, email: `pro.${x}@test.local`, passwordHash: "x" },
      });
      return prisma.professional.create({
        data: {
          clinicId: f.clinic.id,
          userId: user.id,
          availability: { create: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, startMinute: 540, endMinute: 1020 })) },
        },
      });
    }),
  );
  const patients = await prisma.patient.createManyAndReturn({
    data: Array.from({ length: N }, (_, i) => ({
      clinicId: f.clinic.id,
      fullName: `Stress Patient ${i}`,
      phone: `555-9${String(i).padStart(4, "0")}`,
      dateOfBirth: new Date("1990-01-01"),
    })),
    select: { id: true },
  });
  const day = nextMonday();
  const pros = [f.proA.professional.id, f.proB.professional.id, ...extraPros.map((p) => p.id)];
  const rooms = ["", f.room1.id, f.room2.id];

  async function run(name: string, ops: (() => Promise<unknown>)[]) {
    await prisma.notification.deleteMany();
    await prisma.activityLog.deleteMany();
    await prisma.appointment.deleteMany();
    const started = performance.now();
    const outcomes: Outcome[] = await Promise.all(
      ops.map(async (op) => {
        const t = performance.now();
        try {
          await op();
          return { ok: true, code: "BOOKED", ms: performance.now() - t };
        } catch (error) {
          const e = normalizeError(error);
          return { ok: false, code: e.code, message: e.message, ms: performance.now() - t };
        }
      }),
    );
    const wallMs = performance.now() - started;
    const latencies = outcomes.map((o) => o.ms).sort((a, b) => a - b);
    const byCode = outcomes.reduce<Record<string, number>>((acc, o) => ((acc[o.code] = (acc[o.code] ?? 0) + 1), acc), {});
    const violations = await countOverlapViolations(prisma);
    const booked = await prisma.appointment.count();
    const samples: Record<string, string> = {};
    for (const o of outcomes) if (o.message && !samples[o.code]) samples[o.code] = o.message;
    return { name, booked, byCode, samples, violations, wallMs, latencies };
  }

  const results: { name: string; pass: boolean; summary: string }[] = [];
  const report = (r: Awaited<ReturnType<typeof run>>, expectation: string, pass: boolean) => {
    const unexpected = Object.keys(r.byCode).filter((c) => !["BOOKED", "CONFLICT", "BUSINESS_RULE"].includes(c));
    const ok = pass && r.violations === 0 && unexpected.length === 0;
    console.log(`\n▶ ${r.name}  (${N} concurrent requests, pool ${POOL})`);
    console.log(`  outcomes        ${JSON.stringify(r.byCode)}`);
    for (const [code, message] of Object.entries(r.samples)) console.log(`    e.g. ${code}: ${message}`);
    console.log(`  bookings in DB  ${r.booked}   expected: ${expectation}`);
    console.log(`  overlap check   ${r.violations} violation(s)`);
    console.log(
      `  wall time       ${Math.round(r.wallMs)} ms   throughput ${Math.round((N / r.wallMs) * 1000)} req/s   ` +
        `latency p50 ${Math.round(percentile(r.latencies, 50))} ms · p95 ${Math.round(percentile(r.latencies, 95))} ms · max ${Math.round(r.latencies.at(-1) ?? 0)} ms`,
    );
    console.log(`  result          ${ok ? "PASS" : "FAIL"}${unexpected.length ? ` (unexpected error codes: ${unexpected.join(", ")})` : ""}`);
    results.push({ name: r.name, pass: ok, summary: `${r.booked} booked, ${r.violations} overlaps` });
  };

  const book = (patientId: string, professionalId: string, start: number, roomId = "") => () =>
    appointmentService.create(f.reception, {
      patientId,
      professionalId,
      roomId,
      date: day,
      startTime: minutesToTime(start),
      endTime: minutesToTime(start + 30),
      type: "CONSULTATION",
    });

  if (SCENARIO === "all" || SCENARIO === "same-slot") {
    const r = await run("same-slot", patients.map((p) => book(p.id, pros[0]!, 600)));
    report(r, "exactly 1", r.booked === 1);
  }

  if (SCENARIO === "all" || SCENARIO === "random") {
    const rnd = seededRandom(2026).int;
    const r = await run(
      "random",
      patients.map((p) => book(p.id, pros[rnd(pros.length)]!, 540 + rnd(28) * 15, rooms[rnd(rooms.length)])),
    );
    report(r, "> 0 and no overlaps", r.booked > 0);
  }

  if (SCENARIO === "all" || SCENARIO === "first-available") {
    // Dr. A works 09–12 and 13–17: capacity 14 half-hour appointments.
    const capacity = 14;
    const r = await run(
      "first-available",
      patients.map((p) => () =>
        schedulingService.bookFirstAvailable(f.reception, {
          patientId: p.id,
          professionalId: pros[0]!,
          date: day,
          days: 1,
          durationMinutes: 30,
          type: "CONSULTATION",
        }),
      ),
    );
    report(r, `exactly ${Math.min(N, capacity)}`, r.booked === Math.min(N, capacity));
  }

  await prisma.$disconnect();
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${failed.length === 0 ? "ALL GUARANTEES HELD" : `FAILED: ${failed.map((r) => r.name).join(", ")}`}`);
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
