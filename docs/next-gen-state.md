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
- [ ] foundation: styles, shared components, shell, synthetic API
- [ ] student, teacher
- [ ] manager, director
- [ ] two review rounds
- [ ] agent documentation
- [ ] full regression, comparison, report

## Contradictions found (no business rule invented)

- README: "the code still works by the previous money model", while API and working screens already follow Independent First.
- Demo cabinets of teacher and director show payouts to teachers; the approved model has a commission owed by the teacher.
- Demo goals show a percentage; the API has only "achieved / not achieved", there is no source for a percentage.
- `docs/release/UI_UX_COMPLETION_PLAN.md` calls the look of three cabinets approved and frozen; the owner's reset brief overrides it.
