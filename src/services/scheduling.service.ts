import type { DbClient } from "@/lib/db";
import { prisma } from "@/lib/db";
import { BusinessRuleError, ConflictError } from "@/lib/errors";
import { assertCan } from "@/lib/permissions";
import { addDays, getZonedParts, timeToMinutes, toDateString, toTimeString, weekdayOf, zonedTimeToUtc } from "@/lib/time";
import { clock, transaction } from "@/lib/transaction";
import { validate } from "@/lib/validation";
import { INACTIVE_STATUSES } from "@/domain/appointment-status";
import { fromMinute, normalize, toMinute, type Interval } from "@/domain/engine/intervals";
import { findSlots, type ProfessionalCalendar, type RoomCalendar, type SlotCandidate } from "@/domain/engine/slot-finder";
import { bookFirstAvailableSchema, slotSearchSchema, type SlotSearch } from "@/schemas/scheduling";
import { createAppointmentInTx, lockKeys } from "./appointment.service";
import type { Actor } from "@/types";

export const SLOT_GRANULARITY_MINUTES = 15;

export interface SchedulingContext {
  timeZone: string;
  horizon: Interval;
  professionals: (ProfessionalCalendar & { name: string; specialtyIds: string[] })[];
  rooms: (RoomCalendar & { name: string })[];
  patientBusy: Interval[];
  localMinuteOfDay: (absoluteMinute: number) => number;
}

/**
 * Loads everything the engine needs for a horizon of local days [fromDate, toDate] and converts it
 * into absolute-minute calendars: each professional's working windows (per weekday, in the clinic
 * timezone, DST-aware) and the active bookings of professionals, rooms and the patient.
 */
export async function loadSchedulingContext(
  actor: Actor,
  opts: { fromDate: string; toDate: string; patientId?: string | null; professionalIds?: string[] },
  db: DbClient = prisma,
): Promise<SchedulingContext> {
  // Uses `db` (not the global client): inside a transaction every query must run on the
  // transaction's own connection, or lock holders could starve the pool.
  const timeZone = (await db.clinic.findUniqueOrThrow({ where: { id: actor.clinicId }, select: { timezone: true } })).timezone;
  const start = zonedTimeToUtc(opts.fromDate, 0, timeZone);
  const end = zonedTimeToUtc(addDays(opts.toDate, 1), 0, timeZone);
  const horizon = { start: toMinute(start), end: toMinute(end) };
  const overlapping = { startsAt: { lt: end }, endsAt: { gt: start }, status: { notIn: [...INACTIVE_STATUSES] } };

  const [professionals, rooms, patientBookings] = await Promise.all([
    db.professional.findMany({
      where: {
        clinicId: actor.clinicId,
        user: { isActive: true },
        ...(opts.professionalIds ? { id: { in: opts.professionalIds } } : {}),
      },
      include: {
        user: { select: { name: true } },
        specialties: { select: { id: true } },
        availability: true,
        appointments: { where: overlapping, select: { startsAt: true, endsAt: true } },
      },
      orderBy: { user: { name: "asc" } },
    }),
    db.room.findMany({
      where: { clinicId: actor.clinicId, isActive: true },
      include: { appointments: { where: overlapping, select: { startsAt: true, endsAt: true } } },
      orderBy: { name: "asc" },
    }),
    opts.patientId
      ? db.appointment.findMany({ where: { patientId: opts.patientId, ...overlapping }, select: { startsAt: true, endsAt: true } })
      : Promise.resolve([]),
  ]);

  const days: string[] = [];
  for (let d = opts.fromDate; d <= opts.toDate; d = addDays(d, 1)) days.push(d);
  const toInterval = (b: { startsAt: Date; endsAt: Date }) => ({ start: toMinute(b.startsAt), end: toMinute(b.endsAt) });

  return {
    timeZone,
    horizon,
    professionals: professionals.map((p) => ({
      id: p.id,
      name: p.user.name,
      specialtyIds: p.specialties.map((s) => s.id),
      working: normalize(
        days.flatMap((day) =>
          p.availability
            .filter((w) => w.weekday === weekdayOf(day))
            .map((w) => ({
              start: toMinute(zonedTimeToUtc(day, w.startMinute, timeZone)),
              end: toMinute(zonedTimeToUtc(day, w.endMinute, timeZone)),
            })),
        ),
      ),
      busy: normalize(p.appointments.map(toInterval)),
    })),
    rooms: rooms.map((r) => ({ id: r.id, name: r.name, busy: normalize(r.appointments.map(toInterval)) })),
    patientBusy: normalize(patientBookings.map(toInterval)),
    localMinuteOfDay: (m) => {
      const parts = getZonedParts(fromMinute(m), timeZone);
      return parts.hour * 60 + parts.minute;
    },
  };
}

/** Candidate professionals: an explicit one, those with a specialty, or everyone active. */
export function candidateProfessionals(ctx: SchedulingContext, professionalId?: string | null, specialtyId?: string | null) {
  if (professionalId) return ctx.professionals.filter((p) => p.id === professionalId);
  if (specialtyId) return ctx.professionals.filter((p) => p.specialtyIds.includes(specialtyId));
  return ctx.professionals;
}

export interface SlotSuggestion {
  professionalId: string;
  professionalName: string;
  roomId: string | null;
  roomName: string | null;
  date: string;
  startTime: string;
  endTime: string;
  startsAt: string;
}

function toSuggestion(c: SlotCandidate, ctx: SchedulingContext): SlotSuggestion {
  const startsAt = fromMinute(c.start);
  const endsAt = fromMinute(c.end);
  return {
    professionalId: c.professionalId,
    professionalName: ctx.professionals.find((p) => p.id === c.professionalId)!.name,
    roomId: c.roomId,
    roomName: c.roomId ? ctx.rooms.find((r) => r.id === c.roomId)!.name : null,
    date: toDateString(startsAt, ctx.timeZone),
    startTime: toTimeString(startsAt, ctx.timeZone),
    endTime: toTimeString(endsAt, ctx.timeZone),
    startsAt: startsAt.toISOString(),
  };
}

async function search(actor: Actor, q: SlotSearch, limit: number, db: DbClient = prisma) {
  const ctx = await loadSchedulingContext(
    actor,
    { fromDate: q.date, toDate: addDays(q.date, q.days - 1), patientId: q.patientId || null },
    db,
  );
  const professionals = candidateProfessionals(ctx, q.professionalId, q.specialtyId);
  const now = toMinute(clock.now());
  const candidates = findSlots(
    {
      durationMinutes: q.durationMinutes,
      window: ctx.horizon,
      notBefore: Math.ceil(now / SLOT_GRANULARITY_MINUTES) * SLOT_GRANULARITY_MINUTES,
      patientBusy: ctx.patientBusy,
      requiresRoom: q.requiresRoom,
      granularity: SLOT_GRANULARITY_MINUTES,
      preferred:
        q.preferredStart && q.preferredEnd
          ? { startMinuteOfDay: timeToMinutes(q.preferredStart), endMinuteOfDay: timeToMinutes(q.preferredEnd) }
          : undefined,
      limit,
    },
    { professionals, rooms: ctx.rooms, localMinuteOfDay: ctx.localMinuteOfDay },
  );
  return { ctx, candidates };
}

export const schedulingService = {
  /** Ranked free slots for a request (professional/specialty optional, patient-aware). */
  async findSlots(actor: Actor, input: unknown): Promise<SlotSuggestion[]> {
    assertCan(actor, "appointment:write");
    const q = validate(slotSearchSchema, input);
    const { ctx, candidates } = await search(actor, q, q.limit);
    return candidates.map((c) => toSuggestion(c, ctx));
  },

  /**
   * Books the best available slot. Safe under concurrency: candidates are read without locks, then
   * each booking attempt runs the full validation in its own transaction and the database exclusion
   * constraints arbitrate races. On conflict the next candidate is tried; the candidate list is
   * refreshed when exhausted. Ends with a booking, NO_AVAILABILITY, or (after `maxAttempts`) a
   * retryable conflict — never a double booking.
   */
  async bookFirstAvailable(actor: Actor, input: unknown) {
    assertCan(actor, "appointment:write");
    const data = validate(bookFirstAvailableSchema, input);
    const days: string[] = [];
    for (let i = 0; i < data.days; i++) days.push(addDays(data.date, i));

    // Room locks are taken later (inside createAppointmentInTx); a room taken concurrently by a
    // booking for another professional surfaces as a conflict, so retry a few times.
    for (let attempt = 1; ; attempt++) {
      try {
        return await transaction(async (tx) => {
          const professionals = await tx.professional.findMany({
            where: {
              clinicId: actor.clinicId,
              user: { isActive: true },
              ...(data.professionalId ? { id: data.professionalId } : {}),
              ...(data.specialtyId ? { specialties: { some: { id: data.specialtyId } } } : {}),
            },
            select: { id: true },
          });
          // Critical section: lock every (candidate professional, day) and (patient, day) first, in
          // the global key order, then search on a view no competing booking can change.
          await lockKeys(tx, [
            ...professionals.flatMap((p) => days.map((d) => `professional:${p.id}:${d}`)),
            ...days.map((d) => `patient:${data.patientId}:${d}`),
          ]);
          const { ctx, candidates } = await search(actor, { ...data, limit: 1 }, 1, tx);
          const best = candidates[0];
          if (!best) throw new BusinessRuleError("No available slot matches this request in the selected period.");
          const s = toSuggestion(best, ctx);
          return createAppointmentInTx(
            actor,
            {
              patientId: data.patientId,
              professionalId: s.professionalId,
              roomId: s.roomId ?? "",
              date: s.date,
              startTime: s.startTime,
              endTime: s.endTime,
              type: data.type,
              notes: data.notes,
            },
            ctx.timeZone,
            tx,
          );
        });
      } catch (error) {
        if (error instanceof ConflictError && attempt < 5) continue;
        throw error;
      }
    }
  },
};
