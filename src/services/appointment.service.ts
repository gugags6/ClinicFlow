import { validate } from "@/lib/validation";
import type { Prisma } from "@prisma/client";
import type { DbClient } from "@/lib/db";
import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { assertCan, isScopedToOwnSchedule } from "@/lib/permissions";
import {
  addDays,
  formatDateTime,
  timeToMinutes,
  toDateString,
  toTimeString,
  todayDateString,
  weekdayOf,
  zonedTimeToUtc,
} from "@/lib/time";
import { clock, transaction } from "@/lib/transaction";
import { blankToNull, paginate } from "@/lib/utils";
import {
  ACTION_LABEL,
  ACTION_PERMISSION,
  ACTION_TARGET,
  RESCHEDULABLE_STATUSES,
  STATUS_LABEL,
  TERMINAL_STATUSES,
  canTransition,
  type AppointmentAction,
} from "@/domain/appointment-status";
import { isWithinAvailability, validateDuration } from "@/domain/scheduling";
import { appointmentRepository, type AppointmentWithRelations } from "@/repositories/appointment.repository";
import { patientRepository } from "@/repositories/patient.repository";
import { professionalRepository } from "@/repositories/professional.repository";
import { roomRepository } from "@/repositories/room.repository";
import {
  appointmentFilterSchema,
  cancelAppointmentSchema,
  createAppointmentSchema,
  rescheduleAppointmentSchema,
  updateAppointmentDetailsSchema,
  type AppointmentFilter,
  type CreateAppointmentData,
} from "@/schemas/appointment";
import { recordActivity } from "./activity.service";
import { notificationOutbox } from "./notification.service";
import { clinicService } from "./clinic.service";
import type { Actor } from "@/types";

interface SlotRequest {
  professionalId: string;
  roomId?: string;
  date: string;
  startTime: string;
  endTime: string;
}

interface ResolvedSlot {
  professionalId: string;
  roomId: string | null;
  startsAt: Date;
  endsAt: Date;
}

const STATUS_TIMESTAMP: Partial<Record<AppointmentAction, keyof Prisma.AppointmentUncheckedUpdateInput>> = {
  confirm: "confirmedAt",
  check_in: "checkedInAt",
  start: "startedAt",
  complete: "completedAt",
  cancel: "cancelledAt",
};

function describeRange(startsAt: Date, endsAt: Date, timeZone: string): string {
  return `${formatDateTime(startsAt, timeZone)}–${toTimeString(endsAt, timeZone)}`;
}

/** Throws ForbiddenError when a professional tries to act on another professional's appointment. */
function assertOwnership(actor: Actor, appointment: { professionalId: string }) {
  if (isScopedToOwnSchedule(actor) && appointment.professionalId !== actor.professionalId) {
    throw new ForbiddenError("You can only manage your own appointments.");
  }
}

async function loadRoom(actor: Actor, roomId: string, db: DbClient) {
  const room = await roomRepository.findById(actor.clinicId, roomId, db);
  if (!room) throw new ValidationError("The selected room does not exist.", { roomId: ["Room not found."] });
  if (!room.isActive) {
    throw new BusinessRuleError("The selected room is not available for bookings.", { roomId: ["Room is inactive."] });
  }
  return room;
}

async function assertRoomFree(roomId: string, startsAt: Date, endsAt: Date, timeZone: string, excludeId: string | undefined, db: DbClient) {
  const conflict = await appointmentRepository.findRoomConflict(roomId, startsAt, endsAt, excludeId, db);
  if (conflict) {
    const message = `The room is already reserved for ${describeRange(conflict.startsAt, conflict.endsAt, timeZone)}.`;
    throw new ConflictError(message, { roomId: [message] });
  }
}

/**
 * Validates a requested time slot against every scheduling rule and returns UTC instants.
 * Rules: valid range and duration, not in the past, professional exists and is active, slot inside the
 * professional's working hours, no overlap for the professional, the room or the patient.
 */
async function resolveSlot(
  actor: Actor,
  timeZone: string,
  slot: SlotRequest,
  patientId: string,
  excludeAppointmentId: string | undefined,
  db: DbClient,
): Promise<ResolvedSlot> {
  const startMinute = timeToMinutes(slot.startTime);
  const endMinute = timeToMinutes(slot.endTime);
  const durationProblem = validateDuration(startMinute, endMinute);
  if (durationProblem) {
    const message = {
      END_BEFORE_START: "End time must be after start time.",
      TOO_SHORT: "Appointments must last at least 5 minutes.",
      TOO_LONG: "Appointments cannot last longer than 8 hours.",
    }[durationProblem];
    throw new ValidationError(message, { endTime: [message] });
  }

  const startsAt = zonedTimeToUtc(slot.date, startMinute, timeZone);
  const endsAt = zonedTimeToUtc(slot.date, endMinute, timeZone);
  // Wall-clock times skipped by a daylight-saving change do not exist locally.
  if (toTimeString(startsAt, timeZone) !== slot.startTime || toTimeString(endsAt, timeZone) !== slot.endTime) {
    throw new ValidationError("The selected time does not exist in the clinic timezone (daylight-saving change).", {
      startTime: ["Invalid local time."],
    });
  }
  if (startsAt.getTime() < clock.now().getTime()) {
    throw new BusinessRuleError("Appointments cannot be scheduled in the past.", {
      startTime: ["Choose a future date and time."],
    });
  }

  const professional = await professionalRepository.findById(actor.clinicId, slot.professionalId, db);
  if (!professional) {
    throw new ValidationError("The selected professional does not exist.", { professionalId: ["Professional not found."] });
  }
  if (!professional.user.isActive) {
    throw new BusinessRuleError("The selected professional is not active.", { professionalId: ["Professional is inactive."] });
  }

  if (!isWithinAvailability(professional.availability, weekdayOf(slot.date), startMinute, endMinute)) {
    const message = `${professional.user.name} is not available at this time. Choose a slot within their working hours.`;
    throw new BusinessRuleError(message, { startTime: ["Outside the professional's working hours."] });
  }

  const roomId = blankToNull(slot.roomId);
  if (roomId) await loadRoom(actor, roomId, db);

  // Serialise competing bookings for the same resources on the same day (see lockBookingResources).
  await lockBookingResources(db, slot.date, { professionalId: professional.id, roomId, patientId });

  const professionalConflict = await appointmentRepository.findProfessionalConflict(
    professional.id,
    startsAt,
    endsAt,
    excludeAppointmentId,
    db,
  );
  if (professionalConflict) {
    const message = `${professional.user.name} already has an appointment at ${describeRange(professionalConflict.startsAt, professionalConflict.endsAt, timeZone)}.`;
    throw new ConflictError(message, { startTime: ["Overlaps another appointment."] });
  }

  if (roomId) await assertRoomFree(roomId, startsAt, endsAt, timeZone, excludeAppointmentId, db);

  const patientConflict = await appointmentRepository.findPatientConflict(patientId, startsAt, endsAt, excludeAppointmentId, db);
  if (patientConflict) {
    const message = `The patient already has an appointment at ${describeRange(patientConflict.startsAt, patientConflict.endsAt, timeZone)}.`;
    throw new ConflictError(message, { startTime: ["The patient is already booked at this time."] });
  }

  return { professionalId: professional.id, roomId, startsAt, endsAt };
}

/**
 * Per-resource booking locks. Concurrent inserts of overlapping rows can deadlock on the exclusion
 * constraints (each transaction waits for the other's uncommitted row; PostgreSQL only breaks the
 * cycle after deadlock_timeout). Taking transaction-scoped advisory locks on every resource the
 * booking touches — per local day, always in sorted order — makes competing bookings run one after
 * another (deadlock-free), while bookings for different resources or days stay fully parallel.
 * The exclusion constraints remain the last line of defence.
 */
export async function lockBookingResources(
  db: DbClient,
  date: string,
  resources: { professionalId: string; roomId?: string | null; patientId?: string | null },
) {
  const keys = [
    `professional:${resources.professionalId}:${date}`,
    resources.roomId ? `room:${resources.roomId}:${date}` : null,
    resources.patientId ? `patient:${resources.patientId}:${date}` : null,
  ]
    .filter((k): k is string => k !== null);
  await lockKeys(db, keys);
}

/**
 * Acquires transaction-scoped advisory locks in one global order (sorted keys). All booking paths use
 * this order, so lock acquisition can never deadlock. Re-acquiring a held key is a no-op wait.
 */
export const LOCK_TIMEOUT_MS = 10_000;

export async function lockKeys(db: DbClient, keys: string[]) {
  // Bound the wait: under overload a request fails with a typed, retryable error instead of hanging.
  await db.$executeRawUnsafe(`SET LOCAL lock_timeout = '${LOCK_TIMEOUT_MS}ms'`);
  for (const key of [...new Set(keys)].sort()) {
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
  }
}

async function loadForUpdate(actor: Actor, id: string, db: DbClient) {
  const appointment = await appointmentRepository.findById(actor.clinicId, id, db);
  if (!appointment) throw new NotFoundError("Appointment");
  assertOwnership(actor, appointment);
  return appointment;
}

/** Optimistic concurrency: the update only applies if the status has not changed meanwhile. */
async function updateIfStatusUnchanged(
  appointment: AppointmentWithRelations,
  data: Prisma.AppointmentUncheckedUpdateManyInput,
  db: DbClient,
) {
  const { count } = await db.appointment.updateMany({
    where: { id: appointment.id, status: appointment.status, updatedAt: appointment.updatedAt },
    data,
  });
  if (count === 0) {
    throw new ConflictError("This appointment was modified by someone else. Refresh the page and try again.");
  }
  return (await appointmentRepository.findById(appointment.clinicId, appointment.id, db))!;
}

/**
 * Creates an appointment inside an existing transaction after running every scheduling rule, and
 * queues the patient notifications in the same transaction (outbox). Shared by manual booking, the
 * engine's first-available booking and waiting-list allocation. Caller must check permissions.
 */
export async function createAppointmentInTx(
  actor: Actor,
  data: CreateAppointmentData,
  timeZone: string,
  tx: DbClient,
): Promise<AppointmentWithRelations> {
  const patient = await patientRepository.findById(actor.clinicId, data.patientId, tx);
  if (!patient) throw new ValidationError("The selected patient does not exist.", { patientId: ["Patient not found."] });

  const slot = await resolveSlot(actor, timeZone, data, patient.id, undefined, tx);
  const appointment = await appointmentRepository.create(
    {
      clinicId: actor.clinicId,
      patientId: patient.id,
      professionalId: slot.professionalId,
      roomId: slot.roomId,
      startsAt: slot.startsAt,
      endsAt: slot.endsAt,
      type: data.type,
      notes: blankToNull(data.notes),
      status: "SCHEDULED",
      createdById: actor.userId,
    },
    tx,
  );
  await recordActivity(
    actor,
    {
      action: "appointment.created",
      entityType: "Appointment",
      entityId: appointment.id,
      summary: `Scheduled ${patient.fullName} with ${appointment.professional.user.name} on ${describeRange(slot.startsAt, slot.endsAt, timeZone)}`,
    },
    tx,
  );
  await notificationOutbox.appointmentScheduled(appointment, timeZone, tx);
  return appointment;
}

export const appointmentService = {
  async list(actor: Actor, filter: AppointmentFilter = {}) {
    assertCan(actor, "appointment:read");
    const f = validate(appointmentFilterSchema, filter);
    const timeZone = await clinicService.getTimezone(actor.clinicId);
    const professionalId = isScopedToOwnSchedule(actor) ? (actor.professionalId ?? "__none__") : f.professionalId;
    const { items, total } = await appointmentRepository.search(
      {
        clinicId: actor.clinicId,
        from: f.from ? zonedTimeToUtc(f.from, 0, timeZone) : undefined,
        to: f.to ? zonedTimeToUtc(addDays(f.to, 1), 0, timeZone) : undefined,
        professionalId,
        patientId: f.patientId,
        roomId: f.roomId,
        status: f.status,
      },
      { skip: (f.page - 1) * f.pageSize, take: f.pageSize },
    );
    return { ...paginate(items, total, f.page, f.pageSize), timeZone };
  },

  /** Appointments for a 7-day window starting at `weekStart` (calendar view). */
  async calendar(actor: Actor, weekStart: string, professionalId?: string) {
    assertCan(actor, "appointment:read");
    const timeZone = await clinicService.getTimezone(actor.clinicId);
    const scopedId = isScopedToOwnSchedule(actor) ? (actor.professionalId ?? "__none__") : professionalId;
    const items = await appointmentRepository.listInRange({
      clinicId: actor.clinicId,
      from: zonedTimeToUtc(weekStart, 0, timeZone),
      to: zonedTimeToUtc(addDays(weekStart, 7), 0, timeZone),
      professionalId: scopedId,
      statuses: ["SCHEDULED", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS", "COMPLETED", "NO_SHOW"],
    });
    return { items, timeZone };
  },

  async get(actor: Actor, id: string) {
    assertCan(actor, "appointment:read");
    const appointment = await appointmentRepository.findById(actor.clinicId, id);
    if (!appointment) throw new NotFoundError("Appointment");
    if (isScopedToOwnSchedule(actor) && appointment.professionalId !== actor.professionalId) {
      throw new NotFoundError("Appointment");
    }
    return appointment;
  },

  async create(actor: Actor, input: unknown) {
    assertCan(actor, "appointment:write");
    const data = validate(createAppointmentSchema, input);
    const timeZone = await clinicService.getTimezone(actor.clinicId);
    return transaction((tx) => createAppointmentInTx(actor, data, timeZone, tx));
  },

  /** Moves an appointment to another time and/or professional. Confirmation must be repeated. */
  async reschedule(actor: Actor, id: string, input: unknown) {
    assertCan(actor, "appointment:write");
    const data = validate(rescheduleAppointmentSchema, input);
    const timeZone = await clinicService.getTimezone(actor.clinicId);

    return transaction(async (tx) => {
      const appointment = await loadForUpdate(actor, id, tx);
      if (!RESCHEDULABLE_STATUSES.includes(appointment.status)) {
        throw new BusinessRuleError(
          `Only scheduled or confirmed appointments can be rescheduled (current status: ${STATUS_LABEL[appointment.status]}).`,
        );
      }
      const slot = await resolveSlot(actor, timeZone, data, appointment.patientId, appointment.id, tx);
      const updated = await updateIfStatusUnchanged(
        appointment,
        {
          professionalId: slot.professionalId,
          roomId: slot.roomId,
          startsAt: slot.startsAt,
          endsAt: slot.endsAt,
          status: "SCHEDULED",
          confirmedAt: null,
        },
        tx,
      );
      await notificationOutbox.appointmentRescheduled(updated, timeZone, tx);
      await recordActivity(
        actor,
        {
          action: "appointment.rescheduled",
          entityType: "Appointment",
          entityId: id,
          summary: `Rescheduled ${appointment.patient.fullName} from ${describeRange(appointment.startsAt, appointment.endsAt, timeZone)} to ${describeRange(slot.startsAt, slot.endsAt, timeZone)}`,
          metadata: {
            from: { startsAt: appointment.startsAt.toISOString(), professionalId: appointment.professionalId },
            to: { startsAt: slot.startsAt.toISOString(), professionalId: slot.professionalId },
          },
        },
        tx,
      );
      return updated;
    });
  },

  /** Edits non-scheduling details (type, notes, room assignment). */
  async updateDetails(actor: Actor, id: string, input: unknown) {
    assertCan(actor, "appointment:write");
    const data = validate(updateAppointmentDetailsSchema, input);
    const timeZone = await clinicService.getTimezone(actor.clinicId);

    return transaction(async (tx) => {
      const appointment = await loadForUpdate(actor, id, tx);
      if (TERMINAL_STATUSES.includes(appointment.status)) {
        throw new BusinessRuleError(`A ${STATUS_LABEL[appointment.status].toLowerCase()} appointment can no longer be edited.`);
      }
      const roomId = blankToNull(data.roomId);
      if (roomId && roomId !== appointment.roomId) {
        await loadRoom(actor, roomId, tx);
        await lockBookingResources(tx, toDateString(appointment.startsAt, timeZone), {
          professionalId: appointment.professionalId,
          roomId,
        });
        await assertRoomFree(roomId, appointment.startsAt, appointment.endsAt, timeZone, appointment.id, tx);
      }
      const updated = await updateIfStatusUnchanged(
        appointment,
        { roomId, type: data.type, notes: blankToNull(data.notes) },
        tx,
      );
      await recordActivity(
        actor,
        {
          action: "appointment.updated",
          entityType: "Appointment",
          entityId: id,
          summary: `Updated appointment details for ${appointment.patient.fullName}`,
        },
        tx,
      );
      return updated;
    });
  },

  /** Applies a lifecycle action (confirm, check in, start, complete, cancel, no-show). */
  async transition(actor: Actor, id: string, action: AppointmentAction, input: unknown = {}) {
    if (!(action in ACTION_TARGET)) throw new ValidationError("Unknown appointment action.");
    assertCan(actor, ACTION_PERMISSION[action]);
    const reason = action === "cancel" ? validate(cancelAppointmentSchema, input).reason : null;
    const timeZone = await clinicService.getTimezone(actor.clinicId);

    return transaction(async (tx) => {
      const appointment = await loadForUpdate(actor, id, tx);
      const target = ACTION_TARGET[action];
      if (!canTransition(appointment.status, target)) {
        throw new BusinessRuleError(
          `Cannot ${ACTION_LABEL[action].toLowerCase()} an appointment that is ${STATUS_LABEL[appointment.status].toLowerCase()}.`,
        );
      }

      const now = clock.now();
      if (action === "check_in" && toDateString(appointment.startsAt, timeZone) !== todayDateString(timeZone, now)) {
        throw new BusinessRuleError("Patients can only be checked in on the day of the appointment.");
      }
      if (action === "no_show" && now < appointment.startsAt) {
        throw new BusinessRuleError("An appointment can only be marked as no-show after its start time.");
      }

      const timestampField = STATUS_TIMESTAMP[action];
      const updated = await updateIfStatusUnchanged(
        appointment,
        {
          status: target,
          ...(timestampField ? { [timestampField]: now } : {}),
          ...(reason ? { cancellationReason: reason } : {}),
        },
        tx,
      );
      if (action === "cancel") await notificationOutbox.appointmentCancelled(updated, timeZone, tx);
      await recordActivity(
        actor,
        {
          action: `appointment.${action}`,
          entityType: "Appointment",
          entityId: id,
          summary: `${STATUS_LABEL[target]}: ${appointment.patient.fullName} with ${appointment.professional.user.name} (${describeRange(appointment.startsAt, appointment.endsAt, timeZone)})${reason ? ` — ${reason}` : ""}`,
          metadata: { from: appointment.status, to: target },
        },
        tx,
      );
      return updated;
    });
  },

  cancel(actor: Actor, id: string, input: unknown) {
    return this.transition(actor, id, "cancel", input);
  },

  /** Form values for an existing appointment expressed in the clinic timezone. */
  toSlotFields(appointment: { startsAt: Date; endsAt: Date }, timeZone: string) {
    return {
      date: toDateString(appointment.startsAt, timeZone),
      startTime: toTimeString(appointment.startsAt, timeZone),
      endTime: toTimeString(appointment.endsAt, timeZone),
    };
  },

};
