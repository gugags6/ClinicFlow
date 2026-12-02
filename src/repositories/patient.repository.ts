import type { Prisma } from "@prisma/client";
import { prisma, type DbClient } from "@/lib/db";

export interface PatientSearch {
  clinicId: string;
  query?: string;
  /** Restrict to patients that have at least one appointment with this professional. */
  professionalId?: string;
  skip: number;
  take: number;
}

function buildWhere({ clinicId, query, professionalId }: Omit<PatientSearch, "skip" | "take">) {
  const where: Prisma.PatientWhereInput = { clinicId };
  if (query) {
    where.OR = [
      { fullName: { contains: query, mode: "insensitive" } },
      { email: { contains: query, mode: "insensitive" } },
      { phone: { contains: query } },
    ];
  }
  if (professionalId) where.appointments = { some: { professionalId } };
  return where;
}

export const patientRepository = {
  async search(params: PatientSearch, db: DbClient = prisma) {
    const where = buildWhere(params);
    const [items, total] = await Promise.all([
      db.patient.findMany({
        where,
        orderBy: [{ fullName: "asc" }, { id: "asc" }],
        skip: params.skip,
        take: params.take,
        include: { _count: { select: { appointments: true } } },
      }),
      db.patient.count({ where }),
    ]);
    return { items, total };
  },

  findById(clinicId: string, id: string, db: DbClient = prisma) {
    return db.patient.findFirst({ where: { id, clinicId } });
  },

  hasAppointmentWithProfessional(patientId: string, professionalId: string, db: DbClient = prisma) {
    return db.appointment
      .count({ where: { patientId, professionalId } })
      .then((count) => count > 0);
  },

  create(data: Prisma.PatientUncheckedCreateInput, db: DbClient = prisma) {
    return db.patient.create({ data });
  },

  update(id: string, data: Prisma.PatientUncheckedUpdateInput, db: DbClient = prisma) {
    return db.patient.update({ where: { id }, data });
  },

  count(clinicId: string, db: DbClient = prisma) {
    return db.patient.count({ where: { clinicId } });
  },
};
