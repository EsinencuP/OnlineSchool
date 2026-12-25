# Business rules

@AGENTS.md

# Working agreement

The general working agreement is in the owner's global `~/.claude/CLAUDE.md`. This project adds:

- The current owner request is the acceptance contract; there is no TASK.md or HANDOFF.md here.
- This overrides the global rule on integration/build checks: per task, run only focused checks of what changed (the relevant tests, types, lint of touched files). Full suites, integration/build runs and waiting for CI are a separate task, required before a merge into `main`. State in the report what was not run.

# Frontend

- Any change in `apps/manager-web` that a person can see follows the project skill `.claude/skills/education-crm-design`: the visual language, shared components, data rules and checks live there and only there. General UI skills (`webdev-*`, `frontend-design`) help where it is silent.
- Never show a number without an API source or a documented formula (`references/metrics.md` of the skill). Wishes for new numbers go to `docs/design/implementation-plan.md`.

# Technical decisions

Architecture, components and the look may be reconsidered with evidence. Approved business requirements, money formulas, permissions and security may not: they change only by the owner's word.
