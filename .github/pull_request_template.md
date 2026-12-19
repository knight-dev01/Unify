## What changed

<!-- One or two sentences. Link the issue if there is one. -->

## Releases to production

Merging to `main` auto-deploys the API on Render and runs production
Prisma migrations. Frontend changes additionally need a frontend sync
(`scripts/Sync-Frontend.ps1` to `knight-dev01/unify0`) before they go live.
See `COLLAB.md`.

## Checklist

- [ ] Version bumped in all four places (root, `apps/web`, `notes-engine`
      `package.json`, `APP_VERSION`) with a `CHANGELOG.md` entry
- [ ] Commit message carries the version (e.g. `feat: v2.51.0 …`)
- [ ] No secrets, `.env` files, or `supabase/test-users.sql` in the diff
- [ ] Malware scan green (CI `malware-scan` check)
- [ ] `npm run build` passes in every touched app (`apps/web`, `notes-engine`)
- [ ] Schema changes are new Prisma migrations only (migrations are immutable)
- [ ] Frontend change flagged for a sync, or synced if you have `knight-dev01/unify0` write
