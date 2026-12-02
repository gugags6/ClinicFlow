import type { AppointmentStatus, Prisma } from "@prisma/client";
import { prisma, type DbClient } from "@/lib/db";
import { INACTIVE_STATUSES } from "@/domain/appointment-status";

export const appointmentInclude = {
  patient: { select: { id: true, fullName: true, phone: true, email: true } },
  professional: { select: { id: true, user: { select: { name: true } } } },
  room: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.AppointmentInclude;

export type AppointmentWithRelations = Prisma.AppointmentGetPayload<{ include: typeof appointmentInclude }>;

export interface AppointmentQuery {
  clinicId: string;
  from?: Date;
  to?: Date;
  professionalId?: string;
  patientId?: string;
  roomId?: string;
  status?: AppointmentStatus;
  statuses?: AppointmentStatus[];
}

function buildWhere(q: AppointmentQuery): Prisma.AppointmentWhereInput {
  const where: Prisma.AppointmentWhereInput = { clinicId: q.clinicId };
  if (q.from || q.to) {
    where.startsAt = { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lt: q.to } : {}) };
  }
  if (q.professionalId) where.professionalId = q.professionalId;
  if (q.patientId) where.patientId = q.patientId;
  if (q.roomId) where.roomId = q.roomId;
  if (q.status) where.status = q.status;
  else if (q.statuses) where.status = { in: q.statuses };
  return where;
}

/** Overlap condition for half-open intervals [startsAt, endsAt). */
function overlapping(startsAt: Date, endsAt: Date, excludeId?: string): Prisma.AppointmentWhereInput {
  return {
    status: { notIn: [...INACTIVE_STATUSES] },
    startsAt: { lt: endsAt },
    endsAt: { gt: startsAt },
    ...(excludeId ? { id: { not: excludeId } } : {}),
  };
}

export const appointmentRepository = {
  async search(
    q: AppointmentQuery,
    page: { skip: number; take: number; order?: "asc" | "desc" },
    db: DbClient = prisma,
  ) {
    const where = buildWhere(q);
    const [items, total] = await Promise.all([
      db.appointment.findMany({
        where,
        include: appointmentInclude,
        orderBy: [{ startsAt: page.order ?? "asc" }, { id: "asc" }],
        skip: page.skip,
        take: page.take,
      }),
      db.appointment.count({ where }),
    ]);
    return { items, total };
  },

  listInRange(q: AppointmentQuery, db: DbClient = prisma) {
    return db.appointment.findMany({
      where: buildWhere(q),
      include: appointmentInclude,
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    });
  },

  count(q: AppointmentQuery, db: DbClient = prisma) {
    return db.appointment.count({ where: buildWhere(q) });
  },

  findById(clinicId: string, id: string, db: DbClient = prisma) {
    return db.appointment.findFirst({ where: { id, clinicId }, include: appointmentInclude });
  },

  findProfessionalConflict(professionalId: string, startsAt: Date, endsAt: Date, excludeId?: string, db: DbClient = prisma) {
    return db.appointment.findFirst({
      where: { professionalId, ...overlapping(startsAt, endsAt, excludeId) },
      select: { id: true, startsAt: true, endsAt: true },
    });
  },

  findRoomConflict(roomId: string, startsAt: Date, endsAt: Date, excludeId?: string, db: DbClient = prisma) {
    return db.appointment.findFirst({
      where: { roomId, ...overlapping(startsAt, endsAt, excludeId) },
      select: { id: true, startsAt: true, endsAt: true },
    });
  },

  findPatientConflict(patientId: string, startsAt: Date, endsAt: Date, excludeId?: string, db: DbClient = prisma) {
    return db.appointment.findFirst({
      where: { patientId, ...overlapping(startsAt, endsAt, excludeId) },
      select: { id: true, startsAt: true, endsAt: true },
    });
  },

  create(data: Prisma.AppointmentUncheckedCreateInput, db: DbClient = prisma) {
    return db.appointment.create({ data, include: appointmentInclude });
  },

  update(id: string, data: Prisma.AppointmentUncheckedUpdateInput, db: DbClient = prisma) {
    return db.appointment.update({ where: { id }, data, include: appointmentInclude });
  },
};
