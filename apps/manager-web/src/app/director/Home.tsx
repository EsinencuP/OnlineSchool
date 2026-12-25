import { getDirectorMe, listDirectorStaff } from '@online-school/api-contracts';
import { useData } from '../../api/data';
import { KpiCard } from '../../shared/analytics';
import { PageHead } from '../parts';
import { Ready } from '../state';
import { useFailedMail } from '../FailedMail';
import { useQueues } from './System';

/** Question of the screen: what waits for the director right now. */
export function DirectorHome() {
  const me = useData('director/me', (o) => getDirectorMe(o));
  const staff = useData('director/staff', (o) => listDirectorStaff(undefined, o));
  const queues = useQueues();
  const mail = useFailedMail();
  const stopped =
    queues.data && mail.data ? queues.data.outbox.dead + mail.data.items.length : undefined;
  return (
    <div className="stack">
      <PageHead title="Главная" text="Что ждёт решения сегодня." />
      <Ready of={me}>
        {(data) => (
          <div className="kpis">
            <KpiCard
              label="Ждут решения"
              value={data.pending.total}
              context={data.pending.total ? 'всего в очереди' : 'очередь пуста'}
              tone={data.pending.total ? 'problem' : 'neutral'}
              color="coral"
            />
            <KpiCard
              label="Оплаты на подтверждении"
              value={data.pending.payment}
              context="из общей очереди"
              color="blue"
            />
            <KpiCard
              label="Переданные задачи"
              value={data.openEscalations}
              context="никто не принял вовремя"
              tone={data.openEscalations ? 'problem' : 'neutral'}
              color="yellow"
            />
            <KpiCard
              label="Работают в команде"
              value={staff.data ? staff.data.items.filter((x) => x.active).length : '—'}
              context={staff.data ? `из ${staff.data.items.length}` : 'загружаем'}
              color="teal"
              to="/director/team"
            />
            <KpiCard
              label="Сбои системы"
              value={stopped ?? '—'}
              context={stopped ? 'задания и письма' : 'всё работает'}
              tone={stopped ? 'problem' : 'neutral'}
              color="coral"
              to="/director/system"
            />
          </div>
        )}
      </Ready>
    </div>
  );
}
