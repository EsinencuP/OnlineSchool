# Tests

| Command                    | What it runs                                                       | Needs                                  |
| -------------------------- | ------------------------------------------------------------------ | -------------------------------------- |
| `pnpm test`                | `tests/unit` (Jest) and the unit suites of every package           | a build                                |
| `pnpm test:integration:ci` | every suite that needs PostgreSQL 18, each in its own new database | a local PostgreSQL 18                  |
| `pnpm e2e`                 | four roles work in a real Chrome on a disposable academy           | `pnpm -r build`, PostgreSQL 18, Chrome |
| `pnpm run verify`          | format, lint, types and `pnpm test`                                | a build                                |

## Integration suites

```powershell
$env:CI = 'true'
$env:DATABASE_URL_CI = 'postgresql://postgres@127.0.0.1:5432/postgres'
$env:DATABASE_URL_TEST = 'postgresql://postgres@127.0.0.1:5432/online_school_test_template_ci'
pnpm test:integration:ci
```

The runner accepts only a loopback server. It creates a migrated template, copies it once per suite and
runs up to four suites side by side. It never drops a database. To run some suites only, list them:
`$env:CI_INTEGRATION_SUITES = 'finance,races'`.

`tests/concurrent` holds the race tests: simultaneous booking, payment allocation and use of the last lesson.

## Browser stand

```powershell
$env:DATABASE_URL_CI = 'postgresql://postgres@127.0.0.1:5432/postgres'
pnpm -r build
pnpm e2e
```

The stand accepts only a loopback server and creates its own database `online_school_test_stand_…`. People are
synthetic, their password lives as long as the stand, keys are made by a software authenticator. Set
`E2E_SHOTS` to a folder to keep pictures of every step. `pnpm stand` leaves the academy running for work
on the screens.

## Dates

A test must pass on any day. Take "now" from the clock and derive other dates from it, or freeze the
clock inside the test. CI also runs every Monday, so a fixture that expires turns red within a week.
