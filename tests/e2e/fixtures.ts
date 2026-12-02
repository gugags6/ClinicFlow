import { expect, type Page } from "@playwright/test";
import { addDays, startOfWeek, todayDateString } from "../../src/lib/time";

export const E2E = {
  timeZone: "America/New_York",
  password: "E2E-Demo-Password-1",
  admin: "admin@clinicflow.test",
  reception: "reception@clinicflow.test",
  professionalEmail: "e2e.pro@clinicflow.test",
  professionalName: "Dr. E2E Tester (Demo)",
  todayPatientName: "E2E Today Patient (Demo)",
} as const;

/** Monday three weeks from now — beyond the seeded schedule and the waiting-list range, so the slots are free. */
export function freeMonday(): string {
  return startOfWeek(addDays(todayDateString(E2E.timeZone), 21));
}

export async function login(page: Page, email: string, password: string = E2E.password) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

export async function logout(page: Page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
}

export async function expectStatus(page: Page, status: string) {
  await expect(page.getByTestId("appointment-status")).toHaveText(status);
}
