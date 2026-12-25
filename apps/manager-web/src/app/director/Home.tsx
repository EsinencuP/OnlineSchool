import { listDirectorManagerAvailability } from '@online-school/api-contracts';
import { Link } from 'react-router-dom';
import { useData } from '../../api/data';
import { HBarList, KpiCard } from '../../shared/analytics';
import { Chart } from '../../shared/Chart';
import { dayKey, fmtDate, fmtDayLong, plural } from '../../shared/format';
import { useNow } from '../../shared/now';
import { Avatar, Badge } from '../../shared/ui';
import { bani, fromBani, lei, monthParts, monthShort, useMonth } from '../commission';
import { useFailedMail } from '../FailedMail';
import { AVAILABILITY } from '../labels';
import { Mark, PageHead } from '../parts';
import { ProblemNote, Ready } from '../state';
import { managersOf, teachersOf, useAcademyCommission, useStaff, type TeacherMonth } from './data';
import { Queue, useWaiting } from './queue';
import { useQueues } from './System';

const sum = (all: number[]) => all.reduce((a, b) => a + b, 0);

/** Questions of the page: who waits for me, how the month goes, whether anything is broken. */
export function DirectorHome() {
  const now = useNow();
  const waiting = useWaiting();
  const staff = useStaff();
  const { current } = useMonth();
  const people = staff.data?.items;
  const teachers = people && teachersOf(people);
  const managers = people && managersOf(people);
  const months = useAcademyCommission(current, teachers);
  const queues = useQueues();
  const mail = useFailedMail();
  const broken =
    queues.data && mail.data ? queues.data.outbox.dead + mail.data.items.length : undefined;
  const lessons =
    months.data && sum(months.data.map((x) => monthParts(x)?.count ?? x.lines.length));
  return (
    <>
      <PageHead title="Обзор" text={fmtDayLong(now)} />
      <div className="kpis">
        <KpiCard
          label={`Комиссия за ${monthShort(current)}`}
          value={
            months.data
              ? lei(fromBani(sum(months.data.map((x) => bani(x.total))))).replace(' лей', '')
              : '—'
          }
          unit="лей"
          context={
            lessons !== undefined
              ? `${lessons} ${plural(lessons, 'занятие', 'занятия', 'занятий')}`
              : 'нет данных'
          }
          color="teal"
          to="/director/finance"
        />
        <KpiCard
          label="Ученики"
          value={managers ? sum(managers.map((x) => x.managerLoad?.students ?? 0)) : '—'}
          context="в портфелях менеджеров"
          color="blue"
          to="/director/team"
        />
        <KpiCard
          label="Уроки на 7 дней"
          value={teachers ? sum(teachers.map((x) => x.teacherLoad?.lessonsNext7Days ?? 0)) : '—'}
          context={
            teachers &&
            `у ${teachers.filter((x) => x.teacherLoad?.lessonsNext7Days).length} преподавателей`
          }
          color="yellow"
          to="/director/team?tab=teachers"
        />
        <KpiCard
          label="Сбои системы"
          value={broken ?? '—'}
          context={broken === undefined ? 'нет данных' : 'всё работает'}
          flag={broken ? 'есть неотправленное' : ''}
          color="coral"
          to="/director/system"
        />
      </div>
      <div className="cols-side home-cols">
        <div className="stack">
          <section className="card section">
            <div className="card-head">
              <h2>
                Ждут вашего решения{' '}
                {waiting.jobs.length > 0 && (
                  <span className="muted num">{waiting.jobs.length}</span>
                )}
              </h2>
              <Link to="/director/decisions" className="link small">
                Все решения
              </Link>
            </div>
            <Queue of={waiting} first={8} />
          </section>
          <section className="card section">
            <h2>Начислено по дням</h2>
            <ProblemNote error={staff.error} retry={staff.reload} />
            <Ready of={months} rows={4}>
              {(all) => <ByDay of={all} month={current} today={dayKey(now)} />}
            </Ready>
          </section>
        </div>
        <div className="stack">
          <Managers />
          <section className="card section">
            <div className="card-head">
              <h2>По преподавателям</h2>
              <Link to="/director/finance" className="link small">
                Весь месяц
              </Link>
            </div>
            <Ready of={months} rows={5}>
              {(all) => (
                <HBarList
                  label="Комиссия по преподавателям за месяц"
                  empty="В этом месяце начислений ещё нет"
                  rows={all
                    .filter((x) => x.lines.length)
                    .sort((a, b) => bani(b.total) - bani(a.total))
                    .map((x) => ({
                      key: x.teacherId,
                      label: x.teacherName,
                      value: Math.max(0, bani(x.total)),
                      display: lei(x.total),
                      to: `/director/finance?teacher=${x.teacherId}`,
                    }))}
                />
              )}
            </Ready>
          </section>
        </div>
      </div>
    </>
  );
}

/** Commission appears when the result of a lesson is confirmed, so a quiet day means no results. */
function ByDay({ of, month, today }: { of: TeacherMonth[]; month: string; today: string }) {
  const days = Array.from(
    { length: Number(today.slice(8)) },
    (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`,
  );
  const lines = of.flatMap((x) => x.lines);
  const on = days.map((day) => lines.filter((x) => dayKey(x.chargedAt) === day));
  return (
    <Chart
      label="Комиссия по дням"
      height={200}
      labels={days.map((x) => String(Number(x.slice(8))))}
      tipTitle={(i) => fmtDate(`${days[i]}T12:00:00Z`)}
      extra={(i) => {
        const count = on[i]!.length;
        return `${count} ${plural(count, 'занятие', 'занятия', 'занятий')}`;
      }}
      series={[
        {
          key: 'charged',
          name: 'Комиссия, лей',
          color: 'var(--teal)',
          type: 'bar',
          values: on.map((all) => sum(all.map((x) => bani(x.charged))) / 100),
          format: (v) => lei(v.toFixed(2)),
        },
      ]}
    />
  );
}

/** Who answers the families now. */
function Managers() {
  const staff = useStaff();
  const data = useData('director/managers', (o) => listDirectorManagerAvailability(o));
  return (
    <section className="card section">
      <div className="card-head">
        <h2>Менеджеры сейчас</h2>
        <Link to="/director/team" className="link small">
          Команда
        </Link>
      </div>
      <Ready of={data} rows={3}>
        {({ managers }) => (
          <ul className="rows">
            {managers.map((x) => {
              const load = staff.data?.items.find((s) => s.id === x.managerId)?.managerLoad;
              return (
                <li key={x.managerId}>
                  <Link className="row" to={`/director/team?person=MANAGER:${x.managerId}`}>
                    <Avatar name={x.fullName} />
                    <span className="grow">
                      <b>{x.fullName}</b>
                      <span className="row-sub">
                        {load
                          ? `${load.students} ${plural(load.students, 'ученик', 'ученика', 'учеников')}, ${load.openTasks} ${plural(load.openTasks, 'задача', 'задачи', 'задач')}`
                          : 'нагрузка не загрузилась'}
                      </span>
                      <span className="line">
                        <Mark map={AVAILABILITY} code={x.status} />
                        {Boolean(load?.openEscalations) && (
                          <Badge tone="coral">не взято вовремя: {load?.openEscalations}</Badge>
                        )}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Ready>
    </section>
  );
}
