# Business rules

@AGENTS.md

# Working agreement

The general working agreement is in the owner's global `~/.claude/CLAUDE.md`. This project adds:

- The current owner request is the acceptance contract; there is no TASK.md or HANDOFF.md here.
- This overrides the global rule on integration/build checks: per task, run only focused checks of what changed (the relevant tests, types, lint of touched files). Full suites, integration/build runs and waiting for CI are a separate task, required before a merge into `main`. State in the report what was not run.

# Frontend design rules

- Any meaningful change in `apps/manager-web` (screens, navigation, dashboards, KPIs, charts, tables, filters, forms, schedule, role cabinets) must follow the project skill `.claude/skills/education-crm-design` (load its SKILL.md, then only the references you need). It sets the decision order: security/business logic → data truth → role task → completeness → IA → interaction cost → hierarchy → aesthetics. It takes precedence over the general UI skills (`webdev-*`, `frontend-design`); use those only where it is silent.
- Specialised project skills (`dashboard-design`, `ui-ux-pro-max`, `navigation-ux`, `data-table-ux`, `filtering-ux`, `sorting-ux`, `dashboard-dataviz`, `search-and-content-ux`, `web-forms-ux`, `data-visualization`, `validate-data`) are loaded only for their concern; sources and commits are in `.claude/skills/SOURCES.md`.
- Never show a metric without an API source or documented derivation; missing analytics go to the backlog in `docs/design/implementation-plan.md`.
