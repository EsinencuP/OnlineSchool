---
name: education-crm-design
description: Design and frontend rules of the 2K Academy cabinets (student, teacher, manager, director). Use for any change in apps/manager-web that a person can see - screens, navigation, forms, tables, charts, texts, styles - and for new screens. Holds the visual language, the shared components, the data rules and the checks.
---

# Cabinets of 2K Academy

Code: `apps/manager-web` (Vite, React 18, plain CSS in cascade layers, lucide icons). How data, commands and the demo
work: [README of the package](../../../apps/manager-web/README.md). Which number comes from where:
[metrics](references/metrics.md).

What is fixed and what is not. Business rules, permissions and money formulas belong to the owner (`AGENTS.md`). The
owner's taste is fixed too: bright coloured blocks, large interface, exact numbers, interactive charts, the mascot and
the navy and yellow identity. Everything else below is a working decision: change it when a screen proves it wrong, and
change this file in the same commit.

## When rules collide

Security and permissions → true data → the job of the role → nothing useful lost → clear structure → fewer steps →
beauty.

## What each role came for

| Role                           | Accent | First screen answers                                                               | Never show                                 |
| ------------------------------ | ------ | ---------------------------------------------------------------------------------- | ------------------------------------------ |
| Student, a child or a teenager | blue   | next lesson and how to join, homework to do, what I learn now                      | money of the teacher, administration       |
| Teacher                        | teal   | next lesson and what to know before it, what waits for me: results, works, reports | other teachers, the finance of the academy |
| Manager                        | yellow | what to do now, in order of deadline                                               | commission, periods, staff                 |
| Director                       | violet | who waits for my decision, how the month goes, what is broken                      | routine of managers unless opened          |

A page starts with its heading and answers one question; write the question in a comment above the component. The home
page is a queue of work with a few numbers beside it, not a collection of every metric.

## Visual language

- `styles/tokens.css` is the only place with raw colours, sizes and radii. Layers: tokens, base, layout, components,
  cabinet, utilities. Rules of one cabinet live next to it (`app/<role>/<role>.css`) in the layer `cabinet`.
- Paper background, floating navy sidebar, flat white cards. Colour comes in whole blocks: `.tile.tone-*` with navy text.
  Quiet backgrounds use the `-tint` tokens with their `-ink`.
- Unbounded for the page heading and big numbers only, Onest for everything else. Both are self-hosted: no request to
  other servers from a child's browser.
- One dark button on a screen, the main action. The rest are ghost buttons or links.
- The mascot appears in empty states and in the student cabinet, not as decoration of working tables.
- No capital labels above headings, no middle dots between facts, no arrows in button texts, no em dashes in interface
  texts, no gradients and shadows as decoration.

## Components: take these before writing new ones

| Need                                                | Use                                                                                              |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Heading, search, facts, section, steps of a process | `PageHead`, `SearchField`, `Facts`, `Section`, `StartSteps` in `app/parts.tsx`                   |
| A record or a form over the page                    | `Panel` (window), `variant="modal"` for one short question; on a phone both come from the bottom |
| A command behind a button                           | `Act` in `app/form.tsx`; a command that replaces data passes `version`                           |
| States of loaded data                               | `Ready` in `app/state.tsx`, `Empty` in `shared/ui.tsx`                                           |
| Number with context and a link                      | `KpiCard`                                                                                        |
| Categories, parts of a whole, series                | `HBarList`, `ShareBar`, `Chart` (hover, arrow keys, hidden table for screen readers)             |
| 2 to 5 exclusive options                            | `Segmented`                                                                                      |
| Table                                               | `table.data.cards`: sortable `SortTh`, turns into cards on a phone                               |
| Week, month                                         | `WeekGrid`, `MonthGrid`, `MiniCalendar`                                                          |
| Status                                              | `Badge` with an icon or a word, never colour alone                                               |

Navigation: the sidebar up to 1180 px becomes an icon rail, up to 760 px four bottom tabs and «Ещё». A count in the
navigation means "waits for you", never a total. Filters, period, tab and the opened record live in the address
(`useUrl`), so a link and the Back button work. A moved page keeps a redirect with its query.

## Data

- A number is shown only if an endpoint returns it or its formula is in `references/metrics.md`. No source: «—» or
  «Нет данных», never 0 and never an example. A wish for a new number goes to `docs/design/implementation-plan.md`.
- The same fact looks the same everywhere: one component, one word, one colour.
- A chart answers a question that is written in its heading. Bars start at zero. A snapshot of stages is not a funnel.
- Money is a decimal string; add it in whole bani (`app/commission.tsx`). Days and hours are of `Europe/Chisinau`
  (`shared/format.ts`).
- A form sends the version of the record that the person saw when it opened, a consent is valid only for the list that
  was shown.
- Endpoints of payments to the academy, payroll and payouts belong to the former model of money. No screen uses them.

## Words

Russian now, Romanian later: texts may grow by a third, so nothing depends on the length of a word. Plain verbs, sentence
case, the button and the message about its result use the same word. An error says what happened and what to do. Use
`plural()` for counts. Children read short sentences without school bureaucracy.

## Before saying it is done

1. Types, lint of the changed files, tests: `pnpm --filter @online-school/manager-web typecheck` and `test`.
2. Open the page in the demo (`cabinets-web` in `.claude/launch.json`) at 1440, 834 and 390 px: nothing cut, no sideways
   scroll, targets of 24 px and more, text of 12 px and more.
3. Walk through the changed command, its refusal, the empty and the loading state.
4. Keyboard: Tab order, Enter opens a row, Esc closes a window and the focus returns.
5. The demo answers like the API: `src/demo/*.test.ts` checks shapes and refusal codes against the contract.
