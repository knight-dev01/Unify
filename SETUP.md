# Unify Backend Setup (Supabase + Prisma + Render + Vercel)

> Collaborator on this repo? Read `COLLAB.md` first — it covers what your GitHub access does/does not grant, where secrets live, and how to run everything locally without production credentials. This guide is the owner's one-time production setup.

Backend code is already in the repo (`notes-engine` combined server).
**Render runs Prisma on Supabase for you**: every Render build executes
`prisma generate && prisma migrate deploy && npm run build`, so the database
migrates itself on each deploy. You just supply the connection strings.

Supabase renamed its keys: **publishable** (= legacy anon) and **secret**
(= legacy service_role). The code accepts both namings; this guide uses the
new ones. (`SUPABASE_JWKS_URL` is not needed — the API verifies sessions via
the Auth server.)

## 1. Supabase (~8 min)

1. New project `unify`, save the DB password. Fill these four values
   (Project Settings → API):
   - `SUPABASE_URL` (Project URL)
   - `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`, public)
   - `SUPABASE_SECRET_KEY` (`sb_secret_...`, backend only — never frontend)
2. **Settings → Database → Connection string** (replace `[YOUR-PASSWORD]`):
   - **Pooler** (port `6543`) → `DATABASE_URL` (app traffic)
   - **Direct** (port `5432`) → `DIRECT_URL` (`prisma migrate deploy` only)
3. **Authentication → Providers → Google → Enable** (required for the
    app's Continue with Google button): OAuth client ID + secret from Google
    Cloud Console (APIs & Services → Credentials → OAuth client ID, Web app)
    with authorized redirect URI
    `https://xouxvmprrosstzlitcsp.supabase.co/auth/v1/callback`
    (replace with your own project ref for a fresh project).
4. **Authentication → URL Configuration**: Site URL
    `https://unify-virid.vercel.app`, Redirect URLs +=
    `https://unify-virid.vercel.app/auth` (app's OAuth return leg) and
    `http://localhost:5173/auth` for local dev. Without the `/auth` entry,
    Google sign-in fails after the redirect.
5. **Authentication → Emails → SMTP Settings (custom sender via Brevo):**
   - Brevo → Settings → SMTP & API → **SMTP** tab → create an **SMTP key**
     (`xsmtpsib-...`). The Brevo **API key** (`xkeysib-...`) does NOT work
     for SMTP — this mismatch is the classic `500` on signup.
   - Brevo → Senders & IP → **Senders**: add and verify the exact From
     address (e.g. `notes@unify.learn`). Unverified sender → Brevo rejects →
     Supabase signup returns `500`. New Brevo accounts must also be
     activated (no "activate your account" banner) before anything sends.
   - Supabase SMTP form: host `smtp-relay.brevo.com`, port `587`,
     username = Brevo login email, password = the SMTP key. Click
     **Send test email** — if it fails, fix this before touching anything
     else. If signup still 500s after a green test, check
     Logs → Auth for the inner error (template/redirect), not Edge.
  6. **Schema — pick ONE path:**
    - **A (recommended, automatic):** do nothing. Render applies
      `notes-engine/prisma/migrations/0001_init` on first deploy. Then run
      `supabase/seed.sql` once in **SQL Editor** for LASU + the per-level catalog.
      Legacy week notes seed themselves on boot from `notes-engine/seed-content/`
      (built by `scripts/import-legacy.mjs` from the archived Coursecontents).
   - **B (manual):** run `supabase/schema.sql` then `supabase/seed.sql` in SQL
     Editor, and baseline Prisma after the first deploy:
     `npx prisma migrate resolve --applied 0001_init`.

## 2. Render (~5 min) — Blueprint from YOUR fork

1. Dashboard → **New → Blueprint** → select **`knight-dev01/Unify`**
   (not DIBBLS — backend lives on the fork). `render.yaml` is auto-detected.
2. Confirm the service shows **Root Directory: `notes-engine`**, plan **free**,
   health check **`/healthz`**.
3. Fill env vars:
   - `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`
   - `DATABASE_URL`, `DIRECT_URL`
   - `CORS_ORIGIN` → `https://unify-virid.vercel.app` (exact, no trailing slash)
   - `BREVO_API_KEY` (Brevo **API** key, `xkeysib-...` — app notification
     emails; without it sends log-and-skip) + `EMAIL_FROM`
     (e.g. `Unify Learn <you@yourdomain>` — **must equal a sender verified
     in Brevo → Senders**, or every send fails `brevo 400` in the logs)
   - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (web push)
   - Skip `ANTHROPIC_API_KEY` unless using note authoring
4. **Deploy** (~3-5 min). Logs must show, in order: `npm install` →
   `prisma generate` → `prisma migrate deploy` (`0001_init` applied) →
   `tsc` build → `Unify Notes Creation Engine running`.
5. Verify: `<render-url>/healthz` → `{"ok":true,"service":"unify-api"}`.
   First hit after idle takes 30-60s (free tier sleeps) — normal.
6. Supabase → **Table Editor**: 6 tables exist. Run `seed.sql`, then check
   `<render-url>/v1/universities` returns LASU in the browser.

## 3. Vercel (~3 min) — partner repo, frontend only

Settings → Environment Variables (Production + Preview):

| Key | Value |
|---|---|
| `SUPABASE_URL` | step 1 |
| `SUPABASE_PUBLISHABLE_KEY` | step 1 (`sb_publishable_...`) |
| `API_URL` | Render URL from step 2, no trailing slash |
| `USE_BACKEND` | `1` |

(`VITE_`-prefixed equivalents work too — plain names preferred.)

**Redeploy** so env vars bake in.

## Optional: crash reporting (Sentry, free tier)

1. [sentry.io](https://sentry.io) → create organization + two projects (one
   JavaScript/React, one Node/Express) → copy each DSN.
2. Render → service → Environment: `SENTRY_DSN` = Node DSN. Vercel → project →
   Environment: `VITE_SENTRY_DSN` = React DSN. Redeploy both.
3. Without DSNs everything still works: the app POSTs render crashes to
   `/v1/errors` and admins read the latest 50 in panel → App errors.
   Sentry adds stack-symbolicated history when you want it.

## Optional: WhatsApp support channel (Meta Cloud API)

1. [Meta Developers](https://developers.facebook.com) → create app → add
   **WhatsApp** product → API Setup: copy the temporary token (or create a
   permanent system-user token for production), the Phone number ID, and note
   the test number. Add your own number as a recipient to trial.
2. Render → Environment: `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`,
   `WHATSAPP_SUPPORT_NUMBER` (digits only, e.g. `2348012345678`).
3. The app then shows **Get help on WhatsApp** in Profile (prefilled with the
   app version). The backend `sendWhatsApp()` helper is order-ready for
   announcements. Meta rules apply on their side: free text inside the 24h
   customer-service window, approved templates outside it.

## 4. First end-to-end test
1. Register fresh via email or Continue with Google (Google needs setup
   step 3–4 above; until the provider is enabled the button reports it
   honestly). New users land in onboarding, then the dashboard.
2. Sign in → onboarding (LASU guaranteed even unseeded) → dashboard →
   week content from `weeks.note_json` → complete a topic (XP/streak served).

## Troubleshooting

| Symptom | Fix |
|---|---|
| Cold start slow/fails once, then works | Free-tier sleep. App retries; open `/healthz` once to wake. |
| `CORS error` | `CORS_ORIGIN` must exactly match the Vercel URL. |
| `401 Invalid session` | Google provider off, or user signed in pre-cutover — re-register. |
| Prisma `P1001 can't reach DB` | `DIRECT_URL` must be `:5432` direct with correct password. |
| Signup `POST /auth/v1/signup → 500` | Custom SMTP: use the SMTP key (`xsmtpsib-`), verify the sender in Brevo, then **Send test email** in Supabase. |
| New-note / announcement email never arrives | App emails use `BREVO_API_KEY` + `EMAIL_FROM` (Render), not Supabase SMTP. Check Render logs for `[email] send failed brevo …` — usually the `EMAIL_FROM` address is not verified in Brevo → Senders. New-note mail also requires the recipient to be enrolled in the course, `email_confirmed`, and not opted out; announcements require `email_confirmed`. |
| Push notifications silent | Render needs `VAPID_PUBLIC_KEY` + `VAPID_PRIVATE_KEY` + `VAPID_SUBJECT` (generate: `npx web-push generate-vapid-keys` in `notes-engine`). Without them the backend logs and skips. Users opt in from Profile → Appearance. |
| Prisma re-creates existing tables | You used path B already — run the baseline command from 1.5. |
| `/v1/universities` returns `[]` | Seed not run yet — run `supabase/seed.sql`. |

## Added in v2.x: extra environment and notes

| Variable (Render) | Why |
|---|---|
| `ATTENDANCE_SECRET` | Optional. Signs attendance passes and online codes; falls back to the Supabase secret key. |
| `ADMIN_EMAILS` + `BREVO_API_KEY` | Also where **alert emails** go. After setting, open Admin, Live performance and press **Send test alert**. |
| `BREVO_DAILY_LIMIT` | Optional, default 300 (Brevo's free plan). The app spends its daily emails by priority and keeps about a fifth for Supabase's sign-in emails. Raise it after upgrading Brevo. |
| `SEED_TEST_USERS` | Test accounts for QA only. Remove it afterwards and delete the accounts. |

No new Supabase table is needed for the Home slider updates: they live in `app_settings` under `home_updates`.

The web host must serve `/sw.js`, `/version.json` and `/manifest.json` with no-cache headers so installed copies of the app can update themselves (both `vercel.json` files already do).

Running it day to day: `docs/OPERATIONS.md`. How ready it is for launch: `docs/PRODUCTION-READINESS.md`.

