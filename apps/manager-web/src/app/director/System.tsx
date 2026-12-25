import {
  getComponentStatus,
  getQueueHealth,
  repeatFailedJob,
  type DeadOutboxStatus,
} from '@online-school/api-contracts';
import { useData } from '../../api/data';
import { KpiCard } from '../../shared/analytics';
import { fmtDateTime, plural } from '../../shared/format';
import { Badge, Empty } from '../../shared/ui';
import { FailedMail, useFailedMail } from '../FailedMail';
import { Act } from '../form';
import { PageHead, Section } from '../parts';
import { Ready } from '../state';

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
    <div className="stack">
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
            <Section title="Остановившиеся задания">
              {x.latestDead.length ? (
                <div className="table-wrap">
                  <table className="data">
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
            </Section>
          </>
        )}
      </Ready>
      <FailedMail />
    </div>
  );
}

function Job({ job }: { job: DeadOutboxStatus }) {
  return (
    <tr>
      <td>
        <b>{job.topic}</b>
        <div className="muted">{job.lastErrorCode ?? 'код ошибки не записан'}</div>
      </td>
      <td className="num">{job.attempts}</td>
      <td className="num">{fmtDateTime(job.failedAt)}</td>
      <td>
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
          <Badge tone="neutral">повторяется в своём разделе</Badge>
        )}
      </td>
    </tr>
  );
}
