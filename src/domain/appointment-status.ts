import type { AppointmentStatus } from "@prisma/client";
import type { Permission } from "@/lib/permissions";

/**
 * Appointment lifecycle state machine.
 *
 *   SCHEDULED ──confirm──▶ CONFIRMED ──check-in──▶ CHECKED_IN ──start──▶ IN_PROGRESS ──complete──▶ COMPLETED
 *       │                     │                        │
 *       ├──check-in───────────┼────────────────────────┘ (walk-in without confirmation)
 *       ├──cancel / no-show───┴──▶ CANCELLED / NO_SHOW
 *
 * COMPLETED, CANCELLED and NO_SHOW are terminal.
 */
export const STATUS_TRANSITIONS: Record<AppointmentStatus, readonly AppointmentStatus[]> = {
  SCHEDULED: ["CONFIRMED", "CHECKED_IN", "CANCELLED", "NO_SHOW"],
  CONFIRMED: ["CHECKED_IN", "CANCELLED", "NO_SHOW"],
  CHECKED_IN: ["IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["COMPLETED"],
  COMPLETED: [],
  CANCELLED: [],
  NO_SHOW: [],
};

/** Statuses that no longer occupy the professional's or room's time. */
export const INACTIVE_STATUSES: readonly AppointmentStatus[] = ["CANCELLED", "NO_SHOW"];
export const TERMINAL_STATUSES: readonly AppointmentStatus[] = ["COMPLETED", "CANCELLED", "NO_SHOW"];
/** Only appointments that have not started yet may be moved to a different time. */
export const RESCHEDULABLE_STATUSES: readonly AppointmentStatus[] = ["SCHEDULED", "CONFIRMED"];

export type AppointmentAction = "confirm" | "check_in" | "start" | "complete" | "cancel" | "no_show";

export const ACTION_TARGET: Record<AppointmentAction, AppointmentStatus> = {
  confirm: "CONFIRMED",
  check_in: "CHECKED_IN",
  start: "IN_PROGRESS",
  complete: "COMPLETED",
  cancel: "CANCELLED",
  no_show: "NO_SHOW",
};

export const ACTION_PERMISSION: Record<AppointmentAction, Permission> = {
  confirm: "appointment:confirm",
  check_in: "appointment:check_in",
  start: "appointment:start",
  complete: "appointment:complete",
  cancel: "appointment:cancel",
  no_show: "appointment:no_show",
};

export const ACTION_LABEL: Record<AppointmentAction, string> = {
  confirm: "Confirm",
  check_in: "Check in",
  start: "Start",
  complete: "Complete",
  cancel: "Cancel",
  no_show: "Mark no-show",
};

export const STATUS_LABEL: Record<AppointmentStatus, string> = {
  SCHEDULED: "Scheduled",
  CONFIRMED: "Confirmed",
  CHECKED_IN: "Checked in",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  NO_SHOW: "No-show",
};

export function canTransition(from: AppointmentStatus, to: AppointmentStatus): boolean {
  return STATUS_TRANSITIONS[from].includes(to);
}

/** Actions that are valid from the given status (before role checks). */
export function availableActions(status: AppointmentStatus): AppointmentAction[] {
  return (Object.keys(ACTION_TARGET) as AppointmentAction[]).filter((a) =>
    canTransition(status, ACTION_TARGET[a]),
  );
}

export function isActiveStatus(status: AppointmentStatus): boolean {
  return !INACTIVE_STATUSES.includes(status);
}
