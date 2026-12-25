import {
  getManagerAvailability,
  getManagerDashboard,
  setManagerAvailability,
  type SetManagerAvailabilityDto,
} from '@online-school/api-contracts';
import { useCommand } from '../../api/command';
import { useData } from '../../api/data';
import { KpiCard, Segmented } from '../../shared/analytics';
import { fmtDateTime, fmtDay, plural } from '../../shared/format';
import { Badge, Empty } from '../../shared/ui';
import { FailedMail } from '../FailedMail';
import { PageHead, Section } from '../parts';
import { useReceipts } from '../Payments';
import { ProblemNote, Ready } from '../state';

type Status = SetManagerAvailabilityDto['status'];

/** Question of the screen: whom to answer and what to finish today. */
export function ManagerHome() {
  const receipts = useReceipts('CHECKING');
  const data = useData('manager/dashboard', (o) => getManagerDashboard(undefined, o));
  return (
    <div className="stack">
      <PageHead title="Сегодня" text="Ваши заявки, ученики и задачи.">
        <Availability />
      </PageHead>
      <Ready of={data}>
        {(x) => (
          <>
            <div className="kpis">
              <KpiCard
                label="Новые заявки"
                value={x.leads.countsByStage.NEW}
                context={`сегодня пришло ${x.leads.createdToday}`}
                color="yellow"
                to="/manager/leads"
              />
              <KpiCard
                label="Просроченные задачи"
                value={x.overdueTasks.count}
                context={x.overdueTasks.count ? 'сделайте их первыми' : 'всё вовремя'}
                tone={x.overdueTasks.count ? 'problem' : 'neutral'}
                color="coral"
                to="/manager/tasks?overdue=1"
              />
              <KpiCard
                label="Оплаты ждут проверки"
                value={receipts.data?.total ?? '—'}
                context={receipts.data?.total ? 'откройте занятия' : 'все проверены'}
                color="blue"
                to="/manager/payments"
              />
              <KpiCard
                label="Активные ученики"
                value={x.students.active}
                context={`на паузе ${x.students.frozen}`}
                color="teal"
                to="/manager/students"
              />
            </div>
            <div className="two-col">
              <Section title="Ближайшие уроки">
                {x.upcomingLessons.map((l) => (
                  <div className="line" key={l.lessonId}>
                    <b className="num">{fmtDateTime(l.startsAt)}</b>
                    <span>
                      {l.studentName}, {l.teacherName}
                    </span>
                    {!l.hasMeetLink && <Badge tone="coral">нет ссылки</Badge>}
                  </div>
                ))}
                {!x.upcomingLessons.length && (
                  <Empty title="Уроков нет" text="В ближайшие сутки занятий не назначено." />
                )}
              </Section>
              <Section title="Скоро закончится период">
                {x.expiringSubscriptions.map((s) => (
                  <div className="line" key={s.subscriptionId}>
                    <b>{s.studentName}</b>
                    <span>
                      до {fmtDay(s.endsAt)}, осталось {s.remainingLessons}{' '}
                      {plural(s.remainingLessons, 'урок', 'урока', 'уроков')}
                    </span>
                  </div>
                ))}
                {!x.expiringSubscriptions.length && (
                  <Empty title="Никто не заканчивает" text="На этой неделе продлевать некого." />
                )}
              </Section>
            </div>
          </>
        )}
      </Ready>
      <FailedMail quiet />
    </div>
  );
}

function Availability() {
  const data = useData('manager/availability', (o) => getManagerAvailability(o));
  const command = useCommand();
  if (!data.data) return null;
  return (
    <div>
      <Segmented<Status>
        label="Принимаю новые обращения"
        value={data.data.status}
        onChange={(status) => {
          if (command.busy || status === data.data?.status) return;
          void command.run({ status }, (o) => setManagerAvailability({ status }, o));
        }}
        options={[
          ['AVAILABLE', 'На связи'],
          ['UNAVAILABLE', 'Занят'],
          ['OFF_SHIFT', 'Не на смене'],
        ]}
      />
      <ProblemNote error={command.error} />
    </div>
  );
}
