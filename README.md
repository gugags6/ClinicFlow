# ClinicFlow

ClinicFlow is a clinic-management platform covering patients, professionals, rooms and appointments. At its core are two systems that must stay correct under load:

1. **A scheduling and resource-allocation engine.** It finds feasible slots across professionals, rooms and the patient's own calendar. It also places a waiting list into free time with a **branch-and-bound constraint solver** that maximises total priority.
2. **A concurrency-safe booking store.** It guarantees **no double-booking** of a professional, a room or a patient under heavy simultaneous load, and every request ends in either a booking or a typed error.

Both are verified by automated checks: reference outputs, an exhaustive brute-force oracle and a stress test with a stated load (see [Guarantees and how they are verified](#guarantees-and-how-they-are-verified)).

Everything runs **directly on a desktop with Node.js and a native PostgreSQL**: the web app, the background worker, the tests and the stress test. Docker is optional. There is no message broker, because the job queue lives in PostgreSQL. Email and SMS go through **mocked adapters** that write to local files, so no internet access or provider account is needed.

Licensed under the [MIT License](LICENSE).

- [Guarantees and how they are verified](#guarantees-and-how-they-are-verified)
- [Getting started (native, no Docker)](#getting-started-native-no-docker)
- [Scheduling engine](#scheduling-engine)
- [Concurrency-safe booking store](#concurrency-safe-booking-store)
- [Background worker and notifications](#background-worker-and-notifications)
- [Testing](#testing)
- [Optional: Docker](#optional-docker)
- [Architecture](#architecture)
- [Business rules](#business-rules)
- [Access control](#access-control)
- [Database design](#database-design)
- [Features](#features)
- [Known limitations](#known-limitations)
- [Next steps](#next-steps)

---

## Guarantees and how they are verified

| # | What must hold | Verified by |
|---|---|---|
| G1 | **N simultaneous requests for the same slot produce exactly one booking**; the others get a typed `CONFLICT` | `npm run stress` (N = 200), `tests/integration/concurrency.test.ts` (N = 50) |
| G2 | **Random simultaneous requests never create an overlap**: 0 overlapping active appointments per professional, room or patient. Every request ends as booked, `CONFLICT` or `BUSINESS_RULE`, never an unexpected error | `npm run stress` (N = 200 over 4 professionals × 3 rooms), integration test (N = 120). The invariant is checked by an independent SQL query, not the code under test |
| G3 | **N simultaneous "book first available" requests for a day with capacity C give exactly min(N, C) bookings**, packed without gaps | `npm run stress` (N = 200, C = 14), integration test (N = 40) |
| G4 | **The allocation solver is exact.** It returns only feasible plans (no professional, room or patient overlap; inside working hours and the request window) and its objective equals the true optimum | `tests/unit/engine-solver.test.ts`: hand-built reference instances with known optima, including a case greedy allocation gets wrong, plus 300 random instances compared with an exhaustive brute-force search |
| G5 | **Interval arithmetic is exact** | Compared with a minute-by-minute set model on 200 random cases |
| G6 | **Notifications are queued if and only if the booking commits, and each due message is delivered by exactly one worker** | Integration tests: rejected bookings queue nothing; 4 concurrent workers drain 120 jobs → 120 deliveries, 120 unique |

### Stated load and measured results

Run `npm run stress` to reproduce. These numbers are from a 12-core developer laptop with local PostgreSQL 17 and a Prisma pool of 20 connections. Each scenario fires all 200 requests at the same instant through the real service layer.

| Scenario | Requests | Outcome | Overlaps | Wall time | p95 latency |
|---|---|---|---|---|---|
| same-slot | 200 | 1 booked, 199 `CONFLICT` | 0 | ≈ 1.5 s | ≈ 1.5 s |
| random | 200 | 41 booked, 140 `CONFLICT`, 19 outside working hours | 0 | ≈ 1.4–1.9 s | ≈ 1.3–1.8 s |
| first-available | 200 | 14 booked (= capacity), 186 "no availability" | 0 | ≈ 4.5 s | ≈ 4.3 s |

The script exits with code 1 if any guarantee is violated. Options: `npm run stress -- --requests 500 --pool 30 --scenario random`.

## Getting started (native, no Docker)

### Prerequisites

- **Node.js ≥ 20.19** (developed on Node 24).
- **PostgreSQL ≥ 14**, installed natively. The standard installers include the `btree_gist` extension.
  - Windows: the EnterpriseDB installer from postgresql.org
  - macOS: Postgres.app or `brew install postgresql@17`
  - Linux: your distribution's `postgresql` package (plus `postgresql-contrib` on older Debian/Ubuntu)

The first `npm install` needs the npm registry, and `npx playwright install chromium` downloads a browser for the end-to-end tests. Nothing else needs internet access at run time.

### Setup

```bash
npm install
cp .env.example .env
```

Edit `.env`:
- Set `PG_ADMIN_URL` to your PostgreSQL administrator account, e.g. `postgresql://postgres:<password>@localhost:5432/postgres`.
- Choose a password for the app role and insert it after `clinicflow:` in both `DATABASE_URL` and `TEST_DATABASE_URL` (`db:setup` creates the role with it). The template ships without any password on purpose.
- Set `AUTH_SECRET` (`npx auth secret`, or any long random string).
- If your PostgreSQL runs on another port, adjust the port in `DATABASE_URL` and `TEST_DATABASE_URL`.

Then create the databases and start everything:

```bash
npm run db:setup     # creates the app role, the dev and test databases, enables btree_gist (idempotent)
npm run db:deploy    # applies the migrations
npm run db:seed      # loads fictional demo data

npm run dev          # terminal 1 — web app on http://localhost:3000
npm run worker       # terminal 2 — background worker (delivers queued notifications)
```

`db:setup` uses the administrator account only once. The application connects with the role from `DATABASE_URL`, which needs no superuser rights.

### Demo accounts

The seed creates **fictional** records only:
- names carry a "(Demo)" tag
- emails use the reserved `example.com` / `clinicflow.test` domains
- phone numbers are in the fictional 555-01xx range
- notes state that each record is fictional

Password for every account: the value of `SEED_DEMO_PASSWORD` in `.env`. If it is empty, the seed generates a random password and prints it once in the terminal (no password is stored in the repository).

> Never commit or upload `.env`: it holds your local secrets (it is git-ignored). Share the code from the Git repository, not the working folder.

| Role | Email |
|---|---|
| Administrator | `admin@clinicflow.test` |
| Receptionist | `reception@clinicflow.test` |
| Professional | `dr.lee@clinicflow.test` (also `dr.rivera@…`, `dr.novak@…`) |

### Scripts

| Script | Purpose |
|---|---|
| `npm run dev` / `build` / `start` | Web app (development / production build / production server) |
| `npm run worker` | Background worker for the notification queue |
| `npm run db:setup` | Create the role, databases and extension on a native PostgreSQL |
| `npm run db:deploy` / `db:migrate` / `db:seed` | Apply migrations / create migrations in development / load demo data |
| `npm run db:reset` | Drop and recreate the **development** database (destroys its data) |
| `npm run lint` / `typecheck` | ESLint / `tsc --noEmit` |
| `npm test` | Unit tests |
| `npm run test:integration` | Integration tests against `TEST_DATABASE_URL` |
| `npm run stress` | Concurrency stress test (G1–G3) against `TEST_DATABASE_URL` |
| `npm run test:e2e` | Playwright end-to-end tests (production build on port 3100) |
| `npm run test:all` | All of the above |

## Scheduling engine

`src/domain/engine/` is pure TypeScript with no I/O. The services load data from PostgreSQL and turn it into absolute-minute calendars, converting working hours from the clinic timezone with daylight-saving time handled.

**Interval algebra** (`intervals.ts`): half-open `[start, end)` intervals with `normalize`, `subtract`, `intersect`, binary-search `covers` and grid enumeration. A professional's free time is `working − own bookings − patient bookings`, intersected with the request window.

**Slot finder** (`slot-finder.ts`): enumerates every feasible (professional, room, start) on a 15-minute grid. A slot is feasible when, for its whole duration:
- the professional is working and free,
- the patient is free,
- a room is free (when one is required),
- it is not in the past.

Ranking is earliest first, with a penalty outside the patient's preferred time of day and a load-balancing tie-breaker between professionals. It powers **Suggest slots** in the appointment form and **book first available**.

**Allocation solver** (`solver.ts`): places a whole waiting list at once.
- Variables: waiting-list entries. Domain: (professional, room, start) candidates.
- Hard constraints:
  - C1: no professional overlap
  - C2: no room overlap
  - C3: no patient overlap (including the patient's existing appointments)
  - C4: inside working hours, the date window and the optional preferred daily window
- Objective: maximise total priority (urgent = 3, soon = 2, routine = 1).
- Search: depth-first branch and bound with:
  - dynamic minimum-remaining-values variable ordering
  - forward checking
  - an admissible bound (current value + priorities of entries that can still be placed)
  - an explicit "leave on the waiting list" branch
- Within its node budget the result is **provably optimal** over the candidate domains. Beyond the budget it returns the best plan found and says so.
- Unlike greedy earliest-first allocation, it will move a flexible request elsewhere to make room for a constrained one; there is a test for exactly this case.

**Waiting list UI** (`/waitlist`):
1. Add entries (patient, specialty or professional, duration, date range, preferred hours, room, priority).
2. **Plan allocation** shows the proposed bookings, what stays waiting and why, and whether the plan is proven optimal.
3. **Book** applies the plan **atomically**: each booking is re-validated by the full rule set inside one transaction. If anything changed since planning, nothing is booked and you re-plan.

## Concurrency-safe booking store

All booking paths (manual booking, rescheduling, first-available, waiting-list allocation) go through `createAppointmentInTx` / `resolveSlot`, which layer four mechanisms:

1. **Per-resource advisory locks.** Inside the transaction and before validating, a booking takes `pg_advisory_xact_lock` on `professional:<id>:<day>`, `room:<id>:<day>` and `patient:<id>:<day>`.
   - Keys are always acquired in one global (sorted) order, so lock acquisition cannot deadlock.
   - Competing bookings for the same resource and day run one after another and receive a clean `ConflictError`. Different resources or days stay fully parallel.
   - A `lock_timeout` turns overload into a typed, retryable error instead of an indefinite wait.
2. **PostgreSQL exclusion constraints** (`btree_gist`, `tstzrange(startsAt, endsAt) &&`) on professional and room. This is the last line of defence: even code that bypasses the service cannot store an overlap (tested).
3. **Optimistic concurrency** for status changes: an update applies only if the status and `updatedAt` are unchanged since they were read.
4. **Retry** of whole transactions on deadlocks or serialization failures, with jittered backoff.

**Book first available** takes the locks for every candidate professional and day *first*, then searches inside the critical section. Its view is therefore always fresh, and it books in a single attempt.

Lessons from the stress test, kept as regression checks:
- Exclusion constraints alone are correct but deadlock under contention: two inserts wait on each other's uncommitted rows, which cost 80 s for 40 requests. This is why the advisory locks exist.
- Randomising candidate choice to "reduce collisions" fragmented the schedule and lost capacity.
- Using the global connection pool inside a locked transaction starved the pool. All queries inside a transaction now use the transaction's own connection.

## Background worker and notifications

- **Transactional outbox:** booking, rescheduling and cancelling write `Notification` rows (email if the patient has an address, SMS always) **in the same transaction** as the change. A 24-hour reminder is scheduled with a future `runAt`. Rescheduling or cancelling cancels pending reminders.
- **Queue in PostgreSQL:** the worker (`npm run worker`, `src/worker/`) claims due jobs with `UPDATE … WHERE id IN (SELECT … FOR UPDATE SKIP LOCKED)`, so any number of workers can run side by side.
- **Failure handling:**
  - Failed deliveries retry with exponential backoff (30 s, 1 min, 2 min … capped at 1 h) up to `maxAttempts`, then become `FAILED`.
  - Jobs held by a crashed worker are reclaimed after a lock timeout.
  - Delivery is at-least-once, and the job id is passed to the transport as an idempotency key.
- **Mocked adapters:** `MockFileTransport` appends each message to `.data/mock-outbox/email.jsonl` or `sms.jsonl`. `MOCK_FAILURE_RATE` injects failures to exercise retries. A real SMTP or SMS provider plugs in by implementing `NotificationTransport`.
- The appointment page shows each notification's status (pending, sent, failed, cancelled).

## Testing

| Suite | Count | Covers |
|---|---|---|
| Unit (`tests/unit`) | 92 | Solver vs brute force and reference instances, slot finder, interval algebra, state machine, scheduling predicates, timezone/DST, Zod schemas, RBAC matrix, error mapping |
| Integration (`tests/integration`) | 82 | Services against real PostgreSQL: patients, professionals, availability, appointment rules, overlaps (service and database), rooms, cancellation, invalid transitions, rescheduling, authorization, dashboard, **concurrency G1–G3**, outbox and worker (retries, crash recovery, 4 concurrent workers), slot finder, first-available, waiting-list plan and atomic apply |
| Stress (`npm run stress`) | 3 scenarios | G1–G3 at 200 simultaneous requests |
| End-to-end (`tests/e2e`) | 15 | Browser flows on a production build: sign-in/out and roles; register patient → schedule → confirm → conflicts rejected → reschedule → cancel; check-in → start → complete; calendar; slot suggestions → booking → notifications queued; waiting list → solver plan → atomic booking |

Tests only touch the dedicated test database: helpers refuse to delete data unless the database name contains `test`. Integration setup runs the non-destructive `prisma migrate deploy`.

> **Windows note:** if the terminal's working directory has a lower-case drive letter (e.g. `a:\ClinicFlow`), calling Vitest directly makes it load twice and every test fails. Use the npm scripts, which normalise the path via `scripts/vitest.mjs`.

## Optional: Docker

Docker is not required. If you prefer containers:
- `docker compose up -d` starts only PostgreSQL (with the test database pre-created).
- `docker compose --profile app up -d --build` also builds and runs the app, a migrate-and-seed job and the worker.

Before the first run, set `POSTGRES_PASSWORD` in `.env` and put the same password in `DOCKER_DATABASE_URL` (`postgresql://clinicflow:<password>@db:5432/clinicflow?schema=public`); Compose refuses to start without them. Point `DATABASE_URL`/`TEST_DATABASE_URL` at `localhost:${POSTGRES_HOST_PORT}` with that password to run the tools on the host. Set `POSTGRES_HOST_PORT` / `APP_HOST_PORT` in `.env` if the default ports are taken.

---

## Architecture

```
src/
  app/            Next.js routes (Server Components read via services; no Prisma here)
  components/     Reusable UI (ui/, layout/)
  features/       Per-domain client components and Server Actions
  services/       Business logic, authorization, transactions (framework-agnostic, directly testable)
  repositories/   Prisma data access
  domain/         Pure rules: appointment state machine, scheduling predicates, engine/ (intervals,
                  slot finder, solver)
  schemas/        Zod schemas shared by forms and services
  lib/            Infrastructure: db, errors, permissions, time, transactions, auth, notification transports
  worker/         Background worker process
  proxy.ts        Route guard (Next.js 16 proxy)
prisma/           Schema, migrations, seed
scripts/          db-setup, stress-booking, vitest wrapper
tests/            unit / integration / e2e / stress helpers
```

Request flow:

```
Browser → proxy.ts (read-only JWT check) → Server Component → requirePermission → service.read(actor)
        → Server Action → runAction(requireActionActor → service.write(actor, input))
                            └ validate (Zod) → authorize → lock resources → business rules
                              → write → audit log → outbox, all in one transaction
```

Key decisions:
- **Thin edges, rich services.** Each service method takes an `Actor` and does the validation, permission check, business rules, transaction, audit log and outbox writes.
- **Defence in depth for auth.**
  - The proxy only redirects anonymous users. It verifies the JWT read-only, because a cookie-refreshing middleware can resurrect sessions during sign-out.
  - Pages call `requirePermission`, and services call `assertCan`.
  - The user is re-read from the database on every request, so deactivation and role changes apply immediately.
- **Typed errors.** `AppError` subclasses are mapped from Zod errors, Prisma unique and foreign-key violations, exclusion constraints and lock timeouts. Forms show per-field messages.
- **Time.** Instants are stored as UTC `timestamptz`, availability as minutes-of-day in the clinic's IANA timezone, and conversion uses `Intl` with DST handled. An injectable `clock` makes time-dependent rules testable.

## Business rules

Appointment lifecycle:

```
SCHEDULED ─confirm→ CONFIRMED ─check in→ CHECKED_IN ─start→ IN_PROGRESS ─complete→ COMPLETED
    ├─check in (walk-in)──────────↑          │
    ├─cancel→ CANCELLED ←──cancel────────────┘        (COMPLETED, CANCELLED, NO_SHOW are terminal)
    └─no-show→ NO_SHOW ←─no-show─ CONFIRMED
```

- Cancelling requires a reason. Check-in is allowed only on the appointment's day, and no-show only after the start time.
- Only scheduled or confirmed appointments can be rescheduled, and rescheduling resets confirmation.
- Booking validation runs on the server for every create or reschedule:
  - a valid range lasting 5 minutes to 8 hours
  - not in the past, and not at a local time skipped by DST
  - the patient, professional and room exist in the clinic, and the professional and room are active
  - the slot is inside the professional's working hours
  - no overlap for the professional, the room or the patient
- Cancelled and no-show appointments do not block time.
- Other rules:
  - availability periods can't overlap on the same day
  - a professional or room with upcoming appointments can't be deactivated
  - the last administrator can't be deactivated

## Access control

| Capability | Admin | Receptionist | Professional |
|---|:-:|:-:|:-:|
| Dashboard | ✔ | ✔ | ✔ (own schedule) |
| Activity log, notification status | ✔ | ✔ | |
| View patients | ✔ | ✔ | ✔ (own patients) |
| Register / edit patients | ✔ | ✔ | |
| View professionals, specialties, rooms | ✔ | ✔ | ✔ |
| Manage professionals, availability, specialties, rooms | ✔ | | |
| View appointments / calendar | ✔ | ✔ | ✔ (own) |
| Create / edit / reschedule, slot suggestions | ✔ | ✔ | |
| Waiting list and allocation | ✔ | ✔ | |
| Confirm, check in, cancel, no-show | ✔ | ✔ | |
| Start, complete | ✔ | | ✔ (own) |
| User accounts | ✔ | | |

## Database design

Models:
- `Clinic`, `User`, `Patient`, `Professional`, `Specialty` (many-to-many), `ProfessionalAvailability`, `Room`, `Appointment`, `ActivityLog`
- `Notification` (outbox and job queue)
- `WaitlistEntry`

Every operational table carries `clinicId`, and uniqueness is scoped per clinic, so multi-clinic support is an additive change.

Constraints that Prisma can't express live in SQL migrations:
- the exclusion constraints
- `CHECK` rules on time ranges, availability minutes, waiting-list priority, duration and dates
- "a scheduled waiting-list entry has an appointment"
- a partial index on due queue jobs

`prisma migrate dev` reports no drift.

Patients have only name, email, phone, date of birth and administrative notes: no clinical data.

## Features

- **Authentication and authorization:**
  - bcrypt passwords, timing-equalised for unknown emails
  - 8-hour JWT sessions
  - same-origin post-login redirect
  - three roles with data scoping for professionals
- **Dashboard** from live queries: totals, today's breakdown by status, completed and cancelled in the last 30 days, upcoming appointments, recent activity.
- **Patients:** register, edit, search, pagination, appointment history.
- **Professionals:** account plus profile, specialties, weekly availability editor, search and filter.
- **Appointments:**
  - create, with patient search, working-hours hint and engine slot suggestions
  - edit, reschedule, and the full lifecycle
  - list with filters, weekly calendar with click-to-book
  - notification status and audit trail per appointment
- **Waiting list:** entries with constraints and priority, a solver plan with an optimality report, atomic booking.
- **Rooms:** management, daily availability view, conflict-free assignment.
- **Users:** staff accounts, activation.
- **Background worker:** PostgreSQL queue, mock email/SMS, retries, reminders.

## Known limitations

- **Notifications:** only mock transports exist; there is no real email or SMS provider yet. Delivery is at-least-once.
- **Allocation:** the solver's optimality is relative to the generated candidate domains (15-minute grid, capped number of candidates per entry). Very large waiting lists can reach the node budget, in which case the plan is reported as "best found".
- **Locking granularity:** bookings for the same professional on the same day are serialised. This is intentional and fine at clinic scale; the stress numbers show throughput at 200 simultaneous requests.
- **Single clinic in the UI**, although the schema is multi-clinic ready. The clinic timezone is set by the seed.
- **Accounts:** no password reset or change, no MFA, no login rate limiting.
- **Availability:** no holidays or time-off exceptions.
- **Tooling:**
  - The Prisma 6 CLI has `npm audit` advisories in its development-time config loader. They are fixed by upgrading to Prisma 7.
  - The `package.json#prisma` seed config is deprecated in Prisma 6.

## Next steps

1. A real SMTP / SMS transport behind the existing `NotificationTransport` interface.
2. Re-run the allocation solver automatically when an appointment is cancelled (filling freed slots from the waiting list).
3. Time-off and holiday exceptions in availability.
4. Password management and login rate limiting.
5. A CI pipeline: lint, typecheck, unit, integration and stress against a PostgreSQL service, then Playwright.
