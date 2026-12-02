import { describe, expect, it } from "vitest";
import { ForbiddenError } from "@/lib/errors";
import { PERMISSIONS, assertCan, can, isScopedToOwnSchedule } from "@/lib/permissions";
import { ACTION_PERMISSION, type AppointmentAction } from "@/domain/appointment-status";
import type { Actor } from "@/types";

const actor = (role: Actor["role"]): Actor => ({ userId: "u", clinicId: "c", role, name: "n", professionalId: null });

describe("role-based access control", () => {
  it("grants administrators every permission", () => {
    for (const permission of PERMISSIONS) expect(can("ADMIN", permission)).toBe(true);
  });

  it("lets receptionists manage patients and scheduling but not configuration", () => {
    expect(can("RECEPTIONIST", "patient:write")).toBe(true);
    expect(can("RECEPTIONIST", "appointment:write")).toBe(true);
    expect(can("RECEPTIONIST", "appointment:confirm")).toBe(true);
    expect(can("RECEPTIONIST", "appointment:check_in")).toBe(true);
    expect(can("RECEPTIONIST", "appointment:cancel")).toBe(true);
    expect(can("RECEPTIONIST", "user:manage")).toBe(false);
    expect(can("RECEPTIONIST", "professional:write")).toBe(false);
    expect(can("RECEPTIONIST", "room:write")).toBe(false);
    expect(can("RECEPTIONIST", "appointment:start")).toBe(false);
    expect(can("RECEPTIONIST", "appointment:complete")).toBe(false);
  });

  it("limits professionals to clinical progression of their own schedule", () => {
    expect(can("PROFESSIONAL", "appointment:read")).toBe(true);
    expect(can("PROFESSIONAL", "appointment:start")).toBe(true);
    expect(can("PROFESSIONAL", "appointment:complete")).toBe(true);
    expect(can("PROFESSIONAL", "appointment:write")).toBe(false);
    expect(can("PROFESSIONAL", "appointment:cancel")).toBe(false);
    expect(can("PROFESSIONAL", "patient:write")).toBe(false);
    expect(can("PROFESSIONAL", "activity:read")).toBe(false);
    expect(can("PROFESSIONAL", "user:manage")).toBe(false);
    expect(isScopedToOwnSchedule(actor("PROFESSIONAL"))).toBe(true);
    expect(isScopedToOwnSchedule(actor("RECEPTIONIST"))).toBe(false);
  });

  it("maps every appointment action to a permission", () => {
    const actions: AppointmentAction[] = ["confirm", "check_in", "start", "complete", "cancel", "no_show"];
    for (const action of actions) expect(PERMISSIONS).toContain(ACTION_PERMISSION[action]);
  });

  it("assertCan throws ForbiddenError when the role lacks the permission", () => {
    expect(() => assertCan(actor("PROFESSIONAL"), "user:manage")).toThrow(ForbiddenError);
    expect(() => assertCan(actor("ADMIN"), "user:manage")).not.toThrow();
  });
});
