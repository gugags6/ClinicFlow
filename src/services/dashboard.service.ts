import { prisma } from "@/lib/db";
import { assertCan, can, isScopedToOwnSchedule } from "@/lib/permissions";
import { addDays, todayDateString, zonedDayRange, zonedTimeToUtc } from "@/lib/time";
import { clock } from "@/lib/transaction";
import { appointmentRepository } from "@/repositories/appointment.repository";
import { activityRepository } from "@/repositories/activity.repository";
import { clinicService } from "./clinic.service";
import type { AppointmentStatus } from "@prisma/client";
import type { Actor } from "@/types";

const METRIC_WINDOW_DAYS = 30;

/**
 * Operational metrics, computed from live database queries. Professionals get the same dashboard
 * scoped to their own schedule; clinic-wide activity is only shown to roles allowed to read it.
 */
export const dashboardService = {
  async getOverview(actor: Actor) {
    assertCan(actor, "dashboard:view");
    const timeZone = await clinicService.getTimezone(actor.clinicId);
    const now = clock.now();
    const today = todayDateString(timeZone, now);
    const { start: todayStart, end: todayEnd } = zonedDayRange(today, timeZone);
    const windowStart = zonedTimeToUtc(addDays(today, -METRIC_WINDOW_DAYS), 0, timeZone);

    const scoped = isScopedToOwnSchedule(actor);
    const professionalId = scoped ? (actor.professionalId ?? "__none__") : undefined;
    const base = { clinicId: actor.clinicId, professionalId };

    const [
      totalPatients,
      totalProfessionals,
      todayByStatus,
      completedInWindow,
      cancelledInWindow,
      upcoming,
      recentActivity,
    ] = await Promise.all([
      scoped
        ? prisma.patient.count({ where: { clinicId: actor.clinicId, appointments: { some: { professionalId } } } })
        : prisma.patient.count({ where: { clinicId: actor.clinicId } }),
      prisma.professional.count({ where: { clinicId: actor.clinicId, user: { isActive: true } } }),
      prisma.appointment.groupBy({
        by: ["status"],
        where: { ...base, startsAt: { gte: todayStart, lt: todayEnd } },
        _count: { _all: true },
      }),
      appointmentRepository.count({ ...base, status: "COMPLETED", from: windowStart, to: todayEnd }),
      appointmentRepository.count({ ...base, status: "CANCELLED", from: windowStart, to: todayEnd }),
      prisma.appointment.findMany({
        where: {
          ...base,
          startsAt: { gte: now },
          status: { in: ["SCHEDULED", "CONFIRMED", "CHECKED_IN"] },
        },
        include: {
          patient: { select: { id: true, fullName: true } },
          professional: { select: { id: true, user: { select: { name: true } } } },
          room: { select: { name: true } },
        },
        orderBy: { startsAt: "asc" },
        take: 8,
      }),
      can(actor.role, "activity:read") ? activityRepository.listRecent(actor.clinicId, 10) : Promise.resolve(null),
    ]);

    const statusCounts = Object.fromEntries(todayByStatus.map((g) => [g.status, g._count._all])) as Partial<
      Record<AppointmentStatus, number>
    >;
    const todayTotal = Object.entries(statusCounts)
      .filter(([status]) => status !== "CANCELLED")
      .reduce((sum, [, n]) => sum + (n ?? 0), 0);

    return {
      timeZone,
      today,
      scoped,
      metricWindowDays: METRIC_WINDOW_DAYS,
      totalPatients,
      totalProfessionals,
      todayTotal,
      todayByStatus: statusCounts,
      completedInWindow,
      cancelledInWindow,
      upcoming,
      recentActivity,
    };
  },
};
