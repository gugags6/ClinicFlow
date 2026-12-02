-- Integrity rules for the waiting list and the notification queue that Prisma cannot express.

ALTER TABLE "WaitlistEntry"
  ADD CONSTRAINT "WaitlistEntry_priority_check" CHECK ("priority" BETWEEN 1 AND 3),
  ADD CONSTRAINT "WaitlistEntry_duration_check" CHECK ("durationMinutes" BETWEEN 5 AND 480),
  ADD CONSTRAINT "WaitlistEntry_dates_check" CHECK ("latestDate" >= "earliestDate"),
  ADD CONSTRAINT "WaitlistEntry_preferred_window_check" CHECK (
    ("preferredStartMinute" IS NULL AND "preferredEndMinute" IS NULL)
    OR ("preferredStartMinute" >= 0 AND "preferredEndMinute" <= 1440 AND "preferredEndMinute" > "preferredStartMinute")
  ),
  ADD CONSTRAINT "WaitlistEntry_scheduled_has_appointment_check" CHECK (
    ("status" = 'SCHEDULED') = ("appointmentId" IS NOT NULL)
  );

ALTER TABLE "Notification"
  ADD CONSTRAINT "Notification_attempts_check" CHECK ("attempts" >= 0 AND "maxAttempts" >= 1);

-- The worker's claim query scans due PENDING jobs and stale PROCESSING jobs; a partial index keeps
-- it fast as SENT rows accumulate.
CREATE INDEX "Notification_due_idx" ON "Notification" ("runAt") WHERE "status" IN ('PENDING', 'PROCESSING');
