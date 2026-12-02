import { cache } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { can, type Permission } from "@/lib/permissions";
import { UnauthorizedError } from "@/lib/errors";
import { userService } from "@/services/user.service";
import type { Actor } from "@/types";

/**
 * Resolves the current actor from the session, re-validating against the database once per request
 * so that deactivated accounts and role changes take effect immediately (not only at token expiry).
 */
export const getActor = cache(async (): Promise<Actor | null> => {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return null;
  return userService.resolveActor(userId);
});

/** For pages and layouts: redirects to sign-in when there is no valid session. */
export async function requireActor(): Promise<Actor> {
  const actor = await getActor();
  if (!actor) redirect("/login");
  return actor;
}

/** For pages: redirects to the access-denied page when the role lacks the permission. */
export async function requirePermission(permission: Permission): Promise<Actor> {
  const actor = await requireActor();
  if (!can(actor.role, permission)) redirect("/forbidden");
  return actor;
}

/** For server actions: throws instead of redirecting so the action can return a typed error. */
export async function requireActionActor(): Promise<Actor> {
  const actor = await getActor();
  if (!actor) throw new UnauthorizedError("Your session has expired. Please sign in again.");
  return actor;
}
