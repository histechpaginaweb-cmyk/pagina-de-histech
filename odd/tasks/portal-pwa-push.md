# Client portal PWA + admin push alerts

## Objective

The client portal (`/portal`, where clients create service tickets) can be installed as a PWA from an install button. The admin gets a phone push notification every time a client creates a ticket.

## Problem / why

The portal only has a basic site manifest with an SVG icon. It has no service worker, no PNG icons and no install button, so it cannot be installed properly. New ticket alerts are email only (Resend). The owner wants the same push mechanism as the "Preoperacional Seguridad Vial" project: Web Push with VAPID, the `web-push` library, a subscription table, an opt-in button and a service worker `push` handler.

## Scope

- Frontend (`frontend/`, Next.js 15):
  - A portal manifest with `scope` and `start_url` under `/portal`, plus 192, 512 and maskable PNG icons.
  - A service worker (`public/sw.js`) with `push` and `notificationclick` handlers, registered from the portal.
  - An install button: `beforeinstallprompt` on Android and desktop, manual instructions on iOS.
  - A "Turn on notifications" button for admins only. It subscribes through PushManager and posts the subscription to the backend.
- Backend (`backend/portal`, Express + Prisma on Neon):
  - A `PushSubscription` model and migration.
  - Subscription endpoints (save and delete, admin only) and a public VAPID key endpoint.
  - A sender built on `web-push` that deletes dead subscriptions (404 and 410).
  - Hooked into ticket creation, with recipients being active admin users only.
- Out of scope for now: push to technicians or clients, and other ticket events (email keeps covering them).

## Constraints

- Fully independent from every other project (owner rule): Preoperacional is only a conceptual reference. Nothing is shared: no code, keys, dependencies or data. This repo gets its own implementation and its own VAPID key pair.
- Env `VAPID_PUBLIC_KEY` (backend), `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT`. Push is a no-op when they are missing and never throws or blocks ticket creation.
- Strict TDD: vitest (frontend), node --test (backend). RED before GREEN.
- English code, comments and commits. Neutral Spanish UI copy.
- Commit directly on main (owner preference). Pushing main deploys production, so the push is the owner's decision.
- Delivery strategy: direct-to-main work-unit commits (owner preference; no PRs in this repo).

## Acceptance criteria

- `/portal` serves a manifest with `scope: /portal/`, PNG icons and `display: standalone`. The service worker registers, and Chrome reports the app as installable.
- The install button shows when `beforeinstallprompt` fires and triggers the prompt. iOS Safari shows the "Share → Add to Home Screen" hint. The button is hidden when the app is already standalone.
- An admin can turn on notifications, and the subscription is stored for that user. Non-admin roles get 403.
- Creating a ticket sends one push to every active admin subscription, with the ticket number, company and subject, linking to `/portal/admin/tickets/<id>`. Dead subscriptions are deleted. Missing VAPID config skips push silently.

## Checks

`cd frontend && npm test && npm run typecheck && npm run build`; `cd backend && npm test`.

TDD: enabled (session config). Runners: vitest (frontend), node --test (backend).

## Tasks

- [x] T1: Backend push: model + migration, web-push sender, subscription routes, hook on ticket creation for admins. Route: delegated (writer, 2+ non-trivial files).
- [x] T2: Frontend PWA: portal manifest, PNG icons, service worker with push handlers, SW registration, install button. Route: delegated (writer, 2+ files).
- [x] T3: Frontend admin "Turn on notifications" button wired to the backend endpoints. Route: delegated (writer).
- [x] T4: Backend push observability: `sendToUsers` returns and logs devices/sent/failed/removed counts, and an admin-only `POST /push/test` sends a test push to the caller's own device and returns the real result. Route: delegated (writer, 2+ non-trivial files).
- [x] T5: Frontend subscription sync: on load, re-register the device in the backend and show "on" only when the backend confirms; renew the subscription when the VAPID key changed; show the real failure reason; add an "Enviar prueba" button. Route: delegated (writer).

T4 and T5 reason (2026-12-21, approved by the owner): alerts never reached a real phone although the VAPID variables are set on Render. The button trusted the browser subscription alone, so a failed `POST /push/subscription` still showed as active after a reload, and the backend never logged how many devices it sent to. Production root cause is not confirmed yet. Forecast: about 300 changed lines. Local commits only; the push to main is the owner's decision.

## Progress

- 2026-12-17: document created. Forecast: about 600 to 800 changed lines. The owner confirmed that only the admin receives push for now.
- 2026-12-17: T1 done (commit 687a122). RED: node --test test/portal/push.test.js failed with module not found (lib/push.js, routes/push.routes.js missing). GREEN: 12/12 push tests, full backend suite 151/151. Route: delegated writer. Migration SQL hand-written (20261217000000_push_subscriptions).
- 2026-12-17: T2 done (commit a305327). RED: vitest src/lib/portal failed (pwa.ts and public/portal-sw.js missing). GREEN: 20/20 new tests, full frontend suite 171/171, typecheck clean, build ok. Curl on next start: /portal/manifest.webmanifest 200 application/manifest+json, /portal-sw.js 200 js with Service-Worker-Allowed. Root manifest.ts converted to a route handler (same URL) because the file convention overrides layout metadata; middleware exempts the portal manifest. Route: delegated writer.
- 2026-12-17: T3 done (commit 83fad30). RED: vitest push.test.ts failed (module ./push not found). GREEN: 9 new tests, full frontend suite 180/180, typecheck clean, build ok. Button lives in the portal shell sidebar, admin role only. Route: delegated writer.
- 2026-12-21: T4 done (commit d5699c0). RED: 11 new tests failed in push.test.js. GREEN: full backend suite 162/162. Route: delegated writer.
- 2026-12-21: T5 done (commit 07690ac). RED: push-sync module missing, plus one api.test.ts failure on a non-JSON 404. GREEN: full frontend suite 206/206, typecheck clean, build ok. `api.ts` now keeps the HTTP status when an error response is not JSON (affects every portal call). Route: delegated writer.
- Size: 822 changed lines against a forecast of 300. Native review: not run, receipt-driven development is off (global). Assessed tier: medium; the parent read the diff and re-ran both suites and the typecheck.
- Pending: push to main (owner decision), Render deploy, then a real-device test with "Enviar prueba". The production root cause is still unconfirmed.
