import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { BusinessRuleError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { clock } from "@/lib/transaction";
import { appointmentService } from "@/services/appointment.service";
import { dashboardService } from "@/services/dashboard.service";
import { roomService } from "@/services/room.service";
import { userService } from "@/services/user.service";
import { appointmentInput, createFixture, resetDatabase, type Fixture } from "./helpers";
import { TEST_PASSWORD, generateTestPassword } from "../test-credentials";

let f: Fixture;

beforeEach(async () => {
  await resetDatabase();
  f = await createFixture();
});

afterEach(() => vi.restoreAllMocks());

afterAll(() => prisma.$disconnect());

describe("authentication", () => {
  it("authenticates valid credentials and rejects invalid ones", async () => {
    expect(await userService.authenticate("ADMIN@test.local", TEST_PASSWORD)).toMatchObject({ role: "ADMIN" });
    expect(await userService.authenticate("admin@test.local", generateTestPassword())).toBeNull();
    expect(await userService.authenticate("nobody@test.local", TEST_PASSWORD)).toBeNull();
    expect(await userService.authenticate("not-an-email", "x")).toBeNull();
  });

  it("refuses deactivated accounts, both at sign-in and for existing sessions", async () => {
    await userService.setActive(f.admin, f.reception.userId, false);
    expect(await userService.authenticate("reception@test.local", TEST_PASSWORD)).toBeNull();
    expect(await userService.resolveActor(f.reception.userId)).toBeNull();
  });

  it("protects administrators from locking themselves out", async () => {
    await expect(userService.setActive(f.admin, f.admin.userId, false)).rejects.toBeInstanceOf(BusinessRuleError);
  });
});

describe("role-based authorization in services", () => {
  it("lets only administrators manage users and rooms", async () => {
    const input = { name: "New Staff", email: "staff@test.local", role: "RECEPTIONIST", password: generateTestPassword() };
    await expect(userService.create(f.reception, input)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(userService.create(f.proA.actor, input)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(userService.create(f.admin, input)).resolves.toMatchObject({ role: "RECEPTIONIST" });

    await expect(roomService.create(f.reception, { name: "Room X", isActive: true })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(roomService.create(f.admin, { name: "Room X", isActive: true })).resolves.toMatchObject({ name: "Room X" });
  });

  it("does not let receptionists start or complete appointments", async () => {
    const appointment = await appointmentService.create(f.reception, appointmentInput(f));
    vi.spyOn(clock, "now").mockReturnValue(new Date(appointment.startsAt.getTime() - 5 * 60_000));
    await appointmentService.transition(f.reception, appointment.id, "check_in");
    await expect(appointmentService.transition(f.reception, appointment.id, "start")).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("does not let professionals schedule, confirm or cancel", async () => {
    const appointment = await appointmentService.create(f.reception, appointmentInput(f));
    await expect(appointmentService.transition(f.proA.actor, appointment.id, "confirm")).rejects.toBeInstanceOf(ForbiddenError);
    await expect(appointmentService.cancel(f.proA.actor, appointment.id, { reason: "Not allowed" })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it("keeps professionals inside their own schedule", async () => {
    const appointment = await appointmentService.create(f.reception, appointmentInput(f));
    vi.spyOn(clock, "now").mockReturnValue(new Date(appointment.startsAt.getTime() - 5 * 60_000));
    await appointmentService.transition(f.reception, appointment.id, "check_in");

    // Another professional can neither see nor act on it.
    await expect(appointmentService.get(f.proB.actor, appointment.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(appointmentService.transition(f.proB.actor, appointment.id, "start")).rejects.toBeInstanceOf(ForbiddenError);
    expect((await appointmentService.list(f.proB.actor, {})).total).toBe(0);

    // The assigned professional can.
    expect((await appointmentService.list(f.proA.actor, {})).total).toBe(1);
    await expect(appointmentService.transition(f.proA.actor, appointment.id, "start")).resolves.toMatchObject({ status: "IN_PROGRESS" });
  });

  it("hides clinic-wide activity from professionals on the dashboard", async () => {
    await appointmentService.create(f.reception, appointmentInput(f));
    const staffView = await dashboardService.getOverview(f.reception);
    const proView = await dashboardService.getOverview(f.proB.actor);
    expect(staffView.recentActivity).not.toBeNull();
    expect(proView.recentActivity).toBeNull();
    expect(proView.totalPatients).toBe(0);
    expect(staffView.totalPatients).toBe(2);
  });
});

describe("dashboard metrics", () => {
  it("computes metrics from database records", async () => {
    const a = await appointmentService.create(f.reception, appointmentInput(f));
    await appointmentService.create(f.reception, appointmentInput(f, { patientId: f.patient2.id, startTime: "14:00", endTime: "14:30" }));
    await appointmentService.cancel(f.reception, a.id, { reason: "Changed plans" });

    const overview = await dashboardService.getOverview(f.admin);
    expect(overview.totalPatients).toBe(2);
    expect(overview.totalProfessionals).toBe(2);
    expect(overview.upcoming).toHaveLength(1);
    expect(overview.recentActivity?.[0]?.action).toBe("appointment.cancel");
  });
});
