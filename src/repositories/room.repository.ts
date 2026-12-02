import type { Prisma } from "@prisma/client";
import { prisma, type DbClient } from "@/lib/db";

export const roomRepository = {
  async search(
    params: { clinicId: string; query?: string; activeOnly?: boolean; skip: number; take: number },
    db: DbClient = prisma,
  ) {
    const where: Prisma.RoomWhereInput = { clinicId: params.clinicId };
    if (params.query) {
      where.OR = [
        { name: { contains: params.query, mode: "insensitive" } },
        { floor: { contains: params.query, mode: "insensitive" } },
      ];
    }
    if (params.activeOnly) where.isActive = true;
    const [items, total] = await Promise.all([
      db.room.findMany({ where, orderBy: [{ name: "asc" }, { id: "asc" }], skip: params.skip, take: params.take }),
      db.room.count({ where }),
    ]);
    return { items, total };
  },

  listActive(clinicId: string, db: DbClient = prisma) {
    return db.room.findMany({ where: { clinicId, isActive: true }, orderBy: { name: "asc" } });
  },

  findById(clinicId: string, id: string, db: DbClient = prisma) {
    return db.room.findFirst({ where: { clinicId, id } });
  },

  create(data: Prisma.RoomUncheckedCreateInput, db: DbClient = prisma) {
    return db.room.create({ data });
  },

  update(id: string, data: Prisma.RoomUncheckedUpdateInput, db: DbClient = prisma) {
    return db.room.update({ where: { id }, data });
  },
};
