import type { Prisma } from "@prisma/client";
import { prisma, type DbClient } from "@/lib/db";

export const activityRepository = {
  create(data: Prisma.ActivityLogUncheckedCreateInput, db: DbClient = prisma) {
    return db.activityLog.create({ data });
  },

  listRecent(clinicId: string, take: number, db: DbClient = prisma) {
    return db.activityLog.findMany({
      where: { clinicId },
      orderBy: { createdAt: "desc" },
      take,
      include: { actor: { select: { name: true } } },
    });
  },

  listForEntity(entityType: string, entityId: string, db: DbClient = prisma) {
    return db.activityLog.findMany({
      where: { entityType, entityId },
      orderBy: { createdAt: "desc" },
      include: { actor: { select: { name: true } } },
    });
  },
};
