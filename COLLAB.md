# Collaborating on Unify Learn

For a developer added as a collaborator on `knight-dev01/Unify` (the full monorepo). Read this first, then `README.md` (how the pieces fit), `SETUP.md` (first-time production setup, owner only), and `docs/OPERATIONS.md` (running it day to day).

Two facts shape everything below:

1. **A push to `main` deploys production.** Render auto-deploys the API (`render.yaml`: `autoDeploy: true`) and every build runs `prisma migrate deploy` against the production database. There is no approval step in code. Write access to `main` is effectively production deploy and production migration rights for the backend.
2. **No production secret is in this repo.** Real keys live in the Render, Vercel, Supabase, Brevo and GitHub-secrets dashboards. A GitHub collaborator invite alone does not grant any of them. What each service needs is listed under [Access](#access-what-a-github-collaborator-gets-and-does-not-get) and [Environment variables](#environment-variables-where-they-live).

## Access: what a GitHub collaborator gets, and does not get

### Granted automatically (GitHub Write on `knight-dev01/Unify`)

| Access | What it means in practice |
|---|---|
| Read the full monorepo and its git history | All branches (`main`, `feat/redesign-phase1-foundation`, …), `docs/archive/`, seed content, email templates, `supabase/schema.sql` + `seed.sql`. History was scanned: only placeholder keys (`sb_secret_YOUR_KEY` etc.) have ever been committed. |
| Push branches, open and merge pull requests | Subject to branch protection in GitHub Settings (not settable from this repo — see the owner checklist). Without protection, a collaborator can push straight to `main`. |
| Trigger deploys by merging to `main` | Render rebuilds the API and runs production migrations (see above). The frontend does **not** deploy from this push alone — see "Frontend sync" below. |
| Run/manage GitHub Actions workflows in this repo | `malware-scan` (on push/PR), `keep-alive` (dispatch), `sync-frontend` (dispatch, currently paused — the PowerShell script is canonical). Action logs are visible to collaborators. |
| See public values already in the code | Supabase project URL and publishable (anon) key, the live API URL, and the VAPID **public** key are hard-coded fallbacks in `apps/web/src/lib/` (public by design; row-level security protects the data — see `docs/OPERATIONS.md`, "Pictures and privacy"). |

### NOT granted by a GitHub invite (separate owner grant, per service)

| Service | What stays closed until the owner invites you | Granted via |
|---|---|---|
| Render (`unify-api-eu`, Frankfurt; blueprint `render.yaml`) | Dashboard: environment variables (all backend secrets), logs, settings, manual deploys | Owner account — invite needed |
| Supabase (project `xouxvmprrosstzlitcsp`) | Dashboard: SQL editor, Auth/Google/SMTP config, Storage buckets, API keys (`SUPABASE_SECRET_KEY`), DB password inside `DATABASE_URL`/`DIRECT_URL` | Owner account — invite needed |
| Vercel (frontend, built from `knight-dev01/unify0`) | Project settings, env vars, domains (`unifylearn.app`, `unify-virid.vercel.app`), deploys | Owner account — invite needed |
| `knight-dev01/unify0` (frontend-only mirror) | Write access needed to run `scripts/Sync-Frontend.ps1` yourself and push the synced frontend | Separate repo; owner maintains it |
| Brevo | API key (`BREVO_API_KEY`), SMTP key + login (Supabase auth email), verified senders/domains | Owner account |
| Google Cloud | OAuth client behind Supabase "Continue with Google" | Owner account |
| AI keys | `GEMINI_API_KEY` (Google AI Studio, default) or `ANTHROPIC_API_KEY`, used by Studio authoring only | Owner account |
| Web Push / attendance signing | `VAPID_PRIVATE_KEY`, optional `ATTENDANCE_SECRET` | Owner generates; never commit (see `.gitignore`: `vapid-keys.txt`) |
| Sentry, WhatsApp (Meta), domain registrar | `SENTRY_DSN`, `WHATSAPP_TOKEN`/`WHATSAPP_PHONE_ID`, DNS for `unifylearn.app` | Owner accounts |
| GitHub repo secrets | Values of `UPSTREAM_TOKEN` (PAT for the paused sync workflow, which still targets the old `DIBBLS/Unify`) and `RENDER_API_URL` — collaborators cannot read or set secret values; only repo admins can | Repository admin only |

GitHub collaborator Write does **not** include: reading secret values, changing repo settings, collaborators, billing, or branch rules. Those stay with the repository owner/admin.

Also unrelated: the **in-app roles** (student, class rep, lecturer, contributor, admin) and the `ADMIN_EMAILS` bootstrap list are app-level permissions enforced by the API. GitHub access grants none of them, and app admin grants no GitHub access.

## Environment variables: where they live

Runnable copies are built from the `*.env.example` files. Real values exist only in dashboards:

| Variable | Lives in | Needed for | Sensitivity |
|---|---|---|---|
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Supabase → Settings → API; also in Render/Vercel env | Auth + public client key; public by design | Low (publishable key is meant to ship in the browser) |
| `SUPABASE_SECRET_KEY` (legacy `SUPABASE_SERVICE_ROLE_KEY`) | Render env | Backend service role; **bypasses row-level security** | **Critical — never frontend, never commit** |
| `DATABASE_URL` (pooler `:6543`), `DIRECT_URL` (direct `:5432`) | Render env; from Supabase → Database → Connection string | Prisma at runtime / `migrate deploy`. Contain the DB password | **Critical — never commit** |
| `ADMIN_EMAILS` | Render env | Bootstrap app admins; also receives alert emails | Personal data — keep out of git |
| `BREVO_API_KEY` (+ optional `BREVO_DAILY_LIMIT`), `EMAIL_FROM` | Render env; Brevo account | All app email. `EMAIL_FROM` must be a Brevo-verified sender | High |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Render env; public key also in Vercel (`VITE_VAPID_PUBLIC_KEY`) | Web Push. Private key pairs with the public fallback in `apps/web/src/lib/push.ts` | Private key: high |
| `GEMINI_API_KEY` / `ANTHROPIC_API_KEY`, `AI_PROVIDER`, `GEMINI_MODEL` | Render env | Studio AI authoring only | High |
| `ATTENDANCE_SECRET` | Render env (optional; falls back to `SUPABASE_SECRET_KEY`) | Signs attendance passes/online codes | High |
| `CORS_ORIGIN` | Render env (set in `render.yaml`) | Origins allowed to call the API | Not secret |
| `SENTRY_DSN`, `WHATSAPP_*` | Render/Vercel env (**optional**; unset = log-and-skip) | Crash reporting; WhatsApp support button | Medium–high |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `API_URL`, `USE_BACKEND=1`, `VITE_VAPID_PUBLIC_KEY`, `VITE_SENTRY_DSN` | Vercel env (Production + Preview) | Web app build. Plain names work; `VITE_`-prefixed equivalents too | Low (public values) |
| `UPSTREAM_TOKEN`, `RENDER_API_URL` | GitHub repo secrets (Settings → Secrets → Actions) | Paused auto-sync workflow; keep-alive ping target | High; admins only |

Rules that keep it that way:

- `.env` / `.env.local` are gitignored at the root and in `notes-engine/`. Never commit a filled-in `.env`, a pasted key, or a log containing one. Local-only files `messages.txt`, `messages.unify.txt`, `vapid-keys.txt` are gitignored for the same reason.
- `supabase/test-users.sql` is gitignored on purpose: it holds test accounts with a shared known password, including an admin. Run it locally only, never commit it, and remove the Render `SEED_TEST_USERS` flag after QA (see `docs/OPERATIONS.md`).
- The build fails fast on missing backend env (`notes-engine/scripts/check-env.js`, run in the Render build before Prisma). A red deploy with env errors is fixed in the Render dashboard, not in git.

## Running it locally

Pick the tier your task needs. You do **not** need production secrets for the first two.

### Tier A — frontend only, no secrets (default)

```bash
cd apps/web && npm install && npm run dev   # http://localhost:3000
```

Built-in public fallbacks (`apps/web/src/lib/supabase.ts`, `api.ts`, `push.ts`) point this at the **production** Supabase project and the live Render API, so it runs with no `.env` at all. That also means sign-ins, progress writes and attendance actions go to real data. Use a throwaway account, and never test destructive admin flows this way. To point at a local API instead, set `API_URL=http://localhost:3000` (the API's own port) in `apps/web/.env` and run Tier B/C alongside.

### Tier B — full stack against the fake Supabase (no production secrets)

`notes-engine/scripts/loadtest/` stands in for Supabase (Auth + REST with realistic latency), so the real API runs end to end on dummy values:

```bash
node notes-engine/scripts/loadtest/fake-supabase.cjs          # shell 1, listens on 54321
# shell 2, from notes-engine/:
PORT=3099 SUPABASE_URL=http://localhost:54321 \
SUPABASE_PUBLISHABLE_KEY=x SUPABASE_SECRET_KEY=x \
CORS_ORIGIN=http://localhost:3000 \
DATABASE_URL=postgresql://x:y@localhost:5432/z DIRECT_URL=postgresql://x:y@localhost:5432/z \
npx tsx server.ts
```

Good for API/load behaviour. It does not exercise the real database, Render networking, or free-tier CPU (see the loadtest README).

### Tier C — full-stack replica under your own accounts (the default for contributors)

You replicate the stack on accounts you own: your Supabase project, your `.env` files, your keys. Production credentials are never needed and never shared. Runtime queries go through Supabase APIs with the service-role key (`notes-engine/src/lib/supabase.ts`); Prisma owns DDL only (`notes-engine/prisma/schema.prisma`), so a bare Postgres is not enough — you need a real Supabase project (free tier is fine; it pauses when idle, restore it from the dashboard). Render/Vercel/Brevo are **not** needed for local work: the app runs as two local processes.

**Step 1 — your Supabase project.** Create one at supabase.com and save the DB password. Collect: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` (Settings → API), and both connection strings (Settings → Database): pooler `:6543` → `DATABASE_URL`, direct `:5432` → `DIRECT_URL`. Percent-encode `@ # / ? :` in the password or use letters+numbers only.

**Step 2 — schema and seed (in this order).** Prisma migrations are authoritative and create everything, including the Storage buckets (`avatars`, `diagrams`, audio) and row-level security:

```bash
cd notes-engine && npm install
# .env filled per Step 3 below, then once per schema change:
npx prisma migrate deploy        # applies all 65 migrations (0001–0066) to YOUR database
```

Then run `supabase/seed.sql` once in your project's SQL Editor (LASU + course catalog + current semester). Starter/legacy week notes seed themselves on API boot from `notes-engine/seed-content/` (`src/lib/seed.ts`, called at `server.ts:883`) — nothing else to import. (Manual alternative per `SETUP.md` §1.6: `supabase/schema.sql` + `seed.sql`, then baseline Prisma. Prefer the migration path; never run `migrate deploy` against production's `DIRECT_URL`.)

**Step 3 — `notes-engine/.env` (copy `.env.example`).** Only these are required for the app to boot and serve:

| Variable | Your value |
|---|---|
| `PORT` | `3099` (the web dev server also defaults to 3000 — they must differ) |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` | Step 1 |
| `DATABASE_URL`, `DIRECT_URL` | Step 1 |
| `CORS_ORIGIN` | `http://localhost:3000` |
| `ADMIN_EMAILS` | Your own email — your first account becomes instance admin (`ensureDefaultAdmin`, `server.ts:884`) |

Everything else is optional and feature-gated: unset means log-and-skip, not a crash. Generate your own only if you want the feature — `VAPID_*` (`npx web-push generate-vapid-keys` in `notes-engine`, and put the public half in the web app's env to match), `GEMINI_API_KEY` (free AI Studio key; Studio AI convert only — manual editing works without), `BREVO_API_KEY` + `EMAIL_FROM` (own free Brevo account + verified sender; app email only), `ATTENDANCE_SECRET` (falls back to your secret key), `SENTRY_DSN`, `WHATSAPP_*`. Auth emails (sign-up confirmation, resets) come from your own Supabase project's default provider unless you configure your own Brevo SMTP there (`SETUP.md` §1.5) — for local dev the default is enough. Google sign-in is likewise optional (`SETUP.md` §1.3–1.4 with your own OAuth client and `http://localhost:3000/auth` as a redirect URL).

**Step 4 — run both processes.**

```bash
# shell 1 — API
cd notes-engine && npm run dev                       # http://localhost:3099

# shell 2 — web, with apps/web/.env pointing at YOUR stack (not the built-in
# production fallbacks): SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY from Step 1,
# API_URL=http://localhost:3099, USE_BACKEND=1, your VITE_VAPID_PUBLIC_KEY if any
cd apps/web && npm install && npm run dev            # http://localhost:3000
```

**Verify:** `curl http://localhost:3099/healthz` → `{"ok":true,"service":"unify-api"}`; `<api>/v1/universities` returns LASU (means `seed.sql` ran); then register with your own email through the web app, complete onboarding, and open a seeded week — content, streaks and XP now run entirely on your instance. For QA accounts, `SEED_TEST_USERS=1` in your local `.env` creates `*.test.unify` test users at boot (remove it and delete them when done; local only, never production).

**What does not carry over:** production data (your database starts empty — users, attendance, class lists are yours to create), the production email sender (`notes@unify.learn` is verified only in the owner's Brevo), existing push subscriptions (your own VAPID pair), and Google sign-in (your own OAuth client). None of these block development.

**Optional: a deployed replica.** Only if you want a shareable URL: fork this repo to your GitHub — one repo suffices (the `knight-dev01/unify0` frontend repo exists only because production's frontend owner is separate; the root `vercel.json` builds `apps/web` from this repo directly). Render → New Blueprint from your fork (`render.yaml`, root directory `notes-engine`, your Step-1 env values, `CORS_ORIGIN` = your Vercel URL); Vercel → import your fork (`SUPABASE_URL`/`SUPABASE_PUBLISHABLE_KEY`, `API_URL` = your Render URL, `USE_BACKEND=1`), then redeploy. Free tiers sleep when idle; expect a slow first hit.

## Day-to-day workflow

- **Branches:** work on a branch (`feat/...` as in `feat/redesign-phase1-foundation`) and merge to `main` by pull request. Remember §1 above: merging to `main` ships the backend and migrates the production database, so a migration PR deserves the same care as a production release.
- **Commits and version:** SemVer. Bump `version` in the root, `apps/web`, and `notes-engine` `package.json` files plus `APP_VERSION` in `apps/web/src/lib/version.ts` together, add a `CHANGELOG.md` entry, and carry the version in the commit message (e.g. `feat: v2.51.0 …`). Details in `README.md`, "Versioning".
- **Checks that exist:** `npm run build` in `apps/web` (type-check + Vite build) and in `notes-engine` (`tsc`); `npm run test:paging` for the paging helpers; `npm run test:render` for note rendering. There is no general unit-test suite in the repo yet, and the Puppeteer browser suites are not committed (`apps/web/README.md`, "Browser tests"; `docs/PRODUCTION-READINESS.md`). The malware scanner (`scripts/malware-scan.mjs`) runs in CI on every push/PR, at the start of the Vercel build, and inside the frontend sync — a red or refused sync means stop and clean the tree, never bypass it.
- **Conventions that bite:** the 1,000-row rule and paging helpers (`notes-engine/README.md`, `docs/SCALABILITY.md`), the email budget/priority model (`notes-engine/src/lib/email*.ts`), protected UI conventions in `apps/web/README.md` ("Conventions"), and feature switches in `apps/web/src/lib/features.ts` rather than deleting held features.
- **Frontend sync (deploying web changes):** merging to `main` does not update the live site. Someone with write access to `knight-dev01/unify0` runs `powershell -ExecutionPolicy Bypass -File scripts/Sync-Frontend.ps1`, which copies only `apps/web`, `api/`, `vercel.json`, `.gitignore` and `README.md` (plus the scanner) to the mirror Vercel builds from — backend, `supabase/`, `render.yaml`, `SETUP.md` and this file never leave the fork. If that is not you, open an issue or PR note saying the change needs a frontend sync. Never merge `DIBBLS/Unify` back into this repo. The `sync-frontend` GitHub workflow that would automate this is paused (it once pushed a stale tree and deleted live files); the script is canonical until that is diagnosed.
- **Verifying a deploy:** `GET <api>/healthz` → `{"ok":true,...}` (expect a 30–60s cold start on Render's free tier), and the web build id at `<web>/version.json` should change. Full runbook: `docs/OPERATIONS.md`.

## Owner checklist: onboarding a collaborator

In order — GitHub first, then only the services their task actually needs:

1. **GitHub:** invite as collaborator (Write suffices; Admin is reserved for people who must manage secrets/settings). Confirm they enable 2FA. In Settings → Branches, protect `main` (require PR + the Malware scan check before merge) — this is the one control that stands between a collaborator and an accidental/silent production deploy, and it can only be set in the GitHub UI, not in this repo.
2. **Decide the local tier** (above) and hand over only what it needs: Tier A and B need nothing from you; Tier C is a self-serve replica under their own accounts (send them that recipe) — production values are never handed over for it.
3. **Production access, only if the task requires it**, one named human account each — never share the owner's login: Render workspace, Supabase project (`xouxvmprrosstzlitcsp`) membership, Vercel project, `knight-dev01/unify0` write (needed to run the frontend sync), Brevo, Sentry, WhatsApp/Meta, Google Cloud OAuth. Hand secrets over out-of-band (password manager share), never through git, issues, or chat logs.
4. **App-level access separately:** an in-app admin/contributor role is granted in the Admin hub (or `ADMIN_EMAILS` bootstrap), independent of all of the above. Downgrade/remove it when the task ends.

## Owner checklist: offboarding / rotation

When a collaborator leaves (or a secret may have been shared):

1. Remove them as a GitHub collaborator; review open branches/PRs they authored; remove any app-level admin role and any `ADMIN_EMAILS` entry.
2. Revoke per-service invites granted above: Render, Supabase, Vercel, `knight-dev01/unify0`, Brevo, Sentry, Meta, Google Cloud.
3. Rotate every secret they ever held or could have seen, in the owning dashboard, then update Render/Vercel env: `SUPABASE_SECRET_KEY`, DB password (reset in Supabase → Database, then update both `DATABASE_URL` and `DIRECT_URL` in Render), `BREVO_API_KEY` and the Brevo SMTP key, `GEMINI_API_KEY`/`ANTHROPIC_API_KEY`, `VAPID_PRIVATE_KEY` (regenerate the pair and update the web fallback/`VITE_VAPID_PUBLIC_KEY`), `ATTENDANCE_SECRET`, `SENTRY_DSN`, `WHATSAPP_TOKEN`, and the GitHub `UPSTREAM_TOKEN` PAT.
4. If `supabase/test-users.sql` was ever shared or committed anywhere, delete those accounts and change the shared password; confirm `SEED_TEST_USERS` is unset on Render.

## Map

| Need | Go to |
|---|---|
| How the pieces fit, roles, quick start | `README.md` |
| First-time production setup (Supabase/Render/Vercel), every env var | `SETUP.md` |
| Deploys, alerts, backups, privacy, runbook | `docs/OPERATIONS.md` |
| Frontend structure and UI conventions | `apps/web/README.md` |
| API structure, limits, the 1,000-row rule | `notes-engine/README.md`, `docs/SCALABILITY.md` |
| Production readiness / launch punch list | `docs/PRODUCTION-READINESS.md` |
