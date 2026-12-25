# OnlineSchool

Управляемая образовательная платформа: сервер, база данных и кабинеты руководителя, менеджера, преподавателя и ученика. API обеспечивает аутентификацию, ролевой доступ, расписание, учебные материалы и финансовые операции.

**Модель с 21.12.2026 — Independent First.** Обучение продаёт и проводит самостоятельный преподаватель, семья платит ему напрямую. Менеджер проверяет квитанцию и активирует занятия. Преподаватель раз в месяц перечисляет платформе комиссию. Руководитель подтверждает её поступление, утверждает возвраты и исключения. Кабинеты и операции API для квитанций, договоров и комиссии уже следуют этой модели. В API остались и операции прежней модели (оплата академии, ведомости и выплаты преподавателям): экраны их не используют, порядок вывода — в плане выпуска. Коммерческий запуск не начат.

## Документация

- **[План разработки до выпуска](docs/release/MASTER_DEVELOPMENT_PLAN.md)**: состояние проекта, задачи, проверки, ход работ
- [Правила академии и обучения](docs/academy-rules.md)
- [Расписание, замены и отмены](docs/schedule-rules.md)
- [Деньги, комиссия, абонементы и возвраты](docs/finance-rules.md), там же открытые вопросы
- [Полномочия менеджера и связи между операциями](docs/manager-rules.md)
- [Регламент менеджера](docs/regul/online_academy_manager_regulations_v1.0.md) и [регламент преподавателя](docs/regul/online_academy_teacher_regulations_v1.0.md)
- [Архитектура и интеграции](docs/platform-rules.md), [контракт HTTP API](packages/api-contracts/openapi/openapi.json), [схема данных](packages/db/ERD.md) и [матрица прав](docs/access-matrix.md)
- Планируемая функциональность: [план развития](docs/design/implementation-plan.md), [образовательный паспорт ученика](docs/education-passport.md), [скидка первого месяца](docs/discounts.md)
- [Развёртывание и подключения](infra/README.md), [Vercel](infra/vercel/README.md), [резервное копирование](infra/ops/database-backup.md)

## Локальная разработка

### Установка и проверка

Установите Node.js 24 и pnpm 10.34.9. Выполните команды из корня репозитория.

```sh
npm install --global pnpm@10.34.9
pnpm install --frozen-lockfile
pnpm -r build
pnpm run verify
```

Если любая команда `pnpm` зависает без вывода, на компьютере стоит другая версия (`pnpm --version` вне репозитория):
она пытается переключиться на закреплённую 10.34.9 и не завершается. Первая команда выше это исправляет.
`verify` проверяет формат, линтер, типы и модульные тесты. Тесты с базой описаны в [tests/README.md](tests/README.md).

`pnpm install` генерирует Prisma Client и OpenAPI-типы без подключения к БД и без `.env`.
`typecheck` использует `tsc -b`: проверяет TypeScript project references и создаёт
выходные файлы зависимостей, поэтому работает и на чистом workspace.
`pnpm build`, `pnpm typecheck` и `pnpm lint:packages` запускают задачи через Turbo.
`pnpm lint` дополнительно проверяет корневые конфиги и JS-скрипты.
`pnpm test` запускает `tests/unit` и модульные тесты всех пакетов.

Каждое подключение к базе работает в UTC, даже если сам сервер настроен иначе. Если пояс установить нельзя, подключение отклоняется.

### Локальный запуск

При необходимости скопируйте `.env.example` в `.env` в нужном приложении.

```sh
pnpm build
pnpm --filter @online-school/api start
# В отдельных терминалах:
pnpm --filter @online-school/worker start
```

API по умолчанию слушает `http://127.0.0.1:3000`.
`GET /health` проверяет только жизнь HTTP-процесса. Он не подтверждает доступность
БД или готовность релиза. Worker обрабатывает PostgreSQL outbox и reconciliation,
при остановке завершает текущую обработку и освобождает таймеры/подключения.
[Доставка и восстановление фоновых задач](apps/worker/WORKER.md).

### Локальный демостенд

Подготовьте отдельную PostgreSQL 18 на loopback с именем
`online_school_qa_demo` или `online_school_qa_demo_utc` и часовым поясом PostgreSQL `UTC`.
В локальном окружении задайте `APP_ENV=qa`,
`DIRECT_URL` для миграций, `DATABASE_URL` для API и worker,
`CSRF_SIGNING_SECRET` и уникальный тестовый `PLATFORM_LOCAL_DEMO_PASSWORD`
длиной от 16 символов. Используйте отдельные роли миграций и приложения
из [настройки PostgreSQL](infra/postgres/00-roles.sql).

```sh
pnpm --filter @online-school/api build
pnpm --filter @online-school/db db:deploy
node packages/db/prisma/seed.mjs
node scripts/provision-platform-demo.mjs --local
```

Для API включите `QA_PASSWORD_ONLY_LOGIN=true`, `PLATFORM_DEMO_SWITCHING=true`
и задайте `QA_PASSWORD_ONLY_ACCOUNT_IDS` значением из вывода seed. Запустите API
на порту 3000 и worker в отдельных терминалах.

```sh
pnpm --filter @online-school/api start
pnpm --filter @online-school/worker start
```

Войдите через `POST /api/v1/auth/session` с тестовым логином и локальным
паролем. Для смены демо-аккаунта используйте
`POST /api/v1/auth/switch-user`. База содержит четыре оплаченных
абонемента с 22 правами на уроки, 12 записей в расписании, домашние задания
с двумя ответами и одной проверкой, заявку CRM и задачи. Тестовые платежи
помечены `OWNER-DEMO-NO-REAL-MONEY`.
Повторный seed сохраняет созданные записи и пароль.

Облачный вариант с той же синтетической школой описан в
[инструкции для Railway](infra/railway/README.md).

Для работы над API/worker: запустите `pnpm --filter @online-school/api watch`
и `pnpm --filter @online-school/api dev` в разных терминалах; аналогично для worker.
