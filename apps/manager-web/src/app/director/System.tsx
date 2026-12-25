import {
  getComponentStatus,
  getQueueHealth,
  repeatFailedJob,
  type DeadOutboxStatus,
} from '@online-school/api-contracts';
import { useData } from '../../api/data';
import { KpiCard } from '../../shared/analytics';
import { fmtDateTime, plural } from '../../shared/format';
import { Empty } from '../../shared/ui';
import { FailedMail, useFailedMail } from '../FailedMail';
import { Act } from '../form';
import { PageHead } from '../parts';
import { Ready } from '../state';

/** What stopped, in the words of the academy. A topic that is not here shows its own name. */
const JOB: Record<string, string> = {
  'notification.deliver.v1': 'Отправка уведомления',
  'schedule.meet-operation.queued.v1': 'Комната Google Meet',
  'schedule.meet-oauth.revoke-deactivated.v1': 'Отключение Google у бывшего сотрудника',
  'schedule.outcome-overdue.v1': 'Напоминание о результате урока',
  'schedule.star-follow-up.v1': 'Звонок семье после первых уроков',
  'schedule.lesson.changed.v1': 'Сообщение об изменении урока',
  'schedule.trial.outcome.v1': 'Итог пробного урока',
  'document.issue.v1': 'Создание документа',
  'storage.upload-cleanup.v1': 'Удаление незавершённой загрузки',
  'file.access-revoked.v1': 'Закрытие доступа к файлу',
  'entitlement.granted.v1': 'Открытие оплаченных занятий',
  'finance.lead-first-payment.allocated.v1': 'Первая оплата по заявке',
  'manager.student.account-created.v1': 'Кабинет ученика создан',
  'manager.subscription.created.v1': 'Новый абонемент',
  'manager.subscription.renewed.v1': 'Продление абонемента',
  'manager.subscription.frozen.v1': 'Заморозка абонемента',
  'manager.subscription.unfrozen.v1': 'Окончание заморозки',
  'manager.subscription.expired.v1': 'Окончание абонемента',
};

const minutes = (seconds: number | null) => {
  if (seconds === null) return 'очередь пуста';
  const value = Math.floor(seconds / 60);
  return value
    ? `самое старое ждёт ${value} ${plural(value, 'минуту', 'минуты', 'минут')}`
    : 'самое старое ждёт меньше минуты';
};
export const useQueues = () => useData('system/queues', (o) => getQueueHealth(o));

/** Question of the screen: does the platform do its background work and what must be repeated by hand. */
export function System() {
  const queues = useQueues();
  const parts = useData('system/components', (o) => getComponentStatus(o));
  const mail = useFailedMail();
  const alive = parts.data?.worker === 'ok';
  return (
    <>
      <PageHead
        title="Работа системы"
        text="Письма, напоминания и сроки платформа выполняет сама. Здесь видно, что остановилось."
      />
      <Ready of={queues}>
        {(x) => (
          <>
            <div className="kpis">
              <KpiCard
                label="Обработчик заданий"
                value={parts.data ? (alive ? 'Работает' : 'Остановлен') : '—'}
                context={
                  parts.data?.workerLastSeenAt
                    ? `отвечал ${fmtDateTime(parts.data.workerLastSeenAt)}`
                    : 'ещё не отвечал'
                }
                tone={parts.data && !alive ? 'problem' : 'neutral'}
                color="teal"
              />
              <KpiCard
                label="Ждут выполнения"
                value={x.outbox.ready}
                context={minutes(x.outbox.oldestReadySeconds)}
                color="blue"
              />
              <KpiCard
                label="Задания остановились"
                value={x.outbox.dead}
                context={x.outbox.dead ? 'повторите из списка ниже' : 'всё выполнено'}
                tone={x.outbox.dead ? 'problem' : 'neutral'}
                color="coral"
              />
              <KpiCard
                label="Письма не дошли"
                value={mail.data ? mail.data.items.length : '—'}
                context={mail.data?.items.length ? 'проверьте адреса' : 'недоставленных нет'}
                tone={mail.data?.items.length ? 'problem' : 'neutral'}
                color="yellow"
              />
            </div>
            <section className="card section">
              <h2>Остановившиеся задания</h2>
              {x.latestDead.length ? (
                <div className="table-wrap">
                  <table className="data cards">
                    <thead>
                      <tr>
                        <th scope="col">Задание</th>
                        <th scope="col">Попыток</th>
                        <th scope="col">Остановилось</th>
                        <th scope="col">
                          <span className="sr-only">Действие</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {x.latestDead.map((job) => (
                        <Job key={job.id} job={job} />
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty title="Остановившихся заданий нет" text="Платформа всё выполняет сама." />
              )}
            </section>
          </>
        )}
      </Ready>
      <FailedMail />
    </>
  );
}

function Job({ job }: { job: DeadOutboxStatus }) {
  return (
    <tr>
      <td className="cell-main">
        <b>{JOB[job.topic] ?? job.topic}</b>
        <span className="sub">Код ошибки: {job.lastErrorCode ?? 'не записан'}</span>
      </td>
      <td data-label="Попыток" className="num">
        {job.attempts}
      </td>
      <td data-label="Остановилось" className="num">
        {fmtDateTime(job.failedAt)}
      </td>
      <td className="cell-wide r">
        {job.repeatable ? (
          <Act
            label="Повторить"
            run={(command) =>
              command.run(
                { id: job.id },
                (o) => repeatFailedJob(job.id, o),
                'Задание вернулось в очередь',
              )
            }
          />
        ) : (
          <span className="muted">Повторяется в своём разделе</span>
        )}
      </td>
    </tr>
  );
}
