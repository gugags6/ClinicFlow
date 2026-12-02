import { prisma } from "@/lib/db";
import { BusinessRuleError, NotFoundError, ValidationError } from "@/lib/errors";
import { assertCan } from "@/lib/permissions";
import { addDays, timeToMinutes, toDateString, toTimeString, zonedTimeToUtc } from "@/lib/time";
import { clock, transaction } from "@/lib/transaction";
import { blankToNull } from "@/lib/utils";
import { validate } from "@/lib/validation";
import { fromMinute, intersect, subtract, toMinute, type Interval } from "@/domain/engine/intervals";
import { solveAllocation, type AllocationRequest } from "@/domain/engine/solver";
import { allocationRangeSchema, applyPlanSchema, waitlistEntrySchema } from "@/schemas/scheduling";
import { recordActivity } from "./activity.service";
import { createAppointmentInTx } from "./appointment.service";
import { candidateProfessionals, loadSchedulingContext, SLOT_GRANULARITY_MINUTES } from "./scheduling.service";
import type { Actor } from "@/types";

const dateOnly = (d: string) => new Date(`${d}T00:00:00.000Z`);
const isoDate = (d: Date) => d.toISOString().slice(0, 10);

export interface PlannedAssignment {
  entryId: string;
  patientName: string;
  priority: number;
  professionalId: string;
  professionalName: string;
  roomId: string | null;
  roomName: string | null;
  date: string;
  startTime: string;
  endTime: string;
}

export const waitlistService = {
  list(actor: Actor, status: "WAITING" | "SCHEDULED" | "CANCELLED" = "WAITING") {
    assertCan(actor, "waitlist:manage");
    return prisma.waitlistEntry.findMany({
      where: { clinicId: actor.clinicId, status },
      include: {
        patient: { select: { id: true, fullName: true } },
        specialty: { select: { name: true } },
        professional: { select: { user: { select: { name: true } } } },
        appointment: { select: { id: true, startsAt: true } },
      },
      orderBy: [{ priority: "desc" }, { createdAt: "asc" }],
      take: 200,
    });
  },

  async create(actor: Actor, input: unknown) {
    assertCan(actor, "waitlist:manage");
    const data = validate(waitlistEntrySchema, input);
    return transaction(async (tx) => {
      const patient = await tx.patient.findFirst({ where: { id: data.patientId, clinicId: actor.clinicId } });
      if (!patient) throw new ValidationError("The selected patient does not exist.", { patientId: ["Patient not found."] });
      if (data.professionalId && !(await tx.professional.findFirst({ where: { id: data.professionalId, clinicId: actor.clinicId } }))) {
        throw new ValidationError("The selected professional does not exist.", { professionalId: ["Professional not found."] });
      }
      if (data.specialtyId && !(await tx.specialty.findFirst({ where: { id: data.specialtyId, clinicId: actor.clinicId } }))) {
        throw new ValidationError("The selected specialty does not exist.", { specialtyId: ["Specialty not found."] });
      }
      const entry = await tx.waitlistEntry.create({
        data: {
          clinicId: actor.clinicId,
          patientId: patient.id,
          specialtyId: blankToNull(data.specialtyId),
          professionalId: blankToNull(data.professionalId),
          durationMinutes: data.durationMinutes,
          earliestDate: dateOnly(data.earliestDate),
          latestDate: dateOnly(data.latestDate),
          preferredStartMinute: data.preferredStart ? timeToMinutes(data.preferredStart) : null,
          preferredEndMinute: data.preferredEnd ? timeToMinutes(data.preferredEnd) : null,
          requiresRoom: data.requiresRoom,
          priority: data.priority,
          notes: blankToNull(data.notes),
          createdById: actor.userId,
        },
      });
      await recordActivity(
        actor,
        { action: "waitlist.added", entityType: "Patient", entityId: patient.id, summary: `Added ${patient.fullName} to the waiting list` },
        tx,
      );
      return entry;
    });
  },

  async cancel(actor: Actor, id: string) {
    assertCan(actor, "waitlist:manage");
    const { count } = await prisma.waitlistEntry.updateMany({
      where: { id, clinicId: actor.clinicId, status: "WAITING" },
      data: { status: "CANCELLED" },
    });
    if (count === 0) throw new NotFoundError("Waiting-list entry");
  },

  /**
   * Proposes an allocation of WAITING entries to free time between `from` and `to` (local dates)
   * using the branch-and-bound solver. Read-only: nothing is booked until the plan is applied.
   */
  async plan(actor: Actor, input: unknown) {
    assertCan(actor, "waitlist:manage");
    const range = validate(allocationRangeSchema, input);
    if (addDays(range.from, 31) < range.to) throw new ValidationError("Plan at most 31 days at a time.", { to: ["Range too long."] });

    const entries = await prisma.waitlistEntry.findMany({
      where: {
        clinicId: actor.clinicId,
        status: "WAITING",
        earliestDate: { lte: dateOnly(range.to) },
        latestDate: { gte: dateOnly(range.from) },
      },
      include: { patient: { select: { id: true, fullName: true } } },
    });
    const ctx = await loadSchedulingContext(actor, { fromDate: range.from, toDate: range.to });

    // Patient bookings in the horizon (constraint C3 against existing appointments).
    const patientIds = [...new Set(entries.map((e) => e.patientId))];
    const patientAppointments = patientIds.length
      ? await prisma.appointment.findMany({
          where: {
            patientId: { in: patientIds },
            startsAt: { lt: fromMinute(ctx.horizon.end) },
            endsAt: { gt: fromMinute(ctx.horizon.start) },
            status: { notIn: ["CANCELLED", "NO_SHOW"] },
          },
          select: { patientId: true, startsAt: true, endsAt: true },
        })
      : [];

    const now = Math.ceil(toMinute(clock.now()) / SLOT_GRANULARITY_MINUTES) * SLOT_GRANULARITY_MINUTES;
    const requests: AllocationRequest[] = entries.map((e) => {
      const first = isoDate(e.earliestDate) > range.from ? isoDate(e.earliestDate) : range.from;
      const last = isoDate(e.latestDate) < range.to ? isoDate(e.latestDate) : range.to;
      const window = {
        start: Math.max(now, toMinute(zonedTimeToUtc(first, 0, ctx.timeZone))),
        end: toMinute(zonedTimeToUtc(addDays(last, 1), 0, ctx.timeZone)),
      };
      let allowed: Interval[] | undefined;
      if (e.preferredStartMinute !== null && e.preferredEndMinute !== null) {
        allowed = [];
        for (let d = first; d <= last; d = addDays(d, 1)) {
          allowed.push({
            start: toMinute(zonedTimeToUtc(d, e.preferredStartMinute, ctx.timeZone)),
            end: toMinute(zonedTimeToUtc(d, e.preferredEndMinute, ctx.timeZone)),
          });
        }
      }
      return {
        id: e.id,
        patientId: e.patientId,
        durationMinutes: e.durationMinutes,
        window,
        allowed,
        candidateProfessionalIds: candidateProfessionals(ctx, e.professionalId, e.specialtyId).map((p) => p.id),
        requiresRoom: e.requiresRoom,
        priority: e.priority,
        patientBusy: patientAppointments
          .filter((a) => a.patientId === e.patientId)
          .map((a) => ({ start: toMinute(a.startsAt), end: toMinute(a.endsAt) })),
      };
    });

    const started = performance.now();
    const result = solveAllocation({
      requests,
      professionals: ctx.professionals.map((p) => ({ id: p.id, free: subtract(p.working, p.busy) })),
      rooms: ctx.rooms.map((r) => ({ id: r.id, free: subtract([ctx.horizon], r.busy) })),
      granularity: SLOT_GRANULARITY_MINUTES,
    });
    const elapsedMs = Math.round(performance.now() - started);

    const byId = new Map(entries.map((e) => [e.id, e]));
    const assignments: PlannedAssignment[] = result.assignments.map((a) => {
      const startsAt = fromMinute(a.start);
      return {
        entryId: a.requestId,
        patientName: byId.get(a.requestId)!.patient.fullName,
        priority: byId.get(a.requestId)!.priority,
        professionalId: a.professionalId,
        professionalName: ctx.professionals.find((p) => p.id === a.professionalId)!.name,
        roomId: a.roomId,
        roomName: a.roomId ? ctx.rooms.find((r) => r.id === a.roomId)!.name : null,
        date: toDateString(startsAt, ctx.timeZone),
        startTime: toTimeString(startsAt, ctx.timeZone),
        endTime: toTimeString(fromMinute(a.end), ctx.timeZone),
      };
    });

    return {
      range,
      timeZone: ctx.timeZone,
      assignments,
      unassigned: result.unassigned.map((u) => ({
        entryId: u.requestId,
        patientName: byId.get(u.requestId)!.patient.fullName,
        priority: byId.get(u.requestId)!.priority,
        reason: u.reason === "NO_CANDIDATES" ? "No free slot matches its constraints" : "Displaced by higher-priority entries",
      })),
      objective: result.objective,
      totalPriority: requests.reduce((sum, r) => sum + r.priority, 0),
      optimal: result.optimal,
      nodesExplored: result.nodesExplored,
      elapsedMs,
      freeMinutes: ctx.professionals.reduce(
        (sum, p) => sum + intersect(subtract(p.working, p.busy), [{ start: now, end: ctx.horizon.end }]).reduce((s, i) => s + i.end - i.start, 0),
        0,
      ),
    };
  },

  /**
   * Books a plan atomically: either every assignment is booked (each re-validated by the full
   * scheduling rules) or none is. If the calendar changed since planning, the whole plan is rejected
   * and should be re-planned.
   */
  async apply(actor: Actor, input: unknown) {
    assertCan(actor, "waitlist:manage");
    assertCan(actor, "appointment:write");
    const { assignments } = validate(applyPlanSchema, input);
    const timeZone = (await prisma.clinic.findUniqueOrThrow({ where: { id: actor.clinicId } })).timezone;

    return transaction(async (tx) => {
      const booked: string[] = [];
      for (const a of assignments) {
        const entry = await tx.waitlistEntry.findFirst({ where: { id: a.entryId, clinicId: actor.clinicId } });
        if (!entry || entry.status !== "WAITING") {
          throw new BusinessRuleError("A waiting-list entry in this plan is no longer waiting. Re-run the planner.");
        }
        const appointment = await createAppointmentInTx(
          actor,
          {
            patientId: entry.patientId,
            professionalId: a.professionalId,
            roomId: a.roomId ?? "",
            date: a.date,
            startTime: a.startTime,
            endTime: a.endTime,
            type: "CONSULTATION",
            notes: entry.notes ? `From waiting list: ${entry.notes}` : "Booked from the waiting list",
          },
          timeZone,
          tx,
        );
        await tx.waitlistEntry.update({ where: { id: entry.id }, data: { status: "SCHEDULED", appointmentId: appointment.id } });
        booked.push(appointment.id);
      }
      return { booked: booked.length, appointmentIds: booked };
    });
  },
};
