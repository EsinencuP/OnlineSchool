# Where each number comes from

Names of endpoints are from `packages/api-contracts/openapi/openapi.json`. "Sum" and "count" are made in the browser from
the listed answer. A number that is not here has no source yet.

## Manager

| On the screen                | Source                   | Formula                                                                                                          |
| ---------------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Дела на сегодня              | `GET /manager/tasks`     | open tasks with the deadline today or earlier; the flag counts the overdue ones                                  |
| Новые заявки, пришло сегодня | `GET /manager/dashboard` | `leads.countsByStage.NEW`, `leads.createdToday`                                                                  |
| Проверить оплату             | `GET /family-receipts`   | `total` of receipts that wait for a check                                                                        |
| Уроки сегодня                | `GET /manager/schedule`  | lessons of the school day without the cancelled ones; the flag counts lessons without a link                     |
| Заявки по этапам             | dashboard                | snapshot of `countsByStage`, not a funnel                                                                        |
| Стали учениками за 30 дней   | dashboard                | `conversion30dBp` / 100; the server sends 0 also when nobody applied, so 0 is said in words, not as a percentage |

## Teacher

| On the screen                                      | Source                                        | Formula                                                                                                                                                                                                                                                     |
| -------------------------------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Внести результат, проверить работы, подвести итоги | journal, homework, checkpoints of the teacher | count of records that wait                                                                                                                                                                                                                                  |
| Уроки до разбора                                   | `GET /teacher/enrollments/{id}/overview`      | 4 − `lessonsToNextReview` of 4                                                                                                                                                                                                                              |
| Навыки ученика                                     | the same                                      | count of skills on each level                                                                                                                                                                                                                               |
| Комиссия, доля, баллы                              | `GET /teacher/commission`                     | the sum is `total` as the server returns; «остаётся вам» = price − amount over the lessons of the month that were not returned (`monthParts`). Never `price − total`: `price` counts returned lessons, `total` counts corrections by the day they were made |

## Student

| On the screen                           | Source                          | Formula                                                                                                       |
| --------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Next lesson, homework, attended lessons | cabinet of the student          | as returned                                                                                                   |
| «Путь знаний»                           | skills of the student           | levels as the teacher set them; no percentage of knowledge                                                    |
| «В расписании N»                        | `GET /student/lessons/upcoming` | upcoming lessons of the subject, shown beside `paidLessonsRemaining`; nothing when the list has a second page |
| Goals                                   | goals of the student            | achieved or not; the API has no percentage                                                                    |

## Director

| On the screen                 | Source                                                                                        | Formula                                                                                                                                       |
| ----------------------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Ждут вашего решения           | decisions, escalations, disputed lessons, receipts for the director, candidates, stopped jobs | one list, oldest first                                                                                                                        |
| Комиссия за месяц             | `GET /director/commission` per teacher                                                        | sum of `total`; it includes corrections. Worth of the lessons and «остаётся преподавателю»: `monthParts`, «—» when a list is cut at 500 lines |
| Начислено по дням             | lines of the same answer                                                                      | sum of `charged` by the day of the charge, from the 1st to today; corrections are not in it                                                   |
| Ученики, уроки на 7 дней      | `GET /director/staff`                                                                         | sum of `managerLoad.students`, `teacherLoad.lessonsNext7Days`                                                                                 |
| Сбои системы                  | queues and undelivered letters                                                                | stopped jobs + letters                                                                                                                        |
| Осталась сверка (период)      | `GET /director/periods`                                                                       | the month is over and `blockers` = 0; never «можно закрывать»: the sums are compared by a person                                              |
| Комиссия за период            | the same as «Комиссия за месяц», the month of the period                                      | sum of `total`, teachers with a non-zero sum                                                                                                  |
| Цена неиспользованных занятий | `GET /purchases` by `subscriptionId` of the refund request                                    | `remaining` × `lessonPrice` (rule 11.3.2); always with the words «до расчёта менеджера»                                                       |

## No source yet

Received commission, disputed commission and debt of a teacher; commission of the academy in one request; revenue by
period; retention; conversion per manager and per source; load of a teacher against free hours; plans; leads by day. The
list with proposed endpoints: `docs/design/implementation-plan.md`.
