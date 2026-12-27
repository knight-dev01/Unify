# Scalability review (v2.30.0, updated v2.60.0)

How each part of the API grows with the number of students (S), courses (C) and notes (N), using DSA basics: count the database round trips per request, look for work done per row (loops with a query inside), whole-table reads, and lookups with no index.

## The rule that matters most here

**Supabase returns at most 1,000 rows per request**, whatever `.limit()` asks for. Code that writes `.limit(5000)` and expects everything gets the first 1,000 and silently drops the rest. Use `lib/paging.ts`:

| Helper | Use it for |
|---|---|
| `pageAll(build)` | Every row of a query. `build(from, to)` must add a stable `.order()` and `.range(from, to)`. |
| `inChunks(ids, build)` | A long `.in()` list: 200 ids per request, each request paged. |
| `takersOf(courses)` | Everyone taking these courses (any spelling of the code). |
| `repsAmong(ids)` | The class reps among these users. |

`scripts/test_paging.ts` (`npm run test:paging`) checks the helpers against a fake table capped at 1,000 rows. The number of requests grows in a straight line: 10,000 rows take 11 requests.

## Fixed in v2.30.0

| Module | Problem | Effect before | Now |
|---|---|---|---|
| Push (`lib/push.ts`) | Subscriptions read for at most 2,000 users in one request | Past about 1,000 devices, the rest got no push | Chunks of 200 users, paged |
| Announcements (`pushAnnounce`, admin announce) | `profiles` read with `.limit(5000)` | Past 1,000 users, no bell or push for the rest | Paged |
| Personal reminders (`lib/reminders.ts`) | `push_subscriptions` read once; xp events per 300 people in one request | Past 1,000 devices, nobody else got reminders; busy days counted people as "not studied" | Paged and chunked |
| Class rep confirm reminders (`confirmTick`, every minute) | One query per rule, per class and per rep | Round trips grew as courses × classes × reps | A fixed handful of queries, one upsert for all claims |
| Live wire, online class, slot changes, lecturer claims | "Everyone taking this course" read with `.limit(2000–5000)`; `.in()` with every taker in one URL | Big shared courses cut off at 1,000 | `takersOf` / `repsAmong` |
| Course lists, search, studio, contributor stats (`v1.ts`) | `weeks`, `course_levels` and `topic_notes` read whole on every request | Later courses lost their week counts past 1,000 rows; every request read the whole catalogue | Paged, cached 60 s (`lib/catalog.ts`), cleared on note and course writes |
| XP and streaks (v2.59.0: `/stats`, `/ping`, `/learn/activity`, topic complete, admin overview) | Totals added up from the newest 120–200 rows, or capped at 1,000 | Active students saw too little XP, missed badges and saw different streaks on different screens | Counted in the database (`xp_summary`, migration 0070, `lib/xpSummary.ts`) |
| Stats screens (v2.60.0): lecturer report, week status, attendance per student, most-missed, dean/HOD report, class rep contributors, game scores, course roster, progress summary, revision, attendance history, class lists, course catalogue reads | `.limit(500–50000)` or one request per chunk of 300 ids | Past 1,000 rows the numbers came out too low (or a list was cut) | `pageAll` / `inChunks` everywhere; admin growth charts counted in the database (`admin_trends`, migration 0071) |
| Indexes (migration 0055) | No index for lookups by course (`enrollments`, `topic_progress`, `quiz_attempts`), by attendance session, or by department + level | Each lookup read the whole table: O(n) per request | Indexed: O(log n) |

## Still to do

| Module | Where | What |
|---|---|---|
| Seeding | `lib/seed.ts` | Queries in loops; admin-only and run rarely |

When you add a query that must see every row, use `pageAll` or `inChunks` with a stable `.order()` (a unique column last, such as `id`). A single request with `.limit(n)` above 1,000 is always a bug. Paging sorted only by a column that repeats (a name, a date) can skip or repeat rows at page edges, so add `id` as the last sort.

## Load testing

`scripts/loadtest/` runs the real API against a fake Supabase (see its README). The fake returns empty results, so it measures the API process and auth caching, not how queries grow with data. To test data growth, seed 100, 1,000 and 10,000 students into a **separate** Supabase project (never production) and time the hot endpoints at each size. If doubling the data roughly doubles the time or less, that's fine. If the time jumps by much more, look for a query inside a loop.
