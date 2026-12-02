import { expect, test, type Page } from "@playwright/test";
import { E2E, expectStatus, freeMonday, login, logout } from "./fixtures";

const PATIENT = "Walkthrough Patient (Demo)";

async function fillSlot(page: Page, opts: { professional: string; date: string; start: string; end: string; room?: string }) {
  await page.getByLabel("Professional").selectOption({ label: opts.professional });
  await page.getByLabel("Date").fill(opts.date);
  await page.getByLabel("Start time").fill(opts.start);
  await page.getByLabel("End time").fill(opts.end);
  if (opts.room) await page.getByLabel("Room", { exact: true }).selectOption({ label: opts.room });
}

async function pickPatient(page: Page, name: string) {
  await page.getByPlaceholder("Search patient by name, email or phone").fill(name.split(" ")[0]!);
  await page.getByRole("button", { name: new RegExp(name.replace(/[()]/g, "\\$&")) }).click();
  await expect(page.getByTestId("selected-patient")).toContainText(name);
}

test.describe.serial("appointment scheduling workflow", () => {
  let appointmentUrl = "";
  const date = freeMonday();

  test("receptionist registers a patient and schedules an appointment", async ({ page }) => {
    await login(page, E2E.reception);

    // Register the patient.
    await page.getByRole("link", { name: "Patients" }).click();
    await page.getByRole("link", { name: "New patient" }).click();
    await page.getByRole("button", { name: "Register patient" }).click();
    await expect(page.getByText("Name must be at least 2 characters.")).toBeVisible(); // client-side validation

    await page.getByLabel("Full name").fill(PATIENT);
    await page.getByLabel("Email").fill("walkthrough.patient@example.com");
    await page.getByLabel("Phone").fill("555-0177");
    await page.getByLabel("Date of birth").fill("1991-05-20");
    await page.getByRole("button", { name: "Register patient" }).click();
    await expect(page.getByRole("heading", { name: PATIENT })).toBeVisible();

    // Schedule from the patient's profile (patient is pre-selected).
    await page.getByRole("link", { name: "Schedule appointment" }).click();
    await expect(page.getByTestId("selected-patient")).toContainText(PATIENT);
    await fillSlot(page, { professional: "Dr. Morgan Lee (Demo)", date, start: "10:00", end: "10:30", room: "Consultation Room 1" });
    await expect(page.getByTestId("availability-hint")).toContainText("08:00–12:00, 13:00–17:00");
    await page.getByLabel("Appointment type").selectOption({ label: "Consultation" });
    await page.getByRole("button", { name: "Schedule appointment" }).click();

    await expect(page).toHaveURL(/\/appointments\/[a-z0-9]+$/);
    await expectStatus(page, "Scheduled");
    await expect(page.getByText("Consultation Room 1")).toBeVisible();
    appointmentUrl = page.url();
  });

  test("receptionist confirms the appointment", async ({ page }) => {
    await login(page, E2E.reception);
    await page.goto(appointmentUrl);
    await page.getByRole("button", { name: "Confirm" }).click();
    await expectStatus(page, "Confirmed");
    // Lifecycle buttons only offer valid next steps.
    await expect(page.getByRole("button", { name: "Confirm" })).toHaveCount(0);
  });

  test("the server rejects conflicting or invalid bookings", async ({ page }) => {
    await login(page, E2E.reception);

    // Same professional, overlapping time.
    await page.goto("/appointments/new");
    await pickPatient(page, "Avery Sample (Demo)");
    await fillSlot(page, { professional: "Dr. Morgan Lee (Demo)", date, start: "10:15", end: "10:45" });
    await page.getByLabel("Appointment type").selectOption({ label: "Follow-up" });
    await page.getByRole("button", { name: "Schedule appointment" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "already has an appointment" }).first()).toBeVisible();

    // Different professional, but the same room at the same time.
    await fillSlot(page, { professional: "Dr. Sam Rivera (Demo)", date, start: "10:00", end: "10:45", room: "Consultation Room 1" });
    await page.getByRole("button", { name: "Schedule appointment" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "room is already reserved" }).first()).toBeVisible();

    // Outside working hours (lunch break).
    await fillSlot(page, { professional: "Dr. Sam Rivera (Demo)", date, start: "12:15", end: "12:45", room: "Consultation Room 2" });
    await page.getByRole("button", { name: "Schedule appointment" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "not available at this time" }).first()).toBeVisible();

    // A valid slot succeeds.
    await fillSlot(page, { professional: "Dr. Sam Rivera (Demo)", date, start: "10:00", end: "10:45", room: "Consultation Room 2" });
    await page.getByRole("button", { name: "Schedule appointment" }).click();
    await expectStatus(page, "Scheduled");
  });

  test("receptionist reschedules and then cancels the appointment", async ({ page }) => {
    await login(page, E2E.reception);
    await page.goto(appointmentUrl);
    await page.getByRole("link", { name: "Reschedule" }).click();
    await page.getByLabel("Start time").fill("11:00");
    await page.getByLabel("End time").fill("11:30");
    await page.getByRole("button", { name: "Reschedule" }).click();

    await expect(page).toHaveURL(appointmentUrl);
    await expectStatus(page, "Scheduled"); // confirmation reset by rescheduling
    await expect(page.getByText("11:00–11:30 (America/New_York)")).toBeVisible();

    await page.getByRole("button", { name: "Cancel appointment" }).click();
    await page.getByRole("button", { name: "Confirm cancellation" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Please provide a short reason." }).first()).toBeVisible();
    await page.getByLabel("Cancellation reason").fill("Patient asked to cancel (e2e)");
    await page.getByRole("button", { name: "Confirm cancellation" }).click();
    await expectStatus(page, "Cancelled");
    await expect(page.getByText("Patient asked to cancel (e2e)").first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Reschedule" })).toHaveCount(0);
  });

  test("check-in by reception, then the professional starts and completes the visit", async ({ page }) => {
    await login(page, E2E.reception);
    await page.goto("/appointments?status=CONFIRMED");
    await page.getByRole("row", { name: new RegExp(E2E.todayPatientName.replace(/[()]/g, "\\$&")) }).getByRole("link").click();
    await expectStatus(page, "Confirmed");
    await expect(page.getByRole("button", { name: "Start" })).toHaveCount(0); // receptionists cannot start visits
    await page.getByRole("button", { name: "Check in" }).click();
    await expectStatus(page, "Checked in");
    const url = page.url();
    await logout(page);

    await login(page, E2E.professionalEmail);
    await page.goto(url);
    await page.getByRole("button", { name: "Start" }).click();
    await expectStatus(page, "In progress");
    await page.getByRole("button", { name: "Complete" }).click();
    await expectStatus(page, "Completed");
    await expect(page.getByRole("heading", { name: "Workflow" })).toHaveCount(0); // terminal state
  });

  test("the calendar shows the booked appointment", async ({ page }) => {
    await login(page, E2E.reception);
    await page.goto(`/appointments/calendar?week=${date}`);
    const day = page.getByTestId(`calendar-day-${date}`);
    // The valid booking made in the conflict scenario (Dr. Sam Rivera, 10:00) is shown…
    await expect(day.getByRole("link", { name: /10:00 Avery Sample/ })).toBeVisible();
    // …while the cancelled walkthrough appointment is hidden.
    await expect(day.getByText(PATIENT)).toHaveCount(0);
  });
});
