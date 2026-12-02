import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { InMemoryTransport, MockFileTransport, type TransportMap } from "@/lib/notifications/transport";
import { clock } from "@/lib/transaction";
import { appointmentService } from "@/services/appointment.service";
import { processBatch } from "@/worker/notification-worker";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { appointmentInput, createFixture, resetDatabase, type Fixture } from "./helpers";

let f: Fixture;

beforeEach(async () => {
  await resetDatabase();
  f = await createFixture();
  await prisma.patient.update({ where: { id: f.patient1.id }, data: { email: "patient.one@example.com" } });
});

afterEach(() => vi.restoreAllMocks());
afterAll(() => prisma.$disconnect());

const memory = (): { transports: TransportMap; email: InMemoryTransport; sms: InMemoryTransport } => {
  const email = new InMemoryTransport();
  const sms = new InMemoryTransport();
  return { transports: { EMAIL: email, SMS: sms }, email, sms };
};

describe("transactional outbox", () => {
  it("queues confirmation messages and a 24 h reminder with the booking", async () => {
    const appointment = await appointmentService.create(f.reception, appointmentInput(f));
    const rows = await prisma.notification.findMany({ where: { appointmentId: appointment.id }, orderBy: { runAt: "asc" } });

    expect(rows.map((r) => `${r.type}:${r.channel}`).sort()).toEqual([
      "APPOINTMENT_REMINDER:EMAIL",
      "APPOINTMENT_REMINDER:SMS",
      "APPOINTMENT_SCHEDULED:EMAIL",
      "APPOINTMENT_SCHEDULED:SMS",
    ]);
    const reminder = rows.find((r) => r.type === "APPOINTMENT_REMINDER")!;
    expect(reminder.runAt.getTime()).toBe(appointment.startsAt.getTime() - 24 * 3600_000);
  });

  it("queues nothing when the booking is rejected (same transaction)", async () => {
    await appointmentService.create(f.reception, appointmentInput(f));
    const before = await prisma.notification.count();
    await expect(appointmentService.create(f.reception, appointmentInput(f, { patientId: f.patient2.id }))).rejects.toThrow();
    expect(await prisma.notification.count()).toBe(before);
  });

  it("cancels pending reminders when the appointment is cancelled", async () => {
    const appointment = await appointmentService.create(f.reception, appointmentInput(f));
    await appointmentService.cancel(f.reception, appointment.id, { reason: "Patient request" });
    const rows = await prisma.notification.findMany({ where: { appointmentId: appointment.id } });
    expect(rows.filter((r) => r.type === "APPOINTMENT_REMINDER").every((r) => r.status === "CANCELLED")).toBe(true);
    expect(rows.filter((r) => r.type === "APPOINTMENT_CANCELLED")).toHaveLength(2);
  });
});

describe("background worker", () => {
  it("delivers due messages and leaves future reminders queued", async () => {
    await appointmentService.create(f.reception, appointmentInput(f));
    const { transports, email, sms } = memory();

    const result = await processBatch({ workerId: "w1", transports });
    expect(result).toMatchObject({ claimed: 2, sent: 2 });
    expect(email.sent[0]).toMatchObject({ to: "patient.one@example.com", subject: "Your appointment is scheduled" });
    expect(sms.sent[0]!.to).toBe("555-0100");
    expect(await prisma.notification.count({ where: { status: "SENT" } })).toBe(2);
    expect(await prisma.notification.count({ where: { status: "PENDING", type: "APPOINTMENT_REMINDER" } })).toBe(2);
  });

  it("sends reminders once they are due", async () => {
    const appointment = await appointmentService.create(f.reception, appointmentInput(f));
    const { transports, sms } = memory();
    await processBatch({ workerId: "w1", transports });
    const later = new Date(appointment.startsAt.getTime() - 23 * 3600_000);
    await processBatch({ workerId: "w1", transports, now: () => later });
    expect(sms.sent.map((m) => m.body)).toEqual([expect.stringMatching(/is scheduled/), expect.stringMatching(/^Reminder/)]);
  });

  it("retries failures with exponential backoff and gives up after maxAttempts", async () => {
    const appointment = await appointmentService.create(f.reception, appointmentInput(f));
    await prisma.notification.updateMany({ where: { appointmentId: appointment.id }, data: { maxAttempts: 2 } });
    await prisma.notification.deleteMany({ where: { channel: "EMAIL" } });
    await prisma.notification.deleteMany({ where: { type: "APPOINTMENT_REMINDER" } });
    const { transports, sms } = memory();
    sms.failNext = 5;

    let now = new Date();
    const first = await processBatch({ workerId: "w1", transports, now: () => now, baseBackoffMs: 1000 });
    expect(first).toMatchObject({ claimed: 1, retried: 1 });
    const row = await prisma.notification.findFirstOrThrow({ where: { channel: "SMS" } });
    expect(row).toMatchObject({ status: "PENDING", attempts: 1, lastError: "Simulated provider failure" });
    expect(row.runAt.getTime()).toBe(now.getTime() + 1000);

    // Not due yet → nothing claimed.
    expect((await processBatch({ workerId: "w1", transports, now: () => now })).claimed).toBe(0);
    now = new Date(now.getTime() + 1500);
    const second = await processBatch({ workerId: "w1", transports, now: () => now, baseBackoffMs: 1000 });
    expect(second).toMatchObject({ claimed: 1, failed: 1 });
    expect((await prisma.notification.findFirstOrThrow({ where: { channel: "SMS" } })).status).toBe("FAILED");
  });

  it("reclaims jobs whose worker died while processing", async () => {
    await appointmentService.create(f.reception, appointmentInput(f));
    await prisma.notification.updateMany({
      where: { type: "APPOINTMENT_SCHEDULED" },
      data: { status: "PROCESSING", lockedBy: "dead-worker", lockedAt: new Date(Date.now() - 10 * 60_000) },
    });
    const { transports } = memory();
    expect((await processBatch({ workerId: "w2", transports })).sent).toBe(2);
  });

  it("delivers every message exactly once with 4 concurrent workers (SKIP LOCKED)", async () => {
    // 60 appointments × 2 immediate messages = 120 due jobs.
    const patients = await Promise.all(
      Array.from({ length: 60 }, (_, i) =>
        prisma.patient.create({ data: { clinicId: f.clinic.id, fullName: `Load ${i}`, phone: `555-1${i}`, dateOfBirth: new Date("1990-01-01") } }),
      ),
    );
    const appointment = await appointmentService.create(f.reception, appointmentInput(f));
    const rows = patients.flatMap((p) =>
      (["EMAIL", "SMS"] as const).map((channel) => ({
        clinicId: f.clinic.id,
        appointmentId: appointment.id,
        patientId: p.id,
        channel,
        type: "APPOINTMENT_SCHEDULED" as const,
        recipient: `${p.id}-${channel}`,
        body: "load test",
      })),
    );
    await prisma.notification.deleteMany();
    await prisma.notification.createMany({ data: rows });

    const { transports, email, sms } = memory();
    const worker = async (id: string) => {
      while ((await processBatch({ workerId: id, transports, batchSize: 7 })).claimed > 0) {
        /* drain */
      }
    };
    await Promise.all(["w1", "w2", "w3", "w4"].map(worker));

    const delivered = [...email.sent, ...sms.sent].map((m) => m.notificationId);
    expect(delivered).toHaveLength(120);
    expect(new Set(delivered).size).toBe(120);
    expect(await prisma.notification.count({ where: { status: "SENT" } })).toBe(120);
  });

  it("the mock file transport writes deliveries to a local JSONL outbox (no network)", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "clinicflow-outbox-"));
    const transport = new MockFileTransport("SMS", dir);
    const { providerMessageId } = await transport.send({ notificationId: "n1", channel: "SMS", to: "555-0100", subject: null, body: "Hi" });
    const line = JSON.parse((await readFile(path.join(dir, "sms.jsonl"), "utf8")).trim());
    expect(line).toMatchObject({ providerMessageId, notificationId: "n1", to: "555-0100", body: "Hi" });
  });

  it("does not schedule a reminder when the appointment is less than 24 h away", async () => {
    const appointment = await appointmentService.create(f.reception, appointmentInput(f));
    vi.spyOn(clock, "now").mockReturnValue(new Date(appointment.startsAt.getTime() - 3600_000));
    await appointmentService.reschedule(f.reception, appointment.id, {
      professionalId: f.proA.professional.id,
      date: appointmentInput(f).date,
      startTime: "11:00",
      endTime: "11:30",
    });
    const pendingReminders = await prisma.notification.count({ where: { type: "APPOINTMENT_REMINDER", status: "PENDING" } });
    expect(pendingReminders).toBe(0);
  });
});
