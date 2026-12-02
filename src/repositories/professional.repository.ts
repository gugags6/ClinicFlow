import type { Prisma } from "@prisma/client";
import { prisma, type DbClient } from "@/lib/db";

export const professionalListInclude = {
  user: { select: { id: true, name: true, email: true, isActive: true } },
  specialties: { select: { id: true, name: true }, orderBy: { name: "asc" } },
  availability: { orderBy: [{ weekday: "asc" }, { startMinute: "asc" }] },
} satisfies Prisma.ProfessionalInclude;

export type ProfessionalWithRelations = Prisma.ProfessionalGetPayload<{ include: typeof professionalListInclude }>;

export interface ProfessionalSearch {
  clinicId: string;
  query?: string;
  specialtyId?: string;
  activeOnly?: boolean;
  skip: number;
  take: number;
}

export const professionalRepository = {
  async search(params: ProfessionalSearch, db: DbClient = prisma) {
    const where: Prisma.ProfessionalWhereInput = { clinicId: params.clinicId };
    if (params.query) {
      where.OR = [
        { user: { name: { contains: params.query, mode: "insensitive" } } },
        { user: { email: { contains: params.query, mode: "insensitive" } } },
        { licenseNumber: { contains: params.query, mode: "insensitive" } },
        { specialties: { some: { name: { contains: params.query, mode: "insensitive" } } } },
      ];
    }
    if (params.specialtyId) where.specialties = { some: { id: params.specialtyId } };
    if (params.activeOnly) where.user = { isActive: true };

    const [items, total] = await Promise.all([
      db.professional.findMany({
        where,
        include: professionalListInclude,
        orderBy: [{ user: { name: "asc" } }, { id: "asc" }],
        skip: params.skip,
        take: params.take,
      }),
      db.professional.count({ where }),
    ]);
    return { items, total };
  },

  findById(clinicId: string, id: string, db: DbClient = prisma) {
    return db.professional.findFirst({ where: { id, clinicId }, include: professionalListInclude });
  },

  listActive(clinicId: string, db: DbClient = prisma) {
    return db.professional.findMany({
      where: { clinicId, user: { isActive: true } },
      include: professionalListInclude,
      orderBy: { user: { name: "asc" } },
    });
  },

  findAvailability(professionalId: string, db: DbClient = prisma) {
    return db.professionalAvailability.findMany({
      where: { professionalId },
      orderBy: [{ weekday: "asc" }, { startMinute: "asc" }],
    });
  },

  async replaceAvailability(
    professionalId: string,
    windows: { weekday: number; startMinute: number; endMinute: number }[],
    db: DbClient,
  ) {
    await db.professionalAvailability.deleteMany({ where: { professionalId } });
    if (windows.length > 0) {
      await db.professionalAvailability.createMany({
        data: windows.map((w) => ({ professionalId, ...w })),
      });
    }
  },

  countActive(clinicId: string, db: DbClient = prisma) {
    return db.professional.count({ where: { clinicId, user: { isActive: true } } });
  },
};

export const specialtyRepository = {
  list(clinicId: string, db: DbClient = prisma) {
    return db.specialty.findMany({
      where: { clinicId },
      orderBy: { name: "asc" },
      include: { _count: { select: { professionals: true } } },
    });
  },

  countInClinic(clinicId: string, ids: string[], db: DbClient = prisma) {
    return db.specialty.count({ where: { clinicId, id: { in: ids } } });
  },

  findById(clinicId: string, id: string, db: DbClient = prisma) {
    return db.specialty.findFirst({ where: { clinicId, id } });
  },
};
