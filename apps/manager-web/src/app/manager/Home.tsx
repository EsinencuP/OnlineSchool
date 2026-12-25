import {
  getManagerAvailability,
  setManagerAvailability,
  type FamilyReceiptDto,
  type ManagerDashboardDto,
  type ManagerTaskDto,
  type SetManagerAvailabilityDto,
} from '@online-school/api-contracts';
import {
  CalendarClock,
  CircleHelp,
  Hourglass,
  Link2Off,
  ListTodo,
  MessageSquareWarning,
  Phone,
  ReceiptText,
  UserSearch,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useCommand } from '../../api/command';
import { useData } from '../../api/data';
import type { Problem } from '../../api/errors';
import { AttentionItem, KpiCard, Segmented } from '../../shared/analytics';
import {
  dayKey,
  fmtDate,
  fmtDayLong,
  fmtMoney,
  fmtTime,
  plural,
  relative,
} from '../../shared/format';
import { dayName, useNow } from '../../shared/now';
import { Avatar, Badge, Empty } from '../../shared/ui';
import { FailedMail } from '../FailedMail';
import { label, LEAD_STAGE, RECEIPT_QUESTION, TASK_TYPE } from '../labels';
import { PageHead } from '../parts';
import { useAllReceipts } from '../Payments';
import { ProblemNote, Ready, Skeleton } from '../state';
import {
  escalated,
  taskLink,
  taskText,
  useDashboard,
  useOpenTasks,
  usePupilName,
  useSchedule,
  conversionText,
} from './data';
import { LessonState, noLink } from './Lesson';

type Status = SetManagerAvailabilityDto['status'];

/** Questions of the page: whom to answer first, what goes on today, whose lessons run out. */
export function ManagerHome() {
  const now = useNow();
  const today = dayKey(now);
  const dashboard = useDashboard();
  const tasks = useOpenTasks();
  const checking = useAllReceipts('CHECKING');
  const questions = useAllReceipts('QUESTION');
  const lessons = useSchedule(today);
  const mine = tasks.data?.items.filter((x) => !escalated(x) && x.approvalStatus === 'NONE');
  const due = mine?.filter((x) => x.isOverdue || dayKey(x.dueAt) <= today);
  const late = due?.filter((x) => x.isOverdue).length ?? 0;
  const day = lessons.data?.filter((x) => x.status !== 'CANCELLED');
  const unlinked = day?.filter((x) => noLink(x, now)).length ?? 0;
  const parts = [tasks, dashboard, checking, questions];
  return (
    <>
      <PageHead title="Сегодня" text={fmtDayLong(now)}>
        <Availability />
      </PageHead>
      <div className="kpis">
        <KpiCard
          label="Дела на сегодня"
          value={due?.length ?? '—'}
          context={due && 'все в срок'}
          flag={late ? `${late} ${plural(late, 'просрочено', 'просрочены', 'просрочено')}` : ''}
          color="coral"
          to="/manager/tasks"
        />
        <KpiCard
          label="Новые заявки"
          value={dashboard.data?.leads.countsByStage.NEW ?? '—'}
          context={dashboard.data && `сегодня пришло ${dashboard.data.leads.createdToday}`}
          color="yellow"
          to="/manager/leads"
        />
        <KpiCard
          label="Проверить оплату"
          value={checking.data?.total ?? '—'}
          context={checking.data && (checking.data.total ? 'ждут сверки' : 'всё проверено')}
          color="blue"
          to="/manager/payments"
        />
        <KpiCard
          label="Уроки сегодня"
          value={day?.length ?? '—'}
          context={day && 'все со ссылками'}
          flag={unlinked ? `${unlinked} без ссылки` : ''}
          color="teal"
          to="/manager/schedule"
        />
      </div>
      <div className="cols-side home-cols">
        <div className="stack">
          <section className="card section">
            <h2>Сделать сейчас</h2>
            <Queue
              loading={parts.some((x) => !x.data && !x.error)}
              error={parts.find((x) => x.error)?.error}
              reload={() => parts.forEach((x) => x.reload())}
              jobs={[
                ...taskJobs(due ?? [], now),
                ...linkJobs(dashboard.data),
                ...receiptJobs(checking.data?.items ?? [], questions.data?.items ?? []),
              ]}
            />
          </section>
          {dashboard.data && <Funnel of={dashboard.data.leads} />}
        </div>
        <div className="stack">
          <Day of={lessons} now={now} />
          <Ready of={dashboard} rows={3}>
            {(x) => <Expiring of={x.expiringSubscriptions} now={now} />}
          </Ready>
        </div>
      </div>
      <FailedMail quiet />
    </>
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

interface Job {
  id: string;
  tone: 'problem' | 'warn' | 'info';
  icon: ReactNode;
  title: string;
  meta: string;
  to: string;
  action: string;
}
const TASK_ICON: Record<string, ReactNode> = {
  LEAD_FOLLOWUP: <Phone size={19} />,
  ASSIGN_TEACHER: <UserSearch size={19} />,
  RESCHEDULE_REQUEST: <CalendarClock size={19} />,
  CHARGE_DISPUTE: <MessageSquareWarning size={19} />,
  SUBSCRIPTION_EXPIRING: <Hourglass size={19} />,
  GENERAL: <ListTodo size={19} />,
};

function taskJobs(tasks: ManagerTaskDto[], now: string): Job[] {
  // Two tasks of one request are done in the same window: the earlier one is enough here.
  const first = tasks.filter(
    (x, i) => !x.leadId || tasks.findIndex((y) => y.leadId === x.leadId) === i,
  );
  return first.map((x) => ({
    id: x.taskId,
    tone: x.isOverdue ? 'problem' : 'warn',
    icon: TASK_ICON[x.type],
    title:
      x.type === 'GENERAL'
        ? x.studentName
        : `${x.studentName}: ${label(TASK_TYPE, x.type).text.toLowerCase()}`,
    meta: [`${x.isOverdue ? 'Срок был' : 'Срок'} ${relative(x.dueAt, now)}`, taskText(x)]
      .filter(Boolean)
      .join('. '),
    to: taskLink(x),
    action: 'Открыть',
  }));
}
const linkJobs = (dashboard: ManagerDashboardDto | undefined): Job[] =>
  (dashboard?.upcomingLessons ?? [])
    .filter((x) => !x.hasMeetLink)
    .map((x) => ({
      id: x.lessonId,
      tone: 'warn',
      icon: <Link2Off size={19} />,
      title: `${x.studentName}: у урока нет ссылки`,
      meta: `Начало в ${fmtTime(x.startsAt)}, ${x.teacherName}`,
      to: `/manager/schedule?day=${dayKey(x.startsAt)}&lesson=${x.lessonId}`,
      action: 'Добавить',
    }));
const receiptJobs = (checking: FamilyReceiptDto[], questions: FamilyReceiptDto[]): Job[] => [
  ...checking.map((x): Job => ({
    id: x.id,
    tone: 'info',
    icon: <ReceiptText size={19} />,
    title: `${x.student.name}: проверить ${fmtMoney(x.amount, x.currency)}`,
    meta: `Платёж ${fmtDate(x.paidOn)} преподавателю, ${x.teacher.name}`,
    to: `/manager/payments?purchase=${x.allocations[0]?.purchaseId ?? ''}`,
    action: 'Сверить',
  })),
  ...questions.flatMap((x): Job[] => {
    const open = x.questions.find((q) => !q.resolvedAt);
    if (!open || open.directorRequired) return [];
    return [
      {
        id: x.id,
        tone: 'info',
        icon: <CircleHelp size={19} />,
        title: `${x.student.name}: вопрос по квитанции`,
        meta: `${RECEIPT_QUESTION[open.kind]}. ${open.note}`,
        to: `/manager/payments?view=question&purchase=${x.allocations[0]?.purchaseId ?? ''}`,
        action: 'Ответить',
      },
    ];
  }),
];

const SHOWN = 8;
/** One line of work: overdue first, then what cannot wait until tomorrow, then the money. */
function Queue({
  jobs,
  loading,
  error,
  reload,
}: {
  jobs: Job[];
  /** The queue comes from several requests: it is empty only when all of them have answered so. */
  loading: boolean;
  error: Problem | undefined;
  reload: () => void;
}) {
  const [all, setAll] = useState(false);
  if (loading && !jobs.length) return <Skeleton rows={6} />;
  return (
    <>
      <ProblemNote error={error} retry={reload} />
      {jobs.length > 0 && (
        <ul className="rows">
          {jobs.slice(0, all ? undefined : SHOWN).map(({ id, ...x }) => (
            <AttentionItem key={id} {...x} />
          ))}
        </ul>
      )}
      {!jobs.length && !error && (
        <Empty mood="done" title="Всё сделано" text="Новые дела появятся здесь сами." />
      )}
      {jobs.length > SHOWN && !all && (
        <button type="button" className="btn btn-sm" onClick={() => setAll(true)}>
          Показать ещё {jobs.length - SHOWN}
        </button>
      )}
    </>
  );
}

function Day({ of, now }: { of: ReturnType<typeof useSchedule>; now: string }) {
  const name = usePupilName();
  return (
    <section className="card section">
      <div className="card-head">
        <h2>Уроки дня</h2>
        <Link to="/manager/schedule" className="link small">
          Расписание
        </Link>
      </div>
      <Ready of={of} rows={5}>
        {(items) =>
          items.length ? (
            <ol className="day-line">
              {items.map((x) => (
                <li key={x.lessonId} className={x.endsAt <= now ? 'past' : ''}>
                  <Link to={`/manager/schedule?lesson=${x.lessonId}`}>
                    <b className="num">{fmtTime(x.startsAt)}</b>
                    <span>
                      <b>{name(x)}</b>
                      <span className="row-sub">{x.teacherName}</span>
                      <LessonState of={x} now={now} />
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          ) : (
            <Empty title="Сегодня уроков нет" text="Ближайшие дни видны в расписании." />
          )
        }
      </Ready>
    </section>
  );
}

const PATH = ['NEW', 'IN_PROGRESS', 'TRIAL', 'AWAITING_PAYMENT'] as const;
function Funnel({ of }: { of: ManagerDashboardDto['leads'] }) {
  return (
    <section className="card section home-funnel">
      <div className="card-head">
        <h2>Путь заявок</h2>
        <Link to="/manager/leads" className="link small">
          Все заявки
        </Link>
      </div>
      <ol className="pipeline">
        {PATH.map((stage) => {
          const { text, tone } = label(LEAD_STAGE, stage);
          return (
            <li key={stage} className={`tone-${tone}`}>
              <b className="num">{of.countsByStage[stage]}</b>
              <span>{text}</span>
            </li>
          );
        })}
      </ol>
      <p>
        {conversionText(of.conversion30dBp)} Пробных уроков сегодня:{' '}
        <b className="num">{of.trialsToday}</b>.
      </p>
    </section>
  );
}

function Expiring({ of, now }: { of: ManagerDashboardDto['expiringSubscriptions']; now: string }) {
  return (
    <section className="card section">
      <h2>Скоро закончится период</h2>
      {of.length ? (
        <ul className="rows">
          {of.map((x) => (
            <li key={x.subscriptionId}>
              <Link className="row" to={`/manager/students?student=${x.studentId}&tab=money`}>
                <Avatar name={x.studentName} />
                <span className="grow">
                  <b>{x.studentName}</b>
                  <span className="row-sub">
                    {dayName(x.endsAt, now) === fmtDayLong(x.endsAt)
                      ? `до ${fmtDate(x.endsAt)}`
                      : `последний день ${dayName(x.endsAt, now)}`}
                  </span>
                </span>
                <Badge tone={x.remainingLessons ? 'yellow' : 'coral'}>
                  {x.remainingLessons
                    ? `${x.remainingLessons} ${plural(x.remainingLessons, 'урок', 'урока', 'уроков')}`
                    : 'уроков нет'}
                </Badge>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Empty mood="done" title="Продлевать некого" text="На этой неделе все периоды действуют." />
      )}
    </section>
  );
}
