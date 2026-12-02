import type { Prisma } from "@prisma/client";
import { prisma, type DbClient } from "@/lib/db";

export const userRepository = {
  findByEmail(email: string, db: DbClient = prisma) {
    return db.user.findUnique({ where: { email }, include: { professional: { select: { id: true } } } });
  },

  findById(id: string, db: DbClient = prisma) {
    return db.user.findUnique({ where: { id }, include: { professional: { select: { id: true } } } });
  },

  list(clinicId: string, db: DbClient = prisma) {
    return db.user.findMany({
      where: { clinicId },
      orderBy: [{ role: "asc" }, { name: "asc" }],
      select: { id: true, name: true, email: true, role: true, isActive: true, lastLoginAt: true, createdAt: true },
    });
  },

  create(data: Prisma.UserUncheckedCreateInput, db: DbClient = prisma) {
    return db.user.create({ data });
  },

  update(id: string, data: Prisma.UserUncheckedUpdateInput, db: DbClient = prisma) {
    return db.user.update({ where: { id }, data });
  },

  countActiveAdmins(clinicId: string, db: DbClient = prisma) {
    return db.user.count({ where: { clinicId, role: "ADMIN", isActive: true } });
  },
};

export const clinicRepository = {
  findById(id: string, db: DbClient = prisma) {
    return db.clinic.findUnique({ where: { id } });
  },
};
