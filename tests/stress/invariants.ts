import type { PrismaClient } from "@prisma/client";

/**
 * Independent invariant check, written directly in SQL (not through the code under test): counts
 * pairs of active appointments that overlap on the same professional, room or patient.
 * A correct booking store always returns 0.
 */
export async function countOverlapViolations(prisma: PrismaClient): Promise<number> {
  const [row] = await prisma.$queryRaw<{ violations: bigint }[]>`
    SELECT count(*) AS violations
      FROM "Appointment" a
      JOIN "Appointment" b ON a."id" < b."id"
     WHERE a."status" NOT IN ('CANCELLED', 'NO_SHOW')
       AND b."status" NOT IN ('CANCELLED', 'NO_SHOW')
       AND a."startsAt" < b."endsAt" AND b."startsAt" < a."endsAt"
       AND (a."professionalId" = b."professionalId"
            OR a."patientId" = b."patientId"
            OR (a."roomId" IS NOT NULL AND a."roomId" = b."roomId"))`;
  return Number(row?.violations ?? 0);
}
