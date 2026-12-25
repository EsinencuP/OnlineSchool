# Planned functions and missing data

Order of work and statuses live in the [Master Development Plan](../release/MASTER_DEVELOPMENT_PLAN.md). This file keeps
what is designed but not built and the numbers that still have no API source. How the cabinets look and work now is
described in the [project skill](../../.claude/skills/education-crm-design/SKILL.md).

## Planned functions

Design only, nothing is built. Each stage starts after the owner's separate word.

| Feature                                           | Stage                 | Scope                                                                                                                      | Depends on                                                              | Schema change                                                              |
| ------------------------------------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| [2K Education Passport](../education-passport.md) | 1. Minimal version    | Read-only student section made of confirmed lessons, skills, goals, checkpoints and published reports; existing PDF export | Owner questions 1–2                                                     | None                                                                       |
| 2K Education Passport                             | 2. Extension          | Past subjects, completed Future Skills courses, project gallery, branded passport PDF                                      | Subject categories, groups and courses; owner questions 3, 5, 6         | One field on homework assignments; course model belongs to the groups work |
| 2K Education Passport                             | 3. Certificates       | Issue, history, PDF, revocation                                                                                            | Approved criteria, wording and retention; owner questions 3, 4, 7–9, 11 | One new table                                                              |
| 2K Education Passport                             | 4. Authenticity check | Public check by number or QR                                                                                               | Stage 3; owner questions 9–10                                           | None expected                                                              |

## Numbers without a source

The cabinets do not show them. A screen appears after the endpoint.

| Need                                                                    | Why                                                                                              | Proposed endpoint                                       |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------- |
| Received and disputed commission, debt of a teacher                     | Rules name four figures: accrued, disputed, transferred, debt. Only the first exists             | records of transfers next to `GET /director/commission` |
| Commission of the academy in one request                                | Now one request per teacher                                                                      | `GET /director/commission/summary?month`                |
| Teachers whose papers wait for a decision                               | Now one request per teacher                                                                      | filter in `GET /director/staff`                         |
| Lead conversion with the size of the cohort, per manager and per source | 0 % and "nobody applied" look the same now                                                       | `GET /director/analytics/leads`                         |
| Pupil retention and churn                                               | Growth                                                                                           | `GET /director/analytics/retention`                     |
| Load of a teacher against free hours                                    | A percentage needs a real denominator                                                            | `availableHours7d` in the staff metrics                 |
| Leads by day                                                            | Trend for the manager                                                                            | `ManagerDashboardDto.leads.daily`                       |
| Plans                                                                   | "Fact against plan"                                                                              | a model of targets                                      |
| Address of a file that a pupil has sent                                 | The pupil cannot open their own file                                                             | download address in the homework answer                 |
| Pupil and subject of a lesson in `ManagerLessonDto`                     | Names come from another request now                                                              | two fields                                              |
| Day and teacher of the lesson in a dispute task                         | The window looks them up in the schedule of the last 30 days                                     | two fields in `TaskDisputePayloadDto`                   |
| Phone in the list of families to call                                   | Numbers are hidden in lists on purpose, so each one is a separate request                        | owner decides, then a field in the list                 |
| Similar transfers of a receipt                                          | The server gives only their number, the window finds those it is allowed to see                  | identifiers in `FamilyReceiptDto.similar`               |
| Missed lesson in the journal of a teacher                               | The list says "cancelled", only the lesson itself knows that the pupil did not come              | one flag in the journal item                            |
| Contact of the manager for a teacher                                    | "Write to the manager" has no number or address                                                  | contacts in `GET /teacher/me`                           |
| Deadline of a review or a report                                        | The rules mention a deadline (9.19) without a number, so the screen shows only how long it waits | number from the owner, then a field                     |
| Education passport                                                      | «Какой путь я уже прошёл?»                                                                       | `GET /student/passport`                                 |

## Functions a screen lacks in the API

The director can approve a change of the schedule outside the rules but cannot decline it: there is no such endpoint, the
window says to tell the manager. The request stays in the queue until the lesson changes.

The same holds for a request to give back a charged lesson (`DISPUTE`): it can be approved, there is no refusal.

A teacher sees that a request about a lesson was considered, not whether it was granted: `TeacherScheduleRequestDto` has
only `PENDING` and `RESOLVED`. The screen says "Рассмотрена" and the schedule shows the result.

The manager can replace the phone, mail, parent or grade of a request but cannot empty them: the server refuses an empty
value. The form says so. The card of a pupil allows it.

## Functions of the API without a screen

The Google Meet inventory, consent withdrawals and the refund list of the former ledger. Requests `TEMPORARY_ACCESS` and
refund requests of a manager have no approved flow under the present rules: the owner decides whether they stay.
