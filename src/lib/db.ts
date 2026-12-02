import { PrismaClient, type Prisma } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/** Shared Prisma client. Reused across hot reloads in development to avoid exhausting connections. */
export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    // Query errors surface as exceptions (and unexpected ones are logged by normalizeError), so the
    // engine's own error log would only duplicate expected constraint violations under contention.
    log: process.env.NODE_ENV === "development" ? ["warn"] : [],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

/** Either the root client or an interactive-transaction client; repositories accept both. */
export type DbClient = PrismaClient | Prisma.TransactionClient;
