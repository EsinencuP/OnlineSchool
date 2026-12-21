# Что мешает выпуску

Состояние на 19.12.2026. Препятствие снимается, когда выполнены указанные задачи. Текущие статусы — в [ходе работ](DEVELOPMENT_PROGRESS_TRACKER.md).

Техническая готовность и право начать работу — разные условия. Даже полностью готовая платформа не принимает детей и деньги, пока не выполнен второй раздел.

## Технические

| № | Препятствие | Снимают задачи |
|---|---|---|
| 1 | Тестов в репозитории почти нет, CI красный | [0.2](MASTER_DEVELOPMENT_PLAN.md#t0-2), [0.3](MASTER_DEVELOPMENT_PLAN.md#t0-3), [0.4](MASTER_DEVELOPMENT_PLAN.md#t0-4) |
| 2 | Кабинеты работают на вымышленных данных, входа нет | [5.1](MASTER_DEVELOPMENT_PLAN.md#t5-1), [5.2](MASTER_DEVELOPMENT_PLAN.md#t5-2), [5.3](MASTER_DEVELOPMENT_PLAN.md#t5-3), [5.4](MASTER_DEVELOPMENT_PLAN.md#t5-4) и этапы 6–8 |
| 3 | Нет категорий, цен по категориям и групп | [2.1](MASTER_DEVELOPMENT_PLAN.md#t2-1), [2.2](MASTER_DEVELOPMENT_PLAN.md#t2-2), [2.3](MASTER_DEVELOPMENT_PLAN.md#t2-3), [4.1](MASTER_DEVELOPMENT_PLAN.md#t4-1)–[4.4](MASTER_DEVELOPMENT_PLAN.md#t4-4) |
| 4 | Учёт, ставка и списание не по утверждённым правилам | [3.1](MASTER_DEVELOPMENT_PLAN.md#t3-1)–[3.5](MASTER_DEVELOPMENT_PLAN.md#t3-5), [3.15](MASTER_DEVELOPMENT_PLAN.md#t3-15) |
| 5 | Нет финансовых документов, отчёта преподавателю и сроков возврата | [3.7](MASTER_DEVELOPMENT_PLAN.md#t3-7)–[3.10](MASTER_DEVELOPMENT_PLAN.md#t3-10) |
| 6 | Месяц открывается вручную, иначе оплаты не подтверждаются | [3.11](MASTER_DEVELOPMENT_PLAN.md#t3-11) |
| 7 | Преподавателя и сотрудника можно добавить только скриптом | [2.5](MASTER_DEVELOPMENT_PLAN.md#t2-5), [6.10](MASTER_DEVELOPMENT_PLAN.md#t6-10), [7.1](MASTER_DEVELOPMENT_PLAN.md#t7-1) |
| 8 | Представитель не может принять условия и попросить возврат | [1.3](MASTER_DEVELOPMENT_PLAN.md#t1-3), [2.6](MASTER_DEVELOPMENT_PLAN.md#t2-6), [2.7](MASTER_DEVELOPMENT_PLAN.md#t2-7), [8.7](MASTER_DEVELOPMENT_PLAN.md#t8-7) |
| 9 | Файлы, почта и Meet не проверены на живых сервисах | [9.1](MASTER_DEVELOPMENT_PLAN.md#t9-1), [9.2](MASTER_DEVELOPMENT_PLAN.md#t9-2), [9.3](MASTER_DEVELOPMENT_PLAN.md#t9-3) |
| 10 | Безопасность и изоляция данных не проверены целиком | [11.1](MASTER_DEVELOPMENT_PLAN.md#t11-1), [11.2](MASTER_DEVELOPMENT_PLAN.md#t11-2), [11.3](MASTER_DEVELOPMENT_PLAN.md#t11-3), [11.5](MASTER_DEVELOPMENT_PLAN.md#t11-5), [11.6](MASTER_DEVELOPMENT_PLAN.md#t11-6) |
| 11 | Нет тестовой и рабочей сред, внешней копии, наблюдения и отката | [12.1](MASTER_DEVELOPMENT_PLAN.md#t12-1)–[12.8](MASTER_DEVELOPMENT_PLAN.md#t12-8) |

## Организационные

| № | Что нужно | Кто |
|---|---|---|
| 12 | Ответы на вопросы владельцу ([1.1](MASTER_DEVELOPMENT_PLAN.md#t1-1)) | Владелец |
| 13 | Регистрация компании и банковский счёт | Владелец |
| 14 | Проверка документов для семей и преподавателей | Юрист |
| 15 | Схема учёта, документы и налоги | Бухгалтер |
| 16 | Ответы государственных органов | Владелец, юрист |
| 17 | Выбор сервера, домена, почты и хранилища | Владелец |

Подробные вопросы и варианты лежат в закрытой части.

## Что не держит выпуск

Тёмная тема, отдельная загрузка кабинетов, уборка старых веток, сертификаты и публичный сайт.
