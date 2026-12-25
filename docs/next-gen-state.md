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
- [x] student (exemplar), manager; own accessibility and size checks
- [ ] teacher: screens and demo written by an agent and committed, NOT accepted yet. The agent was stopped (usage limit)
      while it worked on the review notes below; there is no final report from it
- [ ] director: demo server and its tests are ready (`demo/{director,staff,commission}.ts`), the screens are still the old ones
- [ ] two review rounds
- [ ] agent documentation
- [ ] full regression, comparison, report

## Next steps

Teacher, check before accepting: journal badge under the name and pages of 15-20 rows; commission lessons folded to 10;
solid fill of past lessons in the schedule; the space before a comma in the hero; overlapping avatars and a control under
24 px in materials; a legend for skill numbers in "Перед уроком"; what "До разбора" squares mean; no search on the pupils
page. Then photos at three widths, the accessibility check, and `demo/teacher.ts` should take the commission from
`demo/commission.ts` (its own copy knows nothing about the director's corrections).

Director, screens to write (`src/app/director`, logic of the present ones is right, layout is old):

- Navigation: Обзор, Решения (count), Команда, Финансы, Настройки, Работа системы. `/director/tasks` and
  `/director/payments` redirect and keep the query (`Payments` links to `/${role}/payments?view=...`).
- Обзор: one queue "Ждут вашего решения" (decisions, escalations, disputed lessons, receipts with `directorRequired`,
  candidates with three passed steps, stopped jobs), oldest first; managers of the day; tiles for commission, pupils,
  lessons of 7 days, requests; commission of the month against the previous one by day; commission by teacher.
- Решения: the same queue with filters and a window per kind (facts, consequence, action). There is no command to decline
  a schedule exception or a dispute. `PAYMENT`, `DISTRIBUTION`, `TEMPORARY_ACCESS` only as one honest line when not zero.
- Финансы: Комиссия (month, teachers, lines, corrections, points), Оплаты (shared `Payments`), Периоды (blockers,
  disputes, closing). Say plainly that received commission and debt are not recorded by the platform.
- Команда, Настройки, Работа системы: keep every function and the labels used by `tests/e2e`; the heading "Главная" that
  the scenario waits for becomes "Обзор".
- Add Russian texts for `PERIOD_*`, `LESSON_DISPUTE_*`, `DOCUMENTED_LESSON_START_REQUIRED`, `INVALID_ACTUAL_INTERVAL`,
  `REQUEST_NOT_PENDING`, `ESCALATION_CLOSED` to `src/api/error-messages.ts`: they show a general text now.

After that: two rounds of fresh reviewers, agent documentation, full regression with e2e on the real API, comparison of
scenarios, the rest of the report. Accessibility was not measured again after the fixes of `d736ac0`.

## Publication on Vercel (the owner's request of 2026-12-25)

The owner wants to click through the final version of THIS branch on Vercel; `main` and the working site stay as they are.
Do it last, after the regression.

- Not through the root `vercel.json` or the existing project `onlineschool`: `infra/vercel/build.mjs` stops for any branch
  except `main`, and a build of `main` migrates the working database. Do not weaken this check.
- Publish the demo build: a separate project with the root directory `apps/manager-web` (its own `vercel.json`,
  `vite build --mode demo`, output `dist-demo`). Synthetic data only, no database, no secrets, all four cabinets.
- Still to find out: whether such a demo project already exists. The search by repository without a team id returned
  nothing; repeat it with the team id from `.vercel/project.json` of the main checkout.
- The repository is public and this branch is not pushed. Before a push look through `efb30fb` (the owner's uncommitted
  work) for anything private, or upload the files without a push.
- After publishing open the link without a sign-in and walk through the four cabinets.

## Contradictions found (no business rule invented)

- README: "the code still works by the previous money model", while API and working screens already follow Independent First.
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
