# Work state: Independent Product & Engineering Reset 2.0

Temporary register for the branch `next-gen/reset-2`. The final result lives in
`2K_ACADEMY_NEXT_GENERATION_REPORT.md`; this file is removed when the branch is merged.

## Where things are

- BEFORE point: commit `efb30fb` (owner's uncommitted work copied from the main checkout, which stays untouched).
- Disposable PostgreSQL for the stand: `postgresql://postgres@127.0.0.1:55432/postgres`.
- Baseline measurements: section "Baseline" of the report.

## Decisions

1. One set of screens. `src/app/<role>` talks to the API through `useData` / `useCommand`; the demo build is the
   same application with an in-browser synthetic API (`src/demo`). The old in-memory cabinets
   (`src/{student,teacher,manager,director}`, `RolePicker`, `shared/store`, `DemoTools`) are removed after porting.
2. No API, permission, tariff or money-formula changes. A screen shows only what an endpoint returns.
3. Styles are cascade layers in `src/styles/*`; cabinet-specific rules live next to the cabinet.
4. Navigation: sidebar on desktop, icon rail on tablet, bottom tabs on a phone; search and notifications belong to
   the navigation, so a page starts with its own heading.
5. Fonts are self-hosted: no request to Google from a child's browser.

## Progress

- [x] study, isolation, baseline
- [x] foundation: styles, shared components, shell, synthetic API
- [x] student, manager, teacher, director cabinets; own photos at three widths, commands walked through in the demo
- [x] agent documentation: one project skill instead of twelve, metrics with sources, plan without history
- [x] first review round (blind before/after, critique) and the code review, findings fixed
- [x] second visual review of the fixed version, findings fixed; the month view of the manager restored
- [x] full regression with e2e on the real API, comparison of scenarios, the report
- [x] publication of the demo build on Vercel, 2026-12-26: https://project-7ka0c.vercel.app

## Publication on Vercel (the owner's request of 2026-12-25)

The owner wants to click through the final version of THIS branch on Vercel; `main` and the working site stay as they are.

- Not through the root `vercel.json` or the existing project `onlineschool`: `infra/vercel/build.mjs` stops for any branch
  except `main`, and a build of `main` migrates the working database. Do not weaken this check.
- Publish the demo build: a separate project with the root directory `apps/manager-web` (its own `vercel.json`,
  `vite build --mode demo`, output `dist-demo`). Synthetic data only, no database, no secrets, all four cabinets.
- The project is `2k-academy-next`: Node 24.x (a new project gets 26 and the install refuses it), production branch
  `next-gen/reset-2`, only that branch is built, comments in pull requests are off. A push of the branch updates the demo.
- The Vercel connector of Claude may read this account but not create projects; the project was made in the dashboard.
  The Vercel CLI of this computer belongs to another account: do not publish with it.
- The repository is public: every push needs the owner's permission.

## Contradictions found (no business rule invented)

- README said "the code still works by the previous money model"; cabinets, receipts, contracts and commission already follow Independent First. Corrected; the leftovers of the former model in the API are named there.
- Demo cabinets of teacher and director show payouts to teachers; the approved model has a commission owed by the teacher.
- Demo goals show a percentage; the API has only "achieved / not achieved", there is no source for a percentage.
- `docs/release/UI_UX_COMPLETION_PLAN.md` calls the look of three cabinets approved and frozen; the owner's reset brief overrides it.
- Files sent by a pupil have no download address for the pupil in the API.
- `payment` / `distribution` decisions, payroll and payouts in the director and teacher API belong to the former money model; no screen shows them.
- `POST /manager/requests` with `TEMPORARY_ACCESS` has no basis in current rules (a half payment replaced it); a refund request has no approved flow under "the teacher refunds". No screen; the owner decides.
- The pupil card `balance` and `recentPayments` and the dashboard `pendingPayments` come from the old ledger; screens use family receipts instead.
- `ManagerLessonDto` has no pupil name and no subject; names come from `/manager/options`, the subject is shown only for a trial.
- The API has no received commission, disputed commission or debt, though the rules name four figures (accrued, disputed, transferred, debt).
- Commission is served per teacher only; the total of the academy is a sum of requests.
- No list of teachers whose papers wait for a decision: it takes one request per teacher.
- `GET /director/refunds` has no names and counts from the old ledger; the Meet inventory and consent withdrawals have no screen.
