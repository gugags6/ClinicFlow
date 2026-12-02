import type { Prisma } from "@prisma/client";
import { prisma, type DbClient } from "@/lib/db";
import { assertCan } from "@/lib/permissions";
import { activityRepository } from "@/repositories/activity.repository";
import type { Actor } from "@/types";

export interface ActivityEntry {
  action: string;
  entityType: "Patient" | "Professional" | "Appointment" | "Room" | "Specialty" | "User";
  entityId: string;
  summary: string;
  metadata?: Prisma.InputJsonValue;
}

/**
 * Records a business event in the audit trail. Call it inside the same transaction as the change it
 * describes so the log never diverges from the data. This is also the seam where future domain-event
 * publishing (notifications, reminders via Redis queues) can be attached.
 */
export function recordActivity(actor: Actor, entry: ActivityEntry, db: DbClient = prisma) {
  return activityRepository.create(
    {
      clinicId: actor.clinicId,
      actorId: actor.userId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      summary: entry.summary,
      metadata: entry.metadata,
    },
    db,
  );
}

export const activityService = {
  listRecent(actor: Actor, take = 10) {
    assertCan(actor, "activity:read");
    return activityRepository.listRecent(actor.clinicId, take);
  },

  listForEntity(actor: Actor, entityType: ActivityEntry["entityType"], entityId: string) {
    assertCan(actor, "activity:read");
    return activityRepository.listForEntity(entityType, entityId);
  },
};
