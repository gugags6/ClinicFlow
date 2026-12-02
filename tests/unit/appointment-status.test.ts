import { describe, expect, it } from "vitest";
import type { AppointmentStatus } from "@prisma/client";
import {
  STATUS_TRANSITIONS,
  TERMINAL_STATUSES,
  availableActions,
  canTransition,
  isActiveStatus,
} from "@/domain/appointment-status";

describe("appointment status transitions", () => {
  it.each<[AppointmentStatus, AppointmentStatus]>([
    ["SCHEDULED", "CONFIRMED"],
    ["SCHEDULED", "CHECKED_IN"],
    ["SCHEDULED", "CANCELLED"],
    ["SCHEDULED", "NO_SHOW"],
    ["CONFIRMED", "CHECKED_IN"],
    ["CONFIRMED", "CANCELLED"],
    ["CHECKED_IN", "IN_PROGRESS"],
    ["CHECKED_IN", "CANCELLED"],
    ["IN_PROGRESS", "COMPLETED"],
  ])("allows %s → %s", (from, to) => {
    expect(canTransition(from, to)).toBe(true);
  });

  it.each<[AppointmentStatus, AppointmentStatus]>([
    ["SCHEDULED", "COMPLETED"],
    ["SCHEDULED", "IN_PROGRESS"],
    ["CONFIRMED", "SCHEDULED"],
    ["CONFIRMED", "COMPLETED"],
    ["CHECKED_IN", "CONFIRMED"],
    ["IN_PROGRESS", "CANCELLED"],
    ["IN_PROGRESS", "CHECKED_IN"],
    ["COMPLETED", "CANCELLED"],
    ["CANCELLED", "CONFIRMED"],
    ["CANCELLED", "SCHEDULED"],
    ["NO_SHOW", "CHECKED_IN"],
  ])("rejects %s → %s", (from, to) => {
    expect(canTransition(from, to)).toBe(false);
  });

  it("has no outgoing transitions from terminal statuses", () => {
    for (const status of TERMINAL_STATUSES) {
      expect(STATUS_TRANSITIONS[status]).toHaveLength(0);
      expect(availableActions(status)).toEqual([]);
    }
  });

  it("never allows a self-transition", () => {
    for (const status of Object.keys(STATUS_TRANSITIONS) as AppointmentStatus[]) {
      expect(canTransition(status, status)).toBe(false);
    }
  });

  it("lists the actions available for each status", () => {
    expect(availableActions("SCHEDULED")).toEqual(["confirm", "check_in", "cancel", "no_show"]);
    expect(availableActions("CHECKED_IN")).toEqual(["start", "cancel"]);
    expect(availableActions("IN_PROGRESS")).toEqual(["complete"]);
  });

  it("treats cancelled and no-show appointments as not occupying time", () => {
    expect(isActiveStatus("CANCELLED")).toBe(false);
    expect(isActiveStatus("NO_SHOW")).toBe(false);
    expect(isActiveStatus("COMPLETED")).toBe(true);
    expect(isActiveStatus("SCHEDULED")).toBe(true);
  });
});
