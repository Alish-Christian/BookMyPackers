# Master prompt: Prowider Lead Generation and Distribution System

You are a senior full-stack engineer. Build a complete, working, deployable application in this repository. If `docs/assignment.docx` is present, read it; it is the source of truth. Where this prompt adds detail, follow this prompt.

## Working rules
- Work in the phases below. After each phase run lint, tests and build, fix all failures, commit, then report briefly and stop.
- No placeholders, TODOs, mock data in the UI, in-memory storage, JSON-file storage or SQLite.
- Never hardcode or commit secrets. Provide `.env.example`.
- Business logic lives in `src/services`; route handlers only validate, call a service and respond.
- Keep the UI clean and simple. Reliability matters more than design.

## Stack
- Next.js (App Router) with React and TypeScript. Backend is Next.js route handlers on the Node.js runtime.
- MongoDB Atlas (replica set, required for transactions) with Mongoose.
- Zod for validation, Tailwind CSS for styling, Vitest for tests, Vercel for deployment.

## Environment variables
`MONGODB_URI`, `WEBHOOK_SECRET`, `ADMIN_PASSWORD`, `SESSION_SECRET`

## Database design
- `services`: code (1-3, unique), name, mandatoryProviderCodes, poolProviderCodes.
- `providers`: code (1-8, unique), name, serviceCodes, active, monthlyQuota=10, usedInCycle, cycleMonth (YYYY-MM, Asia/Kolkata), subscriptionStatus.
- `leads`: name, mobile (normalized 10 digits), city, serviceCode, description, status (pending|allocated), pendingReason, createdAt. **Unique index {mobile, serviceCode}.**
- `leadassignments`: leadId, providerId, createdAt. **Unique index {leadId, providerId}.**
- `rotationstates`: serviceCode (unique), cursor.
- `allocationlocks`: single document, incremented first in every allocation transaction to serialize allocation.
- `notifications`: leadId, providerId, status (pending|sending|sent|failed), attempts, lastError. Unique {leadId, providerId}.
- `payments`: providerId, status (pending|success|failed), amount, createdAt.
- `paymentevents`: eventId (**unique**), paymentId, type, outcome, payload, receivedAt.
- `webhookrejections`: reason, receivedAt (invalid requests must not consume an eventId).
- `settings`: simulateEmailFailure.

Add an idempotent `npm run seed` that creates indexes, services, providers and rotation states without erasing existing data.

| Providers | Services |
|---|---|
| 1-4 | 1 and 3 |
| 5-8 | 2 and 3 |

## Allocation rules (stored in `services`, not hardcoded in handlers)
| Service | Mandatory | Rotation pool | Picks from pool |
|---|---|---|---|
| 1 | P1 | P2, P3, P4 | 2 |
| 2 | P5 | P6, P7, P8 | 2 |
| 3 | P1, P4 | P2, P3, P5, P6, P7, P8 | 1 |

- Every allocated lead gets exactly 3 distinct providers.
- Eligible means active and usedInCycle < monthlyQuota (after applying a lazy new-month reset).
- Rotation: round robin from the persisted cursor, skipping ineligible providers; move the cursor past the last one picked.
- If a mandatory provider is ineligible, or the pool cannot fill the remaining places, create **zero** assignments, leave quotas and cursor unchanged, and mark the lead `pending` with a clear reason. Never substitute a mandatory provider.

## Concurrency
1. Insert the lead first as `pending`, so it is never lost. A duplicate key error returns HTTP 409 with a friendly message.
2. Allocate in one MongoDB transaction: increment the lock document, re-read the lead (skip if already allocated), check eligibility, create 3 assignments, increment quotas with a conditional update, move the cursor, create pending notifications, mark the lead `allocated`.
3. Use `session.withTransaction` so transient write conflicts retry. If allocation still fails, the lead stays `pending` and can be retried.
4. Cache the Mongoose connection for serverless use.

## Features

### `/request-service` (public)
Fields: customer name, mobile number, city, service type (1, 2, 3), description. Validate on client and server. The customer does not log in or choose a provider. `POST /api/leads` saves and allocates.

### `/dashboard`
All 8 providers, each with name, services, monthly quota, total leads received (all time), remaining quota, subscription status and a lead list (customer name, mobile, city, service, description, date). Search, service filter and server-side pagination per provider. Poll every 3 seconds, without a page reload, keeping the current search, filter and page. Include a "Subscribe" button per provider.

### Payments
- `POST /api/subscribe` with providerId creates a pending payment and activates nothing.
- `POST /api/webhook/payment-success` receives both success and failure events: eventId, paymentId, status, timestamp.
- Verify an HMAC-SHA256 signature over the **raw body** using `WEBHOOK_SECRET` and `crypto.timingSafeEqual`. Reject bad signatures with 401 and timestamps older than 5 minutes.
- In one transaction: insert the event, change the payment only if it is still `pending`, and on success set the subscription active, usedInCycle=0 and monthlyQuota=10.
- A repeated eventId returns 200 "already processed" with no changes. A new eventId for an already finished payment is recorded and does not reset the quota again.
- A failed event marks the payment failed and leaves the subscription and quota unchanged.

### Notifications and recovery
- Email is simulated by a `sendNotification` service, sent after the allocation transaction commits and awaited so serverless does not drop it.
- When `simulateEmailFailure` is on, sending fails and the error is recorded. The lead and assignments remain.
- Retry atomically claims failed notifications, or pending or sending ones older than 1 minute, and never creates assignments.
- Retrying pending leads runs the same allocation function, oldest first.

### `/test-tools` (protected)
Password login using `ADMIN_PASSWORD`, with a signed, expiring, httpOnly, secure cookie. Every test API checks it on the server. The webhook secret never reaches the browser; test APIs sign events server-side and send them through the real webhook verification path.

Buttons: generate 1 lead; 10 simultaneous; 20 simultaneous (real parallel calls with unique mobiles); successful payment; failed payment; duplicate webhook; invalid signature; view quotas; view pending leads with reasons; retry allocations; retry notifications; toggle email failure; toggle a provider active/inactive; reset demo data (with confirmation; clears leads, assignments, notifications, payments, events, quotas and cursors).

Show a clear result for each action: HTTP status, created, allocated, pending, duplicate and error counts.

## Documented assumptions (put in README)
- The quota limits each cycle. A cycle resets on a new month (Asia/Kolkata) or on a verified successful payment, as the assignment requires.
- Subscription status does not gate allocation.
- The dashboard is public for testing, so only fake customer data should be used.

## Automated tests (against a real MongoDB replica set, in a separate test database)
- Duplicate mobile and service rejected, including parallel submissions; same mobile with another service allowed.
- Mandatory providers correct for all 3 services; rotation fair and persisted.
- 20 parallel leads: no quota over 10, no duplicate assignment, every allocated lead has exactly 3, every pending lead has 0. Pending leads are expected once mandatory quotas run out.
- Inactive or exhausted mandatory provider gives pending with a reason.
- Invalid signature rejected; duplicate and concurrent webhooks reset quota once; failed payment changes nothing.
- Notification retry creates no new assignments.

## Deliverables
README with local setup, Atlas and Vercel deployment, API documentation with request and response examples, database design, allocation and concurrency explanation, webhook security and duplicate prevention, a manual test checklist, and a live demo URL field.

## Phases
1. Project setup, database connection, models, indexes, seed.
2. Lead API, allocation service, allocation and concurrency tests.
3. `/request-service` and `/dashboard`.
4. Subscription, webhook, notifications, retries, tests.
5. `/test-tools` and admin protection.
6. README, final audit against every assignment requirement (give a pass/fail table and fix failures), production build.

Start with Phase 1 now.
