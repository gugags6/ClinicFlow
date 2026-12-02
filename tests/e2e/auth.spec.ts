import { expect, test } from "@playwright/test";
import { E2E, login } from "./fixtures";

test.describe("authentication and authorization", () => {
  test("redirects anonymous visitors to the sign-in page", async ({ page }) => {
    await page.goto("/patients");
    await expect(page).toHaveURL(/\/login\?callbackUrl=/);
    await expect(page.getByRole("heading", { name: "Sign in to ClinicFlow" })).toBeVisible();
  });

  test("rejects invalid credentials", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(E2E.reception);
    await page.getByLabel("Password").fill(`${E2E.password}-wrong`);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Invalid email or password" })).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });

  test("returns to the originally requested page after signing in", async ({ page }) => {
    await page.goto("/rooms");
    await expect(page).toHaveURL(/\/login/);
    await page.getByLabel("Email").fill(E2E.reception);
    await page.getByLabel("Password").fill(E2E.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/rooms$/);
  });

  test("dashboard shows live metrics", async ({ page }) => {
    await login(page, E2E.admin);
    await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
    // 24 seeded demo patients + 1 e2e patient.
    await expect(page.getByTestId("metric-Patients")).toHaveText("25");
    await expect(page.getByTestId("metric-Professionals")).toHaveText("4");
    await expect(page.getByRole("heading", { name: "Recent activity" })).toBeVisible();
  });

  test("receptionists cannot access administration", async ({ page }) => {
    await login(page, E2E.reception);
    const nav = page.getByRole("navigation", { name: "Main navigation" });
    await expect(nav.getByRole("link", { name: "Patients" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Users" })).toHaveCount(0);

    await page.goto("/users");
    await expect(page.getByRole("heading", { name: "Access denied" })).toBeVisible();
    await page.goto("/professionals/new");
    await expect(page.getByRole("heading", { name: "Access denied" })).toBeVisible();
  });

  test("professionals only see their own schedule and cannot book", async ({ page }) => {
    await login(page, E2E.professionalEmail);
    await expect(page.getByTestId("current-user")).toHaveText(E2E.professionalName);
    await page.goto("/appointments");
    await expect(page.getByRole("link", { name: "New appointment" })).toHaveCount(0);
    // Only the e2e professional's single appointment is listed.
    await expect(page.getByRole("cell", { name: E2E.todayPatientName })).toBeVisible();
    await expect(page.getByText("1 result · page 1 of 1")).toBeVisible();

    await page.goto("/appointments/new");
    await expect(page.getByRole("heading", { name: "Access denied" })).toBeVisible();
  });

  test("signing out ends the session", async ({ page }) => {
    await login(page, E2E.reception);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });
});
