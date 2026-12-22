# Prowider – Lead Generation and Automatic Distribution

Working mini-version of the Prowider assignment: a customer submits an enquiry, the system stores it in MongoDB, and it is assigned to exactly three eligible providers. Providers share one testing dashboard that refreshes from the database. Subscriptions activate only after a signed payment webhook.

This repository is the submission for **Full Stack Developer – Practical Coding Assignment (Prowider)**. The written explanation of setup, the allocation algorithm, concurrency, and webhook idempotency is in [`Prowider-Setup-and-Technical-Notes.docx`](Prowider-Setup-and-Technical-Notes.docx).

**Stack:** Next.js 15 (App Router, React) · MongoDB (Mongoose) · Node.js API routes

**Live demo:** _add your deployed URL here after you publish_

| Page | Purpose |
| --- | --- |
| `/request-service` | Public enquiry form |
| `/dashboard` | All eight providers, quotas, search, filter, pagination; polls every 3 seconds |
| `/test-tools` | Password-protected panel for burst leads, webhooks, quotas, and notification retry |

## Deploy it yourself

You need Node.js 20 or later and a **MongoDB Atlas** cluster. Atlas free clusters are replica sets, which this app needs because allocation and payment webhooks run inside transactions.

### 1. Database

1. Create a cluster and a database user.
2. Network Access: allow your computer while seeding, and `0.0.0.0/0` (or the host’s egress IPs) so the deployed app can connect.
3. Copy the connection string. It should include the database name and `retryWrites=true&w=majority`.

### 2. Environment variables

Copy `.env.example` to `.env` locally. On the host (Vercel, Railway, Render, or a VPS), set the same names. Do not commit `.env`.

| Variable | Role |
| --- | --- |
| `MONGODB_URI` | Atlas connection string. Put the database name in the path, for example `...mongodb.net/BookMyPackers_DB?retryWrites=true&w=majority` |
| `WEBHOOK_SECRET` | HMAC key for `POST /api/webhook/payment-success`. Long random value |
| `ADMIN_PASSWORD` | Password for `/test-tools` |
| `SESSION_SECRET` | Signs the test-tools session cookie. Long random value, different from the webhook secret |

Generate secrets with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

### 3. Seed, then start

From this folder, with `.env` filled in:

```bash
npm install
npm run seed
npm run build
npm start
```

`npm run seed` creates indexes and inserts the three services, eight providers (quota 10), rotation cursors, and the allocation lock. It uses `$setOnInsert`, so running it again does not wipe leads, quotas, or payments.

Local development: `npm run dev`, then open `http://localhost:3000/request-service`.

### 4. Vercel (typical path)

1. Import this repository.
2. Framework preset: Next.js. Build command `npm run build`. Do not set the seed script as the build command.
3. Add `MONGODB_URI`, `WEBHOOK_SECRET`, `ADMIN_PASSWORD`, and `SESSION_SECRET` for Production. `.env.example` also lists `MONGODB_DB`; the running app does not read that name. The database is the one in `MONGODB_URI`.
4. Deploy.
5. On your machine, point `.env` at the **same** Atlas database and run `npm run seed` once. The site will not allocate leads until services, providers, and rotation state exist.
6. Open `/request-service`, `/dashboard`, and `/test-tools`. Put the production URL in the live-demo line at the top of this file.

#### Production troubleshooting

- If `/api/dashboard` returns `500` and enquiry submissions fail, check the Vercel **Runtime Logs** for the database error. Confirm `MONGODB_URI` is set for the Production environment, the Atlas network access list permits Vercel connections, and the URI points to the database you seeded with `npm run seed`.
- If test-tools login returns `401`, the submitted password does not exactly match the Production `ADMIN_PASSWORD` value. If it returns `503`, that variable is missing. After changing environment variables in Vercel, redeploy so the new deployment receives them.

The Mongoose connection is cached on `globalThis` so serverless invocations reuse it. Allocation and webhooks use the Node.js runtime (`export const runtime = 'nodejs'`), not the Edge runtime.

### 5. After it is live, check these

- Submit one enquiry and confirm exactly three providers receive it on `/dashboard` without a manual refresh.
- Submit the same mobile and service again (rejected) and the same mobile with another service (accepted).
- Log into `/test-tools` and run 10 and 20 simultaneous leads, then success, failure, duplicate, and invalid-signature webhook actions.

## What was built (assignment map)

| Requirement | Where it lives |
| --- | --- |
| Services 1–3 and Providers 1–8, quota 10 | `scripts/seed.ts` |
| Public form, duplicate mobile+service blocked in the database | `/request-service`, unique index on `(mobile, serviceCode)` |
| Exactly three providers, mandatory plus fair rotation, pending when rules cannot be met | `src/services/allocation.ts` |
| Shared provider dashboard, search, service filter, pagination | `/dashboard` |
| Updates without reload | dashboard polls `GET /api/dashboard` every 3 seconds |
| Subscribe + signed webhook, failures, event history, no double quota reset | `POST /api/subscribe`, `POST /api/webhook/payment-success` |
| Simultaneous leads without duplicate or partial assignments | MongoDB transaction, allocation lock, conditional quota updates, unique indexes |
| Failed notification kept and retried without a new assignment | `src/services/notifications.ts`, retry on `/test-tools` |
| Protected testing panel | `/test-tools` (HTTP-only signed cookie) |

## Database design

All operational data is in MongoDB. Important unique indexes:

- Service code, provider code
- Lead `(mobile, serviceCode)` so duplicate enquiries fail even under parallel inserts
- Assignment and notification `(leadId, providerId)` so one provider cannot be attached twice
- Payment event `eventId`
- One rotation document per service, one global allocation lock

A quota cycle is the calendar month in `Asia/Kolkata`. `usedInCycle` resets lazily when allocation sees a new month, and again after a verified successful payment. Subscription status does not decide who receives a lead; quota, `active`, and the service rules do.

## Allocation (short)

Each service stores mandatory provider codes and a rotation pool.

- **Service 1:** Provider 1 always; two from Providers 2, 3, 4.
- **Service 2:** Provider 5 always; two from Providers 6, 7, 8.
- **Service 3:** Providers 1 and 4 always; one from Providers 2, 3, 5, 6, 7, 8.

The pool walk starts at a cursor saved in `RotationState`. Eligible means active and `usedInCycle < monthlyQuota`. The cursor moves to the slot after the last provider picked, and that write commits with the assignments. If a mandatory provider is inactive or full, or the pool cannot fill the remaining seats, the lead stays `pending` with `pendingReason` and no assignment rows are written.

A longer write-up is in the docx next to this file.

## Concurrency (short)

`POST /api/leads` inserts the lead first. A duplicate key from MongoDB returns HTTP 409. Allocation then runs inside `session.withTransaction`:

1. Increment a single `AllocationLock` document so overlapping allocations serialize on that write.
2. Re-check the lead, reset stale monthly counters, and pick providers.
3. Increment each chosen provider with a conditional update (`active`, same cycle, `usedInCycle` still under quota). If that update does not match, the transaction aborts.
4. Insert the three assignments and three notifications, save the new cursor, and mark the lead `allocated` in the same transaction.

A failed transaction leaves no half-written assignment set. `withTransaction` retries transient write conflicts. Details are in the docx.

## API

### `POST /api/leads`

```json
{"name":"Asha Patel","mobile":"9999999999","city":"Pune","serviceCode":1,"description":"Home move"}
```

`201` with `leadId`, `status` (`allocated` or `pending`), optional `providerCodes`, and `reason` when pending. `400` invalid input. `409` same mobile and service already exists.

### `GET /api/dashboard?search=&service=1&page=1&pageSize=5`

Providers with services, quota, remaining count, and their filtered leads. Used by the polling dashboard.

### `POST /api/subscribe`

```json
{"providerId":"<24-character MongoDB id>"}
```

Creates a **pending** payment only. `201` with payment id and amount. The UI cannot activate a subscription by itself.

### `POST /api/webhook/payment-success`

Success and failure:

```json
{"eventId":"evt-1","paymentId":"<id>","status":"success","timestamp":1730000000000}
```

Header `x-signature`: lowercase hex HMAC-SHA256 of the **raw** JSON body, keyed with `WEBHOOK_SECRET` (`sha256=` prefix is accepted). Comparison is timing-safe. Timestamps more than five minutes off are rejected with `401`.

Invalid signature or body is stored as a webhook rejection and does **not** consume `eventId`. A repeated `eventId` returns `200` with `already processed` and changes nothing. A later new event for a payment that is already `success` or `failed` is stored in history and does not reset quota again. Only the first verified `success` while the payment is `pending` sets the provider subscription to active, `monthlyQuota` to 10, and `usedInCycle` to 0.

### `POST /api/retry/notifications`

Claims `pending`, `failed`, and stale `sending` notifications (sending older than one minute) and returns attempted, sent, and failed counts. Retry never inserts assignments.

### Test-tools auth

`POST /api/test-tools/login` with `{"password":"<ADMIN_PASSWORD>"}` sets a signed, expiring, HTTP-only cookie. `POST /api/test-tools/action` requires that cookie. Logout clears it. Webhook simulations are signed on the server; `WEBHOOK_SECRET` is not sent to the browser.

## Notifications

Notification rows are created inside the allocation transaction. Delivery runs after commit and is simulated. If `simulateEmailFailure` is on, the notification is marked `failed` and the lead plus assignments stay as they are. Retry from `/test-tools` sends again without new assignment rows.

## Checks before you submit

```bash
npx tsc --noEmit
npm run lint
npm run test
npm run build
```

`npm run test` runs the allocation integration tests (in-memory replica set). It does not replace a pass against your Atlas database.

Manual pass, matching the assignment’s evaluation list:

- Seed twice: existing leads stay; three services and eight providers remain.
- One valid enquiry → exactly three expected providers on `/dashboard`.
- Same mobile + service → 409; same mobile + other service → allowed.
- 10 and 20 simultaneous leads from `/test-tools`: quotas stay ≤ 10, no duplicate assignments, pending reasons when a rule cannot be met.
- Mandatory provider inactive or quota exhausted → new lead stays pending with zero assignments.
- Dashboard open in one tab, form in another → new lead appears without reload.
- Success webhook activates and resets quota once; duplicate event and invalid signature do not; failed payment does not activate.
- Forced email failure, then retry: assignments unchanged.
- Restart the process: leads, quotas, and rotation cursors are still in MongoDB.
- Logged-out calls to test actions return 401.

## Project layout

```
src/app/request-service    enquiry form
src/app/dashboard          provider dashboard
src/app/test-tools         protected test panel
src/app/api                leads, dashboard, subscribe, webhook, retry, test-tools
src/services               allocation, payments, notifications
src/models                 Mongoose schemas and indexes
scripts/seed.ts            idempotent seed
```
