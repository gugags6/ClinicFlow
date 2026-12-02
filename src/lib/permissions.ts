import type { Role } from "@prisma/client";
import { ForbiddenError } from "./errors";
import type { Actor } from "@/types";

/**
 * Central role-based access control matrix. Every service method checks one of these permissions,
 * and the UI uses the same matrix to decide which navigation entries and actions to render.
 */
export const PERMISSIONS = [
  "dashboard:view",
  "activity:read",
  "patient:read",
  "patient:write",
  "professional:read",
  "professional:write",
  "availability:write",
  "specialty:write",
  "room:read",
  "room:write",
  "appointment:read",
  "appointment:write",
  "appointment:confirm",
  "appointment:check_in",
  "appointment:start",
  "appointment:complete",
  "appointment:cancel",
  "appointment:no_show",
  "waitlist:manage",
  "user:manage",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  ADMIN: PERMISSIONS,
  RECEPTIONIST: [
    "dashboard:view",
    "activity:read",
    "patient:read",
    "patient:write",
    "professional:read",
    "room:read",
    "appointment:read",
    "appointment:write",
    "appointment:confirm",
    "appointment:check_in",
    "appointment:cancel",
    "appointment:no_show",
    "waitlist:manage",
  ],
  // Professionals work with their own schedule: their data access is further scoped to their own
  // appointments (and those appointments' patients) inside the services.
  PROFESSIONAL: [
    "dashboard:view",
    "patient:read",
    "professional:read",
    "room:read",
    "appointment:read",
    "appointment:start",
    "appointment:complete",
  ],
};

export function can(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function assertCan(actor: Actor, permission: Permission): void {
  if (!can(actor.role, permission)) throw new ForbiddenError();
}

/** True when the actor's data access must be restricted to their own professional record. */
export function isScopedToOwnSchedule(actor: Actor): boolean {
  return actor.role === "PROFESSIONAL";
}
