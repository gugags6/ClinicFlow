import type { NotificationChannel, NotificationType, Prisma } from "@prisma/client";
import { prisma, type DbClient } from "@/lib/db";
import { assertCan } from "@/lib/permissions";
import { formatDateTime } from "@/lib/time";
import { clock } from "@/lib/transaction";
import type { Actor } from "@/types";

export const REMINDER_LEAD_MINUTES = 24 * 60;

interface AppointmentFacts {
  id: string;
  clinicId: string;
  startsAt: Date;
  patient: { id: string; fullName: string; email: string | null; phone: string };
  professional: { user: { name: string } };
}

const SUBJECT: Record<NotificationType, string> = {
  APPOINTMENT_SCHEDULED: "Your appointment is scheduled",
  APPOINTMENT_RESCHEDULED: "Your appointment has been rescheduled",
  APPOINTMENT_CANCELLED: "Your appointment has been cancelled",
  APPOINTMENT_REMINDER: "Appointment reminder",
};

function body(type: NotificationType, a: AppointmentFacts, timeZone: string): string {
  const when = formatDateTime(a.startsAt, timeZone);
  const who = a.professional.user.name;
  switch (type) {
    case "APPOINTMENT_SCHEDULED":
      return `Hello ${a.patient.fullName}, your appointment with ${who} is scheduled for ${when}.`;
    case "APPOINTMENT_RESCHEDULED":
      return `Hello ${a.patient.fullName}, your appointment with ${who} has moved to ${when}.`;
    case "APPOINTMENT_CANCELLED":
      return `Hello ${a.patient.fullName}, your appointment with ${who} on ${when} has been cancelled.`;
    case "APPOINTMENT_REMINDER":
      return `Reminder: you have an appointment with ${who} on ${when}.`;
  }
}

function rows(type: NotificationType, a: AppointmentFacts, timeZone: string, runAt: Date): Prisma.NotificationCreateManyInput[] {
  const channels: { channel: NotificationChannel; recipient: string }[] = [{ channel: "SMS", recipient: a.patient.phone }];
  if (a.patient.email) channels.unshift({ channel: "EMAIL", recipient: a.patient.email });
  return channels.map(({ channel, recipient }) => ({
    clinicId: a.clinicId,
    appointmentId: a.id,
    patientId: a.patient.id,
    channel,
    type,
    recipient,
    subject: channel === "EMAIL" ? SUBJECT[type] : null,
    body: body(type, a, timeZone),
    runAt,
  }));
}

/**
 * Transactional outbox: notifications are written in the SAME transaction as the appointment change
 * that causes them, so a message is queued if and only if the change commits. Delivery happens later
 * in the background worker.
 */
export const notificationOutbox = {
  async appointmentScheduled(a: AppointmentFacts, timeZone: string, db: DbClient) {
    await db.notification.createMany({ data: rows("APPOINTMENT_SCHEDULED", a, timeZone, clock.now()) });
    await this.scheduleReminder(a, timeZone, db);
  },

  async appointmentRescheduled(a: AppointmentFacts, timeZone: string, db: DbClient) {
    await this.cancelPendingReminders(a.id, db);
    await db.notification.createMany({ data: rows("APPOINTMENT_RESCHEDULED", a, timeZone, clock.now()) });
    await this.scheduleReminder(a, timeZone, db);
  },

  async appointmentCancelled(a: AppointmentFacts, timeZone: string, db: DbClient) {
    await this.cancelPendingReminders(a.id, db);
    await db.notification.createMany({ data: rows("APPOINTMENT_CANCELLED", a, timeZone, clock.now()) });
  },

  /** Reminder due 24 h before the start; skipped when that moment has already passed. */
  async scheduleReminder(a: AppointmentFacts, timeZone: string, db: DbClient) {
    const runAt = new Date(a.startsAt.getTime() - REMINDER_LEAD_MINUTES * 60_000);
    if (runAt <= clock.now()) return;
    await db.notification.createMany({ data: rows("APPOINTMENT_REMINDER", a, timeZone, runAt) });
  },

  cancelPendingReminders(appointmentId: string, db: DbClient) {
    return db.notification.updateMany({
      where: { appointmentId, type: "APPOINTMENT_REMINDER", status: "PENDING" },
      data: { status: "CANCELLED" },
    });
  },
};

export const notificationService = {
  listForAppointment(actor: Actor, appointmentId: string) {
    assertCan(actor, "activity:read");
    return prisma.notification.findMany({
      where: { clinicId: actor.clinicId, appointmentId },
      orderBy: [{ runAt: "asc" }, { channel: "asc" }],
    });
  },

  async queueStats(actor: Actor) {
    assertCan(actor, "activity:read");
    const groups = await prisma.notification.groupBy({
      by: ["status"],
      where: { clinicId: actor.clinicId },
      _count: { _all: true },
    });
    return Object.fromEntries(groups.map((g) => [g.status, g._count._all])) as Partial<Record<string, number>>;
  },
};
