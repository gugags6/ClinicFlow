-- Database-level guarantees that complement the service-layer scheduling validation.
-- They close the race window between "check for conflicts" and "insert" when two requests try to
-- book the same professional or room concurrently.

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- A time range must be well-formed.
ALTER TABLE "Appointment"
  ADD CONSTRAINT "Appointment_time_range_check" CHECK ("endsAt" > "startsAt");

-- Availability windows must be valid minutes-of-day on a valid weekday.
ALTER TABLE "ProfessionalAvailability"
  ADD CONSTRAINT "ProfessionalAvailability_weekday_check" CHECK ("weekday" BETWEEN 0 AND 6),
  ADD CONSTRAINT "ProfessionalAvailability_minutes_check"
    CHECK ("startMinute" >= 0 AND "endMinute" <= 1440 AND "endMinute" > "startMinute");

-- No two active appointments of the same professional may overlap.
-- Ranges are half-open [start, end) so back-to-back appointments are allowed.
ALTER TABLE "Appointment"
  ADD CONSTRAINT "Appointment_professional_no_overlap"
  EXCLUDE USING gist (
    "professionalId" WITH =,
    tstzrange("startsAt", "endsAt", '[)') WITH &&
  ) WHERE ("status" NOT IN ('CANCELLED', 'NO_SHOW'));

-- No two active appointments may reserve the same room at overlapping times.
ALTER TABLE "Appointment"
  ADD CONSTRAINT "Appointment_room_no_overlap"
  EXCLUDE USING gist (
    "roomId" WITH =,
    tstzrange("startsAt", "endsAt", '[)') WITH &&
  ) WHERE ("roomId" IS NOT NULL AND "status" NOT IN ('CANCELLED', 'NO_SHOW'));
