# Матрица прав

Кто, что и над какими данными может делать. Первая часть — правила новой модели, по ним пишутся проверки. Вторая — все операции сервера, она собрана из работающего кода.

## Роли

| Роль | Чьи данные видит |
| --- | --- |
| **Руководитель** | Все ученики, преподаватели, деньги и решения |
| **Менеджер** | Только закреплённые за ним ученики и заявки, их семьи, договоры, квитанции и занятия |
| **Преподаватель** | Только ученики с действующим назначением, их занятия, свои договоры, комиссия, долг и возвраты |
| **Ученик** | Только свой аккаунт: занятия, задания, материалы, навыки, отчёты, остаток занятий |
| **Техоператор** | Состояние системы. К ученикам, расписанию и деньгам доступа нет |

Законный представитель действует [через менеджера](platform-rules.md#действия-законного-представителя), отдельной роли у него нет.

## Общие правила

- **Запрещено всё, что не разрешено.** Новая операция закрыта, пока ей не назначена роль.
- Роль открывает операцию, но не запись: сервер каждый раз проверяет, что ученик, занятие или платёж относится к этому человеку.
- Чужая запись выглядит как несуществующая. Ответ не подтверждает, что она есть.
- Руководитель, менеджер и преподаватель входят со вторым фактором.
- Право проверяется в момент действия. Снятое назначение закрывает доступ сразу, без повторного входа.

## Действия новой модели

**Да** — может сам; **готовит** — вносит данные, решает другой; **свои** — только по своим ученикам или своим записям; «—» — нельзя.

| Действие | Руководитель | Менеджер | Преподаватель | Ученик |
| --- | --- | --- | --- | --- |
| Пригласить преподавателя или менеджера, отозвать приглашение, записать первый рабочий день | Да | — | — | — |
| Проверить статус и реквизиты преподавателя | Да | Готовит | Подаёт свои | — |
| Подтвердить, что взрослый — родитель или опекун ребёнка | Да | Свои, пока у ребёнка нет закрытой связи | — | — |
| Закрыть или вернуть право взрослого действовать за ребёнка | Да | — | — | — |
| Внести подписанный договор семьи | Да | Свои | Видит свои | — |
| Внести согласие на данные ребёнка или его отзыв | Да | Свои | — | — |
| Проверить последствия отзыва согласия | Да | — | — | — |
| Внести договор преподавателя с оператором | Да | Готовит | Видит свой | — |
| Завершить договор преподавателя с семьёй | Да | Свои | — | — |
| Завершить договор с оператором, назвать оператора, опубликовать текст договора | Да | — | — | — |
| Выдать семье реквизиты | Да | Свои | — | — |
| Загрузить и открыть квитанцию | Да | Свои | Видит свои | — |
| Подтвердить однозначную квитанцию и открыть занятия | Не требуется | Свои | — | — |
| Решить спорную квитанцию | Да | Готовит | — | — |
| Открыть половину абонемента | Да | Готовит | — | — |
| Утвердить скидку первого месяца | Да | С отдельным правом | — | — |
| Собрать группу и назначить старт | Да | Да | Видит свою | Видит своё место |
| Перенести групповое занятие | Да | После согласия всех семей | Предлагает | — |
| Отметить итог по каждому ребёнку | Исправляет в закрытом месяце | Исправляет в открытом | Свои | — |
| Начислить комиссию | — | — | — | — |
| Видеть комиссию и долг | Все | Свои преподаватели | Свои | — |
| Оспорить строку ведомости | Решает | Готовит | Свои | — |
| Подтвердить поступление комиссии | Да | Готовит | — | — |
| Закрыть месяц | Да | Готовит сверку | — | — |
| Рассчитать возврат | Да | Свои | — | — |
| Утвердить возврат и сменить его получателя | Да | — | — | — |
| Передать доказательство перевода возврата | Да | Регистрирует | Свои | — |
| Подтвердить, что возврат исполнен | Да | — | — | — |
| Сменить преподавателя | Исключения | Свои | — | — |
| Сообщить об угрозе ребёнку | Решает | Да | Да | Да |

Комиссию не начисляет ни один человек: это делает сервер, когда занятие списано. Исправляют её отдельной записью.

## Один человек в двух ролях

На старте владелец — и руководитель, и менеджер. У него две учётные записи: одна запись не совмещает роли, а сервер принимает подготовку платежа только от записи с единственной ролью менеджера.

- Каждое действие пишется в журнал в той роли, в которой выполнено.
- Если подготовил и утвердил один и тот же человек, запись помечается. Это не запрещено, но видно при проверке.
- Обычная квитанция второго подтверждения не требует, поэтому конфликта в ней нет.

## Группа

- Преподаватель видит всех участников своей группы, но платёж, договор и итог открывает по каждому ребёнку отдельно.
- Ученик видит занятие и материалы группы. Имена, итоги, оценки и оплату других детей он не видит.
- Менеджер видит участника, если тот закреплён за ним. Остальных он видит как занятые места.
- Перенос требует ответа всех семей. Менеджер видит, сколько ответов собрано; чужие ответы — без имён.

## Архив

| Случай | Что меняется |
| --- | --- |
| Назначение преподавателя закончилось | Доступ к ученику закрыт. Свои прошлые занятия, комиссия, долг и возвраты остаются |
| Предмет или группа завершены | Ученик читает историю, изменить ничего нельзя |
| Аккаунт ученика отключён | Вход закрыт, данные доступны руководителю и закреплённому менеджеру |
| Менеджер сменился | Прежний теряет доступ сразу, история остаётся с его именем |
| Месяц закрыт | Чтение без изменений, исправление — новой записью руководителя |

## Операции сервера

Таблицу обновляет `node scripts/access-matrix.mjs` после сборки. Тест сверяет её с кодом: новая операция без строки здесь не проходит проверку. Столбец «Новая модель» показывает, что с ней станет при переходе.

Роль в таблице — это вход в операцию. Чьи именно записи доступны, определяют правила выше.

<!-- operations:start -->

Всего операций: 342.

### Вход, состояние и открытые операции: 26

| Операция | Кто | Новая модель |
| --- | --- | --- |
| `GET /api/health` | без входа | Остаётся |
| `GET /api/health/worker` | без входа | Остаётся |
| `GET /api/v1/auth/csrf` | без входа | Остаётся |
| `POST /api/v1/auth/invitations/accept` | без входа | Остаётся |
| `POST /api/v1/auth/recovery/complete` | без входа | Остаётся |
| `POST /api/v1/auth/recovery/initiate` | руководитель, техоператор | Остаётся |
| `DELETE /api/v1/auth/session` | без входа | Остаётся |
| `GET /api/v1/auth/session` | без входа | Остаётся |
| `POST /api/v1/auth/session` | без входа | Остаётся |
| `POST /api/v1/auth/switch-user` | любой вошедший | Остаётся |
| `POST /api/v1/auth/webauthn/authenticate/finish` | без входа | Остаётся |
| `POST /api/v1/auth/webauthn/authenticate/start` | без входа | Остаётся |
| `POST /api/v1/auth/webauthn/register/finish` | любой вошедший | Остаётся |
| `POST /api/v1/auth/webauthn/register/start` | любой вошедший | Остаётся |
| `GET /api/v1/platform/accounts` | без входа | Остаётся |
| `GET /api/v1/platform/actor-context` | руководитель, преподаватель, техоператор | Остаётся |
| `GET /api/v1/platform/lessons/{id}/start-eligibility` | преподаватель | Остаётся |
| `GET /api/v1/platform/payments/{id}/confirm-eligibility` | руководитель | Остаётся |
| `GET /api/v1/platform/workspace` | руководитель, преподаватель | Остаётся |
| `GET /api/v1/platform/workspace/{section}/{id}` | руководитель, преподаватель | Остаётся |
| `POST /api/v1/public/leads` | без входа | Остаётся |
| `GET /api/v1/qa/components` | руководитель, менеджер, преподаватель, техоператор | Остаётся |
| `POST /api/v1/qa/outbox/{id}/repeat` | руководитель, техоператор | Остаётся |
| `POST /api/v1/qa/outbox/{id}/replay` | руководитель, техоператор | Остаётся |
| `GET /api/v1/qa/queues` | руководитель, техоператор | Остаётся |
| `GET /health` | без входа | Остаётся |

### Кабинет руководителя: 68

| Операция | Кто | Новая модель |
| --- | --- | --- |
| `GET /api/v1/director/academy-hours` | руководитель | Остаётся |
| `POST /api/v1/director/academy-hours` | руководитель | Остаётся |
| `GET /api/v1/director/commission` | руководитель | Остаётся |
| `POST /api/v1/director/commission/{id}/correct` | руководитель | Остаётся |
| `GET /api/v1/director/consent-withdrawals` | руководитель | Остаётся |
| `POST /api/v1/director/consent-withdrawals/{id}/check` | руководитель | Остаётся |
| `POST /api/v1/director/contract-revisions` | руководитель | Остаётся |
| `GET /api/v1/director/decisions` | руководитель | Остаётся |
| `GET /api/v1/director/decisions/summary` | руководитель | Остаётся |
| `GET /api/v1/director/decisions/{kind}/{id}` | руководитель | Остаётся |
| `POST /api/v1/director/disputes/{id}/approve` | руководитель | Остаётся |
| `GET /api/v1/director/distribution-corrections` | руководитель | Остаётся |
| `POST /api/v1/director/distribution-corrections/{id}/review` | руководитель | Остаётся |
| `POST /api/v1/director/distributions/{id}/approve` | руководитель | Оставить только спорные случаи ([3.16](release/MASTER_DEVELOPMENT_PLAN.md#t3-16)) |
| `GET /api/v1/director/document-templates` | руководитель | Остаётся |
| `POST /api/v1/director/document-templates` | руководитель | Остаётся |
| `GET /api/v1/director/escalations` | руководитель | Остаётся |
| `GET /api/v1/director/escalations/{id}` | руководитель | Остаётся |
| `POST /api/v1/director/escalations/{id}/accept` | руководитель | Остаётся |
| `POST /api/v1/director/escalations/{id}/hand-back` | руководитель | Остаётся |
| `POST /api/v1/director/family-receipts/{id}/revoke` | руководитель | Остаётся |
| `GET /api/v1/director/finance/unresolved` | руководитель | Остаётся |
| `GET /api/v1/director/handovers` | руководитель | Остаётся |
| `POST /api/v1/director/leads/{leadId}/manager` | руководитель | Остаётся |
| `GET /api/v1/director/lessons/{id}/outcome-dispute` | руководитель | Остаётся |
| `POST /api/v1/director/lessons/{id}/outcome-dispute/resolve` | руководитель | Остаётся |
| `GET /api/v1/director/managers/availability` | руководитель | Остаётся |
| `GET /api/v1/director/me` | руководитель | Остаётся |
| `GET /api/v1/director/meet` | руководитель | Остаётся |
| `POST /api/v1/director/meet/operations/{id}/close-without-space` | руководитель | Остаётся |
| `POST /api/v1/director/meet/spaces/{id}/retire` | руководитель | Остаётся |
| `GET /api/v1/director/operator-versions` | руководитель | Остаётся |
| `POST /api/v1/director/operator-versions` | руководитель | Остаётся |
| `POST /api/v1/director/payments/{id}/confirm` | руководитель | Оставить только спорные случаи ([3.16](release/MASTER_DEVELOPMENT_PLAN.md#t3-16)) |
| `POST /api/v1/director/payments/{id}/reject` | руководитель | Оставить только спорные случаи ([3.16](release/MASTER_DEVELOPMENT_PLAN.md#t3-16)) |
| `GET /api/v1/director/payroll/summary` | руководитель | Заменить ведомостью комиссии ([3.9](release/MASTER_DEVELOPMENT_PLAN.md#t3-9)) |
| `GET /api/v1/director/payroll/teachers/{teacherId}` | руководитель | Заменить ведомостью комиссии ([3.9](release/MASTER_DEVELOPMENT_PLAN.md#t3-9)) |
| `GET /api/v1/director/periods` | руководитель | Закрывать месяц комиссии ([3.11](release/MASTER_DEVELOPMENT_PLAN.md#t3-11)) |
| `POST /api/v1/director/periods` | руководитель | Закрывать месяц комиссии ([3.11](release/MASTER_DEVELOPMENT_PLAN.md#t3-11)) |
| `POST /api/v1/director/periods/{id}/close` | руководитель | Закрывать месяц комиссии ([3.11](release/MASTER_DEVELOPMENT_PLAN.md#t3-11)) |
| `GET /api/v1/director/periods/{id}/disputes` | руководитель | Закрывать месяц комиссии ([3.11](release/MASTER_DEVELOPMENT_PLAN.md#t3-11)) |
| `POST /api/v1/director/purchases/{id}/half` | руководитель | Остаётся |
| `GET /api/v1/director/refunds` | руководитель | Переводит преподаватель ([3.10](release/MASTER_DEVELOPMENT_PLAN.md#t3-10)) |
| `POST /api/v1/director/requests/{id}/approve` | руководитель | Остаётся |
| `POST /api/v1/director/requests/{id}/decline` | руководитель | Остаётся |
| `GET /api/v1/director/requests/{requestId}/refund` | руководитель | Переводит преподаватель ([3.10](release/MASTER_DEVELOPMENT_PLAN.md#t3-10)) |
| `POST /api/v1/director/requests/{requestId}/refund/decide` | руководитель | Переводит преподаватель ([3.10](release/MASTER_DEVELOPMENT_PLAN.md#t3-10)) |
| `POST /api/v1/director/requests/{requestId}/refund/transfers/{transferId}/review` | руководитель | Переводит преподаватель ([3.10](release/MASTER_DEVELOPMENT_PLAN.md#t3-10)) |
| `GET /api/v1/director/sale-conditions` | руководитель | Добавить категории и историю цен ([2.1](release/MASTER_DEVELOPMENT_PLAN.md#t2-1)) |
| `POST /api/v1/director/sale-conditions/publish` | руководитель | Добавить категории и историю цен ([2.1](release/MASTER_DEVELOPMENT_PLAN.md#t2-1)) |
| `POST /api/v1/director/sale-conditions/{id}/retire` | руководитель | Добавить категории и историю цен ([2.1](release/MASTER_DEVELOPMENT_PLAN.md#t2-1)) |
| `POST /api/v1/director/schedule-exceptions/{id}/approve` | руководитель | Остаётся |
| `GET /api/v1/director/staff` | руководитель | Остаётся |
| `POST /api/v1/director/staff` | руководитель | Остаётся |
| `POST /api/v1/director/staff/MANAGER/{id}/portfolio` | руководитель | Остаётся |
| `POST /api/v1/director/staff/TEACHER/{id}/start` | руководитель | Остаётся |
| `GET /api/v1/director/staff/{kind}/{id}` | руководитель | Остаётся |
| `GET /api/v1/director/staff/{kind}/{id}/access` | руководитель | Остаётся |
| `POST /api/v1/director/staff/{kind}/{id}/deactivate` | руководитель | Остаётся |
| `POST /api/v1/director/staff/{kind}/{id}/invitation` | руководитель | Остаётся |
| `POST /api/v1/director/staff/{kind}/{id}/reactivate` | руководитель | Остаётся |
| `POST /api/v1/director/students/{studentId}/manager` | руководитель | Остаётся |
| `POST /api/v1/director/subjects/{id}/state` | руководитель | Остаётся |
| `POST /api/v1/director/teacher-candidates/{id}/decision` | руководитель | Остаётся |
| `POST /api/v1/director/teachers/{id}/admission` | руководитель | Остаётся |
| `POST /api/v1/director/teachers/{id}/executor-statuses/{statusId}/decision` | руководитель | Остаётся |
| `POST /api/v1/director/teachers/{id}/points` | руководитель | Остаётся |
| `POST /api/v1/director/teachers/{id}/requisites/{requisitesId}/decision` | руководитель | Остаётся |

### Кабинет менеджера: 63

| Операция | Кто | Новая модель |
| --- | --- | --- |
| `GET /api/v1/manager/availability` | менеджер | Остаётся |
| `PUT /api/v1/manager/availability` | менеджер | Остаётся |
| `GET /api/v1/manager/contacts` | менеджер | Остаётся |
| `POST /api/v1/manager/contacts` | менеджер | Остаётся |
| `GET /api/v1/manager/contacts/pending` | менеджер | Остаётся |
| `GET /api/v1/manager/dashboard` | менеджер | Остаётся |
| `GET /api/v1/manager/leads` | менеджер | Остаётся |
| `POST /api/v1/manager/leads` | менеджер | Остаётся |
| `GET /api/v1/manager/leads/summary` | менеджер | Остаётся |
| `GET /api/v1/manager/leads/{leadId}` | менеджер | Остаётся |
| `PATCH /api/v1/manager/leads/{leadId}` | менеджер | Остаётся |
| `POST /api/v1/manager/leads/{leadId}/claim` | менеджер | Остаётся |
| `POST /api/v1/manager/leads/{leadId}/lose` | менеджер | Остаётся |
| `POST /api/v1/manager/leads/{leadId}/reopen` | менеджер | Остаётся |
| `GET /api/v1/manager/leads/{leadId}/teacher-candidates` | менеджер | Остаётся |
| `POST /api/v1/manager/leads/{leadId}/transition` | менеджер | Остаётся |
| `POST /api/v1/manager/leads/{leadId}/trial` | менеджер | Остаётся |
| `POST /api/v1/manager/lessons/{lessonId}/cancel` | менеджер | Добавить группу ([4.2](release/MASTER_DEVELOPMENT_PLAN.md#t4-2)) |
| `DELETE /api/v1/manager/lessons/{lessonId}/meet-link` | менеджер | Добавить группу ([4.2](release/MASTER_DEVELOPMENT_PLAN.md#t4-2)) |
| `PUT /api/v1/manager/lessons/{lessonId}/meet-link` | менеджер | Добавить группу ([4.2](release/MASTER_DEVELOPMENT_PLAN.md#t4-2)) |
| `POST /api/v1/manager/lessons/{lessonId}/reschedule` | менеджер | Добавить группу ([4.2](release/MASTER_DEVELOPMENT_PLAN.md#t4-2)) |
| `GET /api/v1/manager/me` | менеджер | Остаётся |
| `GET /api/v1/manager/options` | менеджер | Остаётся |
| `GET /api/v1/manager/payments/{paymentId}` | менеджер | Добавить исполнителя, квитанцию и подтверждение ([3.16](release/MASTER_DEVELOPMENT_PLAN.md#t3-16)) |
| `GET /api/v1/manager/payments/{paymentId}/approval-eligibility` | менеджер | Добавить исполнителя, квитанцию и подтверждение ([3.16](release/MASTER_DEVELOPMENT_PLAN.md#t3-16)) |
| `POST /api/v1/manager/payments/{paymentId}/confirm` | менеджер | Добавить исполнителя, квитанцию и подтверждение ([3.16](release/MASTER_DEVELOPMENT_PLAN.md#t3-16)) |
| `POST /api/v1/manager/payments/{paymentId}/distributions` | менеджер | Добавить исполнителя, квитанцию и подтверждение ([3.16](release/MASTER_DEVELOPMENT_PLAN.md#t3-16)) |
| `POST /api/v1/manager/payments/{paymentId}/prepare-subscription` | менеджер | Добавить исполнителя, квитанцию и подтверждение ([3.16](release/MASTER_DEVELOPMENT_PLAN.md#t3-16)) |
| `POST /api/v1/manager/payments/{paymentId}/reject` | менеджер | Добавить исполнителя, квитанцию и подтверждение ([3.16](release/MASTER_DEVELOPMENT_PLAN.md#t3-16)) |
| `GET /api/v1/manager/requests` | менеджер | Остаётся |
| `POST /api/v1/manager/requests/{requestId}/withdraw` | менеджер | Остаётся |
| `GET /api/v1/manager/schedule` | менеджер | Добавить группу ([4.2](release/MASTER_DEVELOPMENT_PLAN.md#t4-2)) |
| `GET /api/v1/manager/students` | менеджер | Остаётся |
| `POST /api/v1/manager/students` | менеджер | Остаётся |
| `GET /api/v1/manager/students/{studentId}` | менеджер | Остаётся |
| `POST /api/v1/manager/students/{studentId}/account` | менеджер | Остаётся |
| `POST /api/v1/manager/students/{studentId}/account/reset-password` | менеджер | Остаётся |
| `PATCH /api/v1/manager/students/{studentId}/contacts` | менеджер | Остаётся |
| `GET /api/v1/manager/students/{studentId}/distributions` | менеджер | Добавить исполнителя, квитанцию и подтверждение ([3.16](release/MASTER_DEVELOPMENT_PLAN.md#t3-16)) |
| `POST /api/v1/manager/students/{studentId}/lessons` | менеджер | Добавить группу ([4.2](release/MASTER_DEVELOPMENT_PLAN.md#t4-2)) |
| `GET /api/v1/manager/students/{studentId}/notifications` | менеджер | Остаётся |
| `POST /api/v1/manager/students/{studentId}/notifications` | менеджер | Остаётся |
| `GET /api/v1/manager/students/{studentId}/payments` | менеджер | Добавить исполнителя, квитанцию и подтверждение ([3.16](release/MASTER_DEVELOPMENT_PLAN.md#t3-16)) |
| `POST /api/v1/manager/students/{studentId}/payments` | менеджер | Добавить исполнителя, квитанцию и подтверждение ([3.16](release/MASTER_DEVELOPMENT_PLAN.md#t3-16)) |
| `POST /api/v1/manager/students/{studentId}/requests` | менеджер | Остаётся |
| `GET /api/v1/manager/students/{studentId}/requests/{requestId}/refund` | менеджер | Переводит преподаватель ([3.10](release/MASTER_DEVELOPMENT_PLAN.md#t3-10)) |
| `POST /api/v1/manager/students/{studentId}/requests/{requestId}/refund/prepare` | менеджер | Переводит преподаватель ([3.10](release/MASTER_DEVELOPMENT_PLAN.md#t3-10)) |
| `POST /api/v1/manager/students/{studentId}/requests/{requestId}/refund/transfers` | менеджер | Переводит преподаватель ([3.10](release/MASTER_DEVELOPMENT_PLAN.md#t3-10)) |
| `GET /api/v1/manager/students/{studentId}/subscriptions` | менеджер | Добавить договор, исполнителя и скидку ([3.16](release/MASTER_DEVELOPMENT_PLAN.md#t3-16)) |
| `POST /api/v1/manager/students/{studentId}/subscriptions` | менеджер | Добавить договор, исполнителя и скидку ([3.16](release/MASTER_DEVELOPMENT_PLAN.md#t3-16)) |
| `POST /api/v1/manager/students/{studentId}/teaching-assignments` | менеджер | Остаётся |
| `POST /api/v1/manager/subscriptions/{id}/freeze` | менеджер | Добавить договор, исполнителя и скидку ([3.16](release/MASTER_DEVELOPMENT_PLAN.md#t3-16)) |
| `POST /api/v1/manager/subscriptions/{id}/renew` | менеджер | Добавить договор, исполнителя и скидку ([3.16](release/MASTER_DEVELOPMENT_PLAN.md#t3-16)) |
| `POST /api/v1/manager/subscriptions/{id}/unfreeze` | менеджер | Добавить договор, исполнителя и скидку ([3.16](release/MASTER_DEVELOPMENT_PLAN.md#t3-16)) |
| `GET /api/v1/manager/tasks` | менеджер | Остаётся |
| `GET /api/v1/manager/tasks/{taskId}` | менеджер | Остаётся |
| `POST /api/v1/manager/tasks/{taskId}/claim` | менеджер | Остаётся |
| `POST /api/v1/manager/tasks/{taskId}/resolve` | менеджер | Остаётся |
| `POST /api/v1/manager/tasks/{taskId}/resolve-dispute` | менеджер | Остаётся |
| `POST /api/v1/manager/tasks/{taskId}/resolve-reschedule` | менеджер | Остаётся |
| `GET /api/v1/manager/teachers` | менеджер | Остаётся |
| `GET /api/v1/manager/teachers/{teacherId}/availability` | менеджер | Остаётся |
| `POST /api/v1/manager/teaching-assignments/{assignmentId}/revoke` | менеджер | Остаётся |

### Кабинет преподавателя: 55

| Операция | Кто | Новая модель |
| --- | --- | --- |
| `POST /api/v1/teacher-availability` | преподаватель | Остаётся |
| `GET /api/v1/teacher/assignments/{assignmentId}/meet` | преподаватель | Остаётся |
| `POST /api/v1/teacher/assignments/{assignmentId}/meet/create` | преподаватель | Остаётся |
| `POST /api/v1/teacher/assignments/{assignmentId}/meet/reconcile` | преподаватель | Остаётся |
| `POST /api/v1/teacher/assignments/{assignmentId}/meet/verify` | преподаватель | Остаётся |
| `GET /api/v1/teacher/availability` | преподаватель | Остаётся |
| `GET /api/v1/teacher/checkpoints` | преподаватель | Остаётся |
| `GET /api/v1/teacher/checkpoints/{checkpointId}` | преподаватель | Остаётся |
| `POST /api/v1/teacher/checkpoints/{checkpointId}/complete` | преподаватель | Остаётся |
| `POST /api/v1/teacher/checkpoints/{checkpointId}/report` | преподаватель | Остаётся |
| `POST /api/v1/teacher/checkpoints/{checkpointId}/report/publish` | преподаватель | Остаётся |
| `GET /api/v1/teacher/commission` | преподаватель | Остаётся |
| `GET /api/v1/teacher/contracts` | преподаватель | Остаётся |
| `GET /api/v1/teacher/contracts/{id}/document` | преподаватель | Остаётся |
| `GET /api/v1/teacher/enrollments` | преподаватель | Остаётся |
| `GET /api/v1/teacher/enrollments/{enrollmentId}/goals` | преподаватель | Остаётся |
| `POST /api/v1/teacher/enrollments/{enrollmentId}/goals` | преподаватель | Остаётся |
| `PATCH /api/v1/teacher/enrollments/{enrollmentId}/goals/{goalId}` | преподаватель | Остаётся |
| `GET /api/v1/teacher/enrollments/{enrollmentId}/materials` | преподаватель | Остаётся |
| `GET /api/v1/teacher/enrollments/{enrollmentId}/overview` | преподаватель | Остаётся |
| `GET /api/v1/teacher/enrollments/{enrollmentId}/skills` | преподаватель | Остаётся |
| `POST /api/v1/teacher/enrollments/{enrollmentId}/skills/{skillId}/assessments` | преподаватель | Остаётся |
| `GET /api/v1/teacher/enrollments/{enrollmentId}/skills/{skillId}/history` | преподаватель | Остаётся |
| `GET /api/v1/teacher/homework` | преподаватель | Остаётся |
| `POST /api/v1/teacher/homework` | преподаватель | Остаётся |
| `GET /api/v1/teacher/homework/{deliveryId}` | преподаватель | Остаётся |
| `POST /api/v1/teacher/homework/{deliveryId}/review` | преподаватель | Остаётся |
| `GET /api/v1/teacher/journal` | преподаватель | Остаётся |
| `GET /api/v1/teacher/lessons/{id}` | преподаватель | Остаётся |
| `GET /api/v1/teacher/materials` | преподаватель | Остаётся |
| `DELETE /api/v1/teacher/materials/grants/{permissionId}` | преподаватель | Остаётся |
| `POST /api/v1/teacher/materials/uploads` | преподаватель | Остаётся |
| `POST /api/v1/teacher/materials/{fileId}/confirm` | преподаватель | Остаётся |
| `POST /api/v1/teacher/materials/{fileId}/grants` | преподаватель | Остаётся |
| `GET /api/v1/teacher/me` | преподаватель | Остаётся |
| `GET /api/v1/teacher/meet/oauth` | преподаватель | Остаётся |
| `POST /api/v1/teacher/meet/oauth/complete` | преподаватель | Остаётся |
| `POST /api/v1/teacher/meet/oauth/disconnect` | преподаватель | Остаётся |
| `POST /api/v1/teacher/meet/oauth/start` | преподаватель | Остаётся |
| `GET /api/v1/teacher/notifications` | преподаватель | Остаётся |
| `POST /api/v1/teacher/notifications/read` | преподаватель | Остаётся |
| `POST /api/v1/teacher/notifications/read-all` | преподаватель | Остаётся |
| `GET /api/v1/teacher/notifications/summary` | преподаватель | Остаётся |
| `GET /api/v1/teacher/onboarding` | преподаватель | Остаётся |
| `POST /api/v1/teacher/onboarding/executor-status` | преподаватель | Остаётся |
| `POST /api/v1/teacher/onboarding/requisites` | преподаватель | Остаётся |
| `POST /api/v1/teacher/onboarding/requisites/{requisitesId}/confirm` | преподаватель | Остаётся |
| `POST /api/v1/teacher/onboarding/rules/{revisionId}/accept` | преподаватель | Остаётся |
| `GET /api/v1/teacher/onboarding/rules/{revisionId}/document` | преподаватель | Остаётся |
| `GET /api/v1/teacher/payroll` | преподаватель | Заменить ведомостью комиссии ([3.9](release/MASTER_DEVELOPMENT_PLAN.md#t3-9)) |
| `GET /api/v1/teacher/profile` | преподаватель | Остаётся |
| `PATCH /api/v1/teacher/profile` | преподаватель | Остаётся |
| `GET /api/v1/teacher/schedule-requests` | преподаватель | Остаётся |
| `GET /api/v1/teacher/today` | преподаватель | Остаётся |
| `GET /api/v1/teacher/{id}/payroll` | руководитель, преподаватель | Остаётся |

### Кабинет ученика: 42

| Операция | Кто | Новая модель |
| --- | --- | --- |
| `GET /api/v1/student/dashboard` | ученик | Остаётся |
| `GET /api/v1/student/homework` | ученик | Остаётся |
| `GET /api/v1/student/homework/{hwId}` | ученик | Остаётся |
| `PATCH /api/v1/student/homework/{hwId}/draft` | ученик | Остаётся |
| `POST /api/v1/student/homework/{hwId}/files/{fileId}/confirm` | ученик | Остаётся |
| `POST /api/v1/student/homework/{hwId}/submit` | ученик | Остаётся |
| `POST /api/v1/student/homework/{hwId}/upload-url` | ученик | Остаётся |
| `GET /api/v1/student/lessons` | ученик | Остаётся |
| `GET /api/v1/student/lessons/history` | ученик | Остаётся |
| `GET /api/v1/student/lessons/upcoming` | ученик | Остаётся |
| `GET /api/v1/student/lessons/{lessonId}` | ученик | Остаётся |
| `POST /api/v1/student/lessons/{lessonId}/dispute` | ученик | Остаётся |
| `GET /api/v1/student/lessons/{lessonId}/requests/{requestKey}` | ученик | Остаётся |
| `POST /api/v1/student/lessons/{lessonId}/reschedule-request` | ученик | Остаётся |
| `GET /api/v1/student/materials` | ученик | Остаётся |
| `GET /api/v1/student/materials/{fileId}/url` | ученик | Остаётся |
| `GET /api/v1/student/me` | ученик | Остаётся |
| `GET /api/v1/student/notifications` | ученик | Остаётся |
| `GET /api/v1/student/notifications/count` | ученик | Остаётся |
| `POST /api/v1/student/notifications/read-all` | ученик | Остаётся |
| `PATCH /api/v1/student/notifications/{id}/read` | ученик | Остаётся |
| `PATCH /api/v1/student/profile` | ученик | Остаётся |
| `GET /api/v1/student/profile/avatar` | ученик | Остаётся |
| `GET /api/v1/student/reports` | ученик | Остаётся |
| `POST /api/v1/student/reports/export-pdf` | ученик | Остаётся |
| `GET /api/v1/student/reports/export-pdf/requests/{requestId}` | ученик | Остаётся |
| `GET /api/v1/student/reports/export-pdf/{jobId}` | ученик | Остаётся |
| `GET /api/v1/student/reports/{reportId}` | ученик | Остаётся |
| `POST /api/v1/student/reports/{reportId}/read` | ученик | Остаётся |
| `POST /api/v1/student/security/change-email/confirm` | ученик | Остаётся |
| `POST /api/v1/student/security/change-email/request` | ученик | Остаётся |
| `PATCH /api/v1/student/security/change-password` | ученик | Остаётся |
| `POST /api/v1/student/security/change-password` | ученик | Остаётся |
| `GET /api/v1/student/security/sessions` | ученик | Остаётся |
| `DELETE /api/v1/student/security/sessions/{sessionId}` | ученик | Остаётся |
| `GET /api/v1/student/skills` | ученик | Остаётся |
| `GET /api/v1/student/skills/audit` | ученик | Остаётся |
| `GET /api/v1/student/skills/snapshots` | ученик | Остаётся |
| `GET /api/v1/student/subjects` | ученик | Остаётся |
| `GET /api/v1/student/subscription` | ученик | Остаётся |
| `GET /api/v1/student/subscription/ledger` | ученик | Остаётся |
| `GET /api/v1/student/subscription/payments` | ученик | Остаётся |

### Общие операции: 88

| Операция | Кто | Новая модель |
| --- | --- | --- |
| `GET /api/v1/academy` | руководитель, менеджер, преподаватель, ученик | Остаётся |
| `POST /api/v1/accruals` | руководитель, менеджер | Закрыть: выплат преподавателю нет ([3.1](release/MASTER_DEVELOPMENT_PLAN.md#t3-1)) |
| `POST /api/v1/contract-documents` | руководитель, менеджер | Остаётся |
| `POST /api/v1/contract-documents/{id}/confirm` | руководитель, менеджер | Остаётся |
| `GET /api/v1/contract-revisions` | руководитель, менеджер | Остаётся |
| `GET /api/v1/contracts` | руководитель, менеджер | Остаётся |
| `POST /api/v1/contracts` | руководитель, менеджер | Остаётся |
| `GET /api/v1/contracts/{id}/document` | руководитель, менеджер | Остаётся |
| `POST /api/v1/contracts/{id}/end` | руководитель, менеджер | Остаётся |
| `GET /api/v1/contracts/{id}/withdrawal-document` | руководитель, менеджер | Остаётся |
| `GET /api/v1/dispute-resolutions/{taskId}` | руководитель | Остаётся |
| `POST /api/v1/dispute-resolutions/{taskId}/approve` | руководитель | Остаётся |
| `GET /api/v1/distribution-corrections/{id}` | руководитель, менеджер | Общая операция: закрыть, когда кабинеты перейдут на операции ролей ([3.15](release/MASTER_DEVELOPMENT_PLAN.md#t3-15)) |
| `POST /api/v1/distributions/{id}/approve` | руководитель | Общая операция: закрыть, когда кабинеты перейдут на операции ролей ([3.15](release/MASTER_DEVELOPMENT_PLAN.md#t3-15)) |
| `POST /api/v1/distributions/{id}/correction-proposals` | менеджер | Общая операция: закрыть, когда кабинеты перейдут на операции ролей ([3.15](release/MASTER_DEVELOPMENT_PLAN.md#t3-15)) |
| `GET /api/v1/documents` | руководитель, менеджер | Остаётся |
| `POST /api/v1/documents` | руководитель, менеджер | Остаётся |
| `GET /api/v1/documents/{id}` | руководитель, менеджер | Остаётся |
| `GET /api/v1/documents/{id}/files/{locale}` | руководитель, менеджер | Остаётся |
| `POST /api/v1/enrollments` | руководитель, менеджер | Остаётся |
| `POST /api/v1/entitlements/adjust` | руководитель | Общая операция: закрыть, когда кабинеты перейдут на операции ролей ([3.15](release/MASTER_DEVELOPMENT_PLAN.md#t3-15)) |
| `POST /api/v1/entitlements/consume` | руководитель, менеджер | Общая операция: закрыть, когда кабинеты перейдут на операции ролей ([3.15](release/MASTER_DEVELOPMENT_PLAN.md#t3-15)) |
| `POST /api/v1/entitlements/grant` | руководитель, менеджер | Общая операция: закрыть, когда кабинеты перейдут на операции ролей ([3.15](release/MASTER_DEVELOPMENT_PLAN.md#t3-15)) |
| `GET /api/v1/failed-mail` | руководитель, менеджер | Остаётся |
| `POST /api/v1/failed-mail/{id}/repeat` | руководитель, менеджер | Остаётся |
| `GET /api/v1/family-receipts` | руководитель, менеджер | Остаётся |
| `POST /api/v1/family-receipts/{id}/allocate` | руководитель, менеджер | Остаётся |
| `GET /api/v1/family-receipts/{id}/document` | руководитель, менеджер | Остаётся |
| `POST /api/v1/family-receipts/{id}/question` | руководитель, менеджер | Остаётся |
| `POST /api/v1/family-receipts/{id}/question/answer` | руководитель, менеджер | Остаётся |
| `POST /api/v1/family-receipts/{id}/question/escalate` | руководитель, менеджер | Остаётся |
| `POST /api/v1/family-receipts/{id}/verify` | руководитель, менеджер | Остаётся |
| `GET /api/v1/files/{id}/access` | любой вошедший | Остаётся |
| `POST /api/v1/households` | руководитель, менеджер | Остаётся |
| `POST /api/v1/households/{id}/members` | руководитель, менеджер | Остаётся |
| `POST /api/v1/ledger/adjustments` | руководитель | Общая операция: закрыть, когда кабинеты перейдут на операции ролей ([3.15](release/MASTER_DEVELOPMENT_PLAN.md#t3-15)) |
| `POST /api/v1/ledger/entries` | руководитель | Общая операция: закрыть, когда кабинеты перейдут на операции ролей ([3.15](release/MASTER_DEVELOPMENT_PLAN.md#t3-15)) |
| `POST /api/v1/lessons` | руководитель | Добавить группу ([4.2](release/MASTER_DEVELOPMENT_PLAN.md#t4-2)) |
| `DELETE /api/v1/lessons/{id}` | руководитель | Добавить группу ([4.2](release/MASTER_DEVELOPMENT_PLAN.md#t4-2)) |
| `POST /api/v1/lessons/{id}/confirm-outcome` | руководитель, менеджер | Добавить группу ([4.2](release/MASTER_DEVELOPMENT_PLAN.md#t4-2)) |
| `POST /api/v1/lessons/{id}/outcome` | преподаватель | Добавить группу ([4.2](release/MASTER_DEVELOPMENT_PLAN.md#t4-2)) |
| `PATCH /api/v1/lessons/{id}/reschedule` | руководитель | Добавить группу ([4.2](release/MASTER_DEVELOPMENT_PLAN.md#t4-2)) |
| `POST /api/v1/lessons/{id}/start` | преподаватель | Добавить группу ([4.2](release/MASTER_DEVELOPMENT_PLAN.md#t4-2)) |
| `POST /api/v1/payments/register` | руководитель, менеджер | Общая операция: закрыть, когда кабинеты перейдут на операции ролей ([3.15](release/MASTER_DEVELOPMENT_PLAN.md#t3-15)) |
| `POST /api/v1/payments/{id}/confirm` | руководитель | Закрыть: оплату подтверждает менеджер ([3.16](release/MASTER_DEVELOPMENT_PLAN.md#t3-16)) |
| `POST /api/v1/payments/{id}/distribute` | руководитель, менеджер | Общая операция: закрыть, когда кабинеты перейдут на операции ролей ([3.15](release/MASTER_DEVELOPMENT_PLAN.md#t3-15)) |
| `POST /api/v1/payouts/attempt` | руководитель, менеджер | Закрыть: выплат преподавателю нет ([3.1](release/MASTER_DEVELOPMENT_PLAN.md#t3-1)) |
| `POST /api/v1/payouts/{id}/confirm` | руководитель, менеджер | Закрыть: выплат преподавателю нет ([3.1](release/MASTER_DEVELOPMENT_PLAN.md#t3-1)) |
| `POST /api/v1/payouts/{id}/reconcile` | руководитель | Закрыть: выплат преподавателю нет ([3.1](release/MASTER_DEVELOPMENT_PLAN.md#t3-1)) |
| `GET /api/v1/periods` | руководитель, менеджер | Закрывать месяц комиссии ([3.11](release/MASTER_DEVELOPMENT_PLAN.md#t3-11)) |
| `POST /api/v1/periods/{id}/close` | руководитель | Закрывать месяц комиссии ([3.11](release/MASTER_DEVELOPMENT_PLAN.md#t3-11)) |
| `GET /api/v1/pupil-subjects` | руководитель, менеджер | Остаётся |
| `POST /api/v1/pupil-subjects/{id}/finish` | руководитель, менеджер | Остаётся |
| `POST /api/v1/pupil-subjects/{id}/pause` | руководитель, менеджер | Остаётся |
| `POST /api/v1/pupil-subjects/{id}/return` | руководитель, менеджер | Остаётся |
| `GET /api/v1/pupils/{studentId}/archive` | руководитель, менеджер | Остаётся |
| `POST /api/v1/pupils/{studentId}/archive` | руководитель, менеджер | Остаётся |
| `POST /api/v1/pupils/{studentId}/restore` | руководитель, менеджер | Остаётся |
| `GET /api/v1/purchases` | руководитель, менеджер | Остаётся |
| `POST /api/v1/purchases` | руководитель, менеджер | Остаётся |
| `GET /api/v1/purchases/plans` | руководитель, менеджер | Остаётся |
| `GET /api/v1/purchases/{id}` | руководитель, менеджер | Остаётся |
| `POST /api/v1/purchases/{id}/close` | руководитель, менеджер | Остаётся |
| `POST /api/v1/purchases/{id}/receipts` | руководитель, менеджер | Остаётся |
| `POST /api/v1/purchases/{id}/rest-date` | руководитель, менеджер | Остаётся |
| `POST /api/v1/recurring-slots` | руководитель, менеджер | Добавить группу ([4.2](release/MASTER_DEVELOPMENT_PLAN.md#t4-2)) |
| `PATCH /api/v1/recurring-slots/{id}` | руководитель, менеджер | Добавить группу ([4.2](release/MASTER_DEVELOPMENT_PLAN.md#t4-2)) |
| `POST /api/v1/recurring-slots/{id}/generate` | руководитель, менеджер | Добавить группу ([4.2](release/MASTER_DEVELOPMENT_PLAN.md#t4-2)) |
| `GET /api/v1/schedule-change-approvals/{id}` | руководитель | Остаётся |
| `POST /api/v1/schedule-change-approvals/{id}/approve` | руководитель | Остаётся |
| `POST /api/v1/schedule-requests` | преподаватель | Остаётся |
| `POST /api/v1/students` | руководитель, менеджер | Остаётся |
| `GET /api/v1/students/{studentId}/representatives` | руководитель, менеджер | Остаётся |
| `POST /api/v1/students/{studentId}/representatives` | руководитель, менеджер | Остаётся |
| `POST /api/v1/students/{studentId}/representatives/{linkId}/revoke` | руководитель | Остаётся |
| `GET /api/v1/subjects` | руководитель, менеджер | Остаётся |
| `POST /api/v1/subjects` | руководитель, менеджер | Остаётся |
| `POST /api/v1/subscriptions` | руководитель, менеджер | Общая операция: закрыть, когда кабинеты перейдут на операции ролей ([3.15](release/MASTER_DEVELOPMENT_PLAN.md#t3-15)) |
| `GET /api/v1/teacher-candidates` | руководитель, менеджер | Остаётся |
| `POST /api/v1/teacher-candidates` | руководитель, менеджер | Остаётся |
| `POST /api/v1/teacher-candidates/{id}/steps` | руководитель, менеджер | Остаётся |
| `POST /api/v1/teachers/{id}/executor-statuses` | руководитель, менеджер | Остаётся |
| `GET /api/v1/teachers/{id}/executor-statuses/{statusId}/document` | руководитель, менеджер | Остаётся |
| `GET /api/v1/teachers/{id}/onboarding` | руководитель, менеджер | Остаётся |
| `POST /api/v1/teachers/{id}/requisites` | руководитель, менеджер | Остаётся |
| `POST /api/v1/teaching-assignments` | руководитель, менеджер | Остаётся |
| `DELETE /api/v1/teaching-assignments/{id}` | руководитель, менеджер | Остаётся |
| `POST /api/v1/temporary-access` | руководитель | Общая операция: закрыть, когда кабинеты перейдут на операции ролей ([3.15](release/MASTER_DEVELOPMENT_PLAN.md#t3-15)) |

<!-- operations:end -->
