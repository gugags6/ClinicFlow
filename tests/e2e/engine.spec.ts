import { expect, test } from "@playwright/test";
import { E2E, expectStatus, login } from "./fixtures";

test.describe.serial("scheduling engine", () => {
  test("slot suggestions fill the form and the booking queues patient notifications", async ({ page }) => {
    await login(page, E2E.reception);
    await page.goto("/appointments/new");
    await page.getByPlaceholder("Search patient by name, email or phone").fill("Quinn");
    await page.getByRole("button", { name: /Quinn Dummyson \(Demo\)/ }).click();
    await page.getByLabel("Professional").selectOption({ label: "Dr. Kai Novak (Demo)" });

    await page.getByRole("button", { name: "Suggest slots" }).click();
    const suggestions = page.getByTestId("slot-suggestions").getByRole("button", { name: /Dr\. Kai Novak/ });
    await expect(suggestions.first()).toBeVisible();
    await suggestions.first().click();

    await expect(page.getByLabel("Start time")).not.toHaveValue("");
    await page.getByLabel("Appointment type").selectOption({ label: "Follow-up" });
    await page.getByRole("button", { name: "Schedule appointment" }).click();
    await expectStatus(page, "Scheduled");

    const notifications = page.getByTestId("notifications");
    await expect(notifications.getByText("Booking confirmation · Email")).toBeVisible();
    await expect(notifications.getByText("Booking confirmation · SMS")).toBeVisible();
  });

  test("the waiting list is allocated by the solver and booked atomically", async ({ page }) => {
    await login(page, E2E.reception);
    await page.getByRole("link", { name: "Waiting list" }).click();
    await expect(page.getByRole("heading", { name: "Waiting (5)" })).toBeVisible();

    await page.getByRole("button", { name: "Plan allocation" }).click();
    await expect(page).toHaveURL(/\/waitlist\/plan\?from=/);
    await expect(page.getByTestId("plan-Solver")).toHaveText("Proven optimal");
    await expect(page.getByTestId("plan-Placed")).toHaveText("5 / 5");

    await page.getByRole("button", { name: "Book 5 appointment(s)" }).click();
    await expect(page).toHaveURL(/\/waitlist\?booked=5/);
    await expect(page.getByText("5 appointment(s) booked from the waiting list.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Waiting (0)" })).toBeVisible();
  });
});
