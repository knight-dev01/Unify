# Standing rules for working on Unify Learn (knight-dev01/Unify)

Follow these rules on every task in this repo. If a request conflicts with them, stop and ask instead of working around them.

## 1. Branches and pull requests
- Work on the branch `feature/studio-mix` (or a short-lived branch cut from it). Before starting, run `git pull` so you're on the latest version.
- Never push to `main`. Every change reaches `main` through a pull request from `feature/studio-mix`, and only the owner merges it.
- Never force-push (`git push --force` / `--force-with-lease`), never delete remote branches, and never rewrite history that is already pushed (no rebase or amend of pushed commits).
- Commit under your own name and email only. Never set `user.name` / `user.email` to someone else, and never fake commit dates.
- Keep each PR to one topic. In the PR description, say what changed, how you tested it, and whether it includes a database migration.

## 2. What merging means (be careful)
- Merging to `main` deploys the API on Render and runs `prisma migrate deploy` on the PRODUCTION database. Treat any migration as a production release:
  - Additive only (new tables or columns, nullable or with defaults).
  - No drops, no renames, and no destructive data changes without the owner's explicit OK.
  - Number migrations after the latest one in `notes-engine/prisma/migrations/`.
- The live website does NOT update on merge. It updates only when `scripts/Sync-Frontend.ps1` is run afterwards, which pushes the frontend to `knight-dev01/unify0` (Vercel then deploys production).
  - An assistant may run `scripts/Sync-Frontend.ps1` **only** when the owner explicitly instructs it in the current conversation (e.g. "run the sync script" right after a merge), and only from a clean, up-to-date `main` checkout (`git checkout main && git pull`) so the synced frontend is exactly what merged.
  - Let the script's own malware scans run before and after the copy. If either fails, stop, push nothing, and tell the owner. Never bypass or edit the script to work around a failure (§3).
  - Never push to `knight-dev01/unify0` or open PRs on it by any other means, and never merge `knight-dev01/unify0` back into this repo. The sync is one-way, through the script only.
  - After a run, verify and report: the pushed commit on `knight-dev01/unify0`, and that `https://unifylearn.app/version.json` shows a new build id.

## 3. Security (non-negotiable)
- Never commit secrets: no `.env` files, API keys, tokens, passwords, database URLs, or logs that contain them. Use the `*.env.example` files for placeholders.
- Never add a file named `init` (or `init.js`, etc.) anywhere, and never add `node init` or any other unexplained command to `package.json` scripts. A past attack hid a payload this way.
- Before every push, run `node scripts/malware-scan.mjs .` and only push if it passes. If it fails, stop and tell the owner; do not bypass it.
- Do not edit or disable these:
  - `.github/workflows/*` (malware scan, keep-alive, sync)
  - `scripts/malware-scan.mjs`
  - `scripts/Sync-Frontend.ps1`
  - `render.yaml`
  - `vercel.json`
- Do not run scripts or install packages from unknown sources. Before adding a new npm dependency, explain why it's needed in the PR.

## 4. Versioning (every shippable change)
- Use SemVer: a new feature bumps the minor version, a fix or style change bumps the patch version.
- Bump all four together:
  - root `package.json`
  - `apps/web/package.json`
  - `notes-engine/package.json`
  - `APP_VERSION` in `apps/web/src/lib/version.ts`
- Add a `CHANGELOG.md` entry (Keep a Changelog style) and put the version in the commit message, e.g. `feat: v2.53.0 short description`.
- Before bumping, check the current version on `main`, because the owner may have shipped in between.

## 5. Checks before opening a PR
- `cd apps/web && npx tsc --noEmit && npm run build`, which must pass.
- `cd notes-engine && npx tsc --noEmit`, which must pass if you touched the backend.
- `node scripts/malware-scan.mjs .`, which must pass.
- Remove any temporary preview or test files you created.

## 6. Product and design conventions
- Keep the existing look. Use the Nunito font (`--fd` / `--fb`) and the `--u-*` colour tokens, never hard-coded colours. Every screen must work in dark mode (`[data-theme="dark"]`).
- Design changes stay conservative. When a design file conflicts with what's already built, ask the owner before changing it.
- In UI text, never write a bare "Unify"; the product is "Unify Learn". Never hard-code counts such as "10 questions" or "3 sections"; derive them from the data.
- Hide unfinished features with `apps/web/src/lib/features.ts`; don't delete them.
- Follow the API's 1,000-row paging rule and the helpers described in `notes-engine/README.md` and `docs/SCALABILITY.md`.
- Read `COLLAB.md`, and check `docs/` for new design reviews before building a screen.

## 7. When in doubt
Stop and ask the owner. Asking first is always cheaper than undoing something pushed to `main` or the production database.
