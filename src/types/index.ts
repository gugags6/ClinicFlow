import type { Role } from "@prisma/client";

/** The authenticated user on whose behalf a service call is executed. */
export interface Actor {
  userId: string;
  clinicId: string;
  role: Role;
  name: string;
  /** Set when the user is a healthcare professional. */
  professionalId: string | null;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

export interface ActionError {
  code: string;
  message: string;
  fieldErrors?: Record<string, string[]>;
}

/** Uniform return type of every server action. */
export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: ActionError };
