import type { EscalationDto } from '@online-school/api-contracts';
import {
  CalendarCheck,
  CalendarClock,
  CircleHelp,
  FileCheck,
  HandCoins,
  ListTodo,
  Scale,
  UserCheck,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import type { Problem } from '../../api/errors';
import { AttentionItem } from '../../shared/analytics';
import { dayKey, fmtDateTime, fmtMoney, plural, relative } from '../../shared/format';
import { useNow } from '../../shared/now';
import { Empty } from '../../shared/ui';
import { monthName } from '../commission';
import { AVAILABILITY, label, RECEIPT_QUESTION, TASK_TYPE } from '../labels';
import { useAllReceipts } from '../Payments';
import { ProblemNote, Skeleton } from '../state';
import {
  paperWork,
  passed,
  STEPS,
  useCandidates,
  useDecisions,
  useOpenEscalations,
  useOnboarding,
  usePeriods,
  useStaff,
  useUnresolved,
} from './data';

export type Group = 'lessons' | 'money' | 'tasks' | 'people';
export interface Job {
  id: string;
  group: Group;
  tone: 'problem' | 'warn' | 'info';
  icon: ReactNode;
  title: string;
  meta: string;
  to: string;
  action: string;
  /** Since when it waits. */
  at: string;
}
export const whyHere = (x: EscalationDto) =>
  x.reason === 'ACCEPT_TIMEOUT'
    ? 'Менеджер не взял задачу вовремя'
    : x.managerStatus === 'UNASSIGNED'
      ? 'У семьи нет менеджера'
      : `Менеджер: ${label(AVAILABILITY, x.managerStatus).text.toLowerCase()}`;

const DECISION = {
  SCHEDULE_EXCEPTION: [
    'lessons',
    'изменить урок в обход правил',
    <CalendarClock key="s" size={19} />,
  ],
  DISPUTE: ['money', 'вернуть списанное занятие', <Scale key="d" size={19} />],
  REFUND_REQUEST: ['money', 'семья просит вернуть деньги', <HandCoins key="r" size={19} />],
} as const;
const open = (id: string) => `/director/decisions?open=${id}`;
const RANK = { problem: 0, warn: 1, info: 2 };

/** A task without a type of its own is known only by its title. */
const taskText = (x: EscalationDto) => {
  const kind = label(TASK_TYPE, x.taskType).text;
  const text = kind === TASK_TYPE.GENERAL?.text ? x.title : kind;
  return text.charAt(0).toLowerCase() + text.slice(1);
};

/** Everything that stops until the director answers: urgent first, then the oldest. */
export function useWaiting() {
  const now = useNow();
  const staff = useStaff();
  const decisions = useDecisions();
  const escalations = useOpenEscalations();
  const unresolved = useUnresolved();
  const receipts = useAllReceipts('QUESTION');
  const candidates = useCandidates();
  const papers = useOnboarding(staff.data?.items);
  const periods = usePeriods();
  const parts = [decisions, escalations, unresolved, receipts, candidates, papers, periods];
  const since = (at: string) => `ждёт с ${fmtDateTime(at)}`;

  const jobs: Job[] = [
    ...(escalations.data?.items ?? []).map((x): Job => ({
      id: x.escalationId,
      group: 'tasks',
      tone: 'problem',
      icon: <ListTodo size={19} />,
      title: `${x.studentName ?? x.leadName ?? 'Семья'}: ${taskText(x)}`,
      meta: `${whyHere(x)}, передана вам ${relative(x.escalatedAt, now)}`,
      to: open(`task:${x.escalationId}`),
      action: 'Поручить',
      at: x.escalatedAt,
    })),
    ...(decisions.data ?? []).flatMap((x): Job[] => {
      const kind = DECISION[x.kind as keyof typeof DECISION];
      if (!kind) return [];
      return [
        {
          id: x.id,
          group: kind[0],
          tone: 'warn',
          icon: kind[2],
          title: `${x.studentName ?? 'Ученик'}: ${kind[1]}`,
          meta: `${x.requestedBy ?? 'Менеджер'} спрашивает, ${since(x.requestedAt)}`,
          to: open(`${x.kind}:${x.id}`),
          action: 'Решить',
          at: x.requestedAt,
        },
      ];
    }),
    ...(unresolved.data?.items ?? [])
      .filter((x) => x.kind === 'DISPUTED_LESSON')
      .map((x): Job => ({
        id: x.id,
        group: 'lessons',
        tone: 'warn',
        icon: <CircleHelp size={19} />,
        title: `${x.studentName ?? 'Ученик'}: состоялся ли урок`,
        meta: `Урок ${fmtDateTime(x.at)}, ${x.teacherName ?? 'преподаватель не указан'}`,
        to: open(`lesson:${x.id}`),
        action: 'Разобрать',
        at: x.at,
      })),
    ...(receipts.data?.items ?? []).flatMap((x): Job[] => {
      const question = x.questions.find((q) => !q.resolvedAt && q.directorRequired);
      if (!question) return [];
      return [
        {
          id: x.id,
          group: 'money',
          tone: 'warn',
          icon: <CircleHelp size={19} />,
          title: `${x.student.name}: вопрос по квитанции на ${fmtMoney(x.amount, x.currency)}`,
          meta: `${RECEIPT_QUESTION[question.kind]}. ${question.note}`,
          to: `/director/finance/payments?view=question&purchase=${x.allocations[0]?.purchaseId ?? ''}`,
          action: 'Ответить',
          at: question.openedAt,
        },
      ];
    }),
    ...(candidates.data?.items ?? [])
      .filter((x) => x.status === 'OPEN' && passed(x) === STEPS.length)
      .map((x): Job => ({
        id: x.id,
        group: 'people',
        tone: 'info',
        icon: <UserCheck size={19} />,
        title: `${x.fullName}: принять в команду?`,
        meta: `Все шаги пройдены. ${x.subjects.map((s) => s.name).join(', ')}`,
        to: `/director/team?tab=candidates&candidate=${x.id}`,
        action: 'Решить',
        at: x.createdAt,
      })),
    ...(papers.data ?? []).flatMap((x): Job[] => {
      const { check, admit } = paperWork(x);
      if (!check && !admit) return [];
      const waits = [...x.executorStatuses, ...x.requisites].filter((p) => p.state === 'PENDING');
      return [
        {
          id: x.id,
          group: 'people',
          tone: 'info',
          icon: <FileCheck size={19} />,
          title: check ? `${x.fullName}: проверить документы` : `${x.fullName}: допустить к урокам`,
          meta: check
            ? `${check} ${plural(check, 'документ ждёт', 'документа ждут', 'документов ждут')} проверки`
            : 'Все документы проверены',
          to: `/director/team?tab=teachers&person=TEACHER:${x.id}`,
          action: check ? 'Проверить' : 'Допустить',
          at: waits.map((p) => p.submittedAt).sort()[0] ?? now,
        },
      ];
    }),
    ...(periods.data?.items ?? [])
      .filter((x) => x.finished && !x.closedAt)
      .map((x): Job => ({
        id: x.id,
        group: 'money',
        tone: 'info',
        icon: <CalendarCheck size={19} />,
        title: `Закрыть период: ${monthName(dayKey(x.startsAt).slice(0, 7))}`,
        meta: x.blockers
          ? `Сначала нужны итоги ${x.blockers} ${plural(x.blockers, 'урока', 'уроков', 'уроков')}`
          : 'Все уроки с итогом',
        to: '/director/finance/periods',
        action: 'Открыть',
        at: x.endsAt,
      })),
  ].sort((a, b) => RANK[a.tone] - RANK[b.tone] || a.at.localeCompare(b.at));
  return {
    jobs,
    loading: parts.some((x) => x.data === undefined && !x.error),
    error: [staff, ...parts].find((x) => x.error)?.error,
    reload: () => [staff, ...parts].forEach((x) => x.reload()),
  };
}

export function Queue({
  of,
  jobs = of.jobs,
  first = Infinity,
}: {
  of: { jobs: Job[]; loading: boolean; error: Problem | undefined; reload: () => void };
  jobs?: Job[];
  /** How many rows are shown before the rest is asked for. */
  first?: number;
}) {
  const [all, setAll] = useState(false);
  const page = useLocation().pathname.endsWith('/decisions') ? 'decisions' : 'home';
  // A window on another page brings the reader back to this list.
  const back = (to: string) =>
    to.includes('?') && !to.startsWith('/director/decisions') ? `${to}&from=${page}` : to;
  if (of.loading && !jobs.length) return <Skeleton rows={6} />;
  return (
    <>
      <ProblemNote error={of.error} retry={of.reload} />
      {jobs.length > 0 && (
        <ul className="rows">
          {jobs
            .slice(0, all ? undefined : first)
            .map(({ id, tone, icon, title, meta, to, action }) => (
              <AttentionItem key={id} {...{ tone, icon, title, meta, action }} to={back(to)} />
            ))}
        </ul>
      )}
      {jobs.length > first && !all && (
        <button type="button" className="btn btn-sm" onClick={() => setAll(true)}>
          Показать ещё {jobs.length - first}
        </button>
      )}
      {!jobs.length && !of.error && (
        <Empty mood="done" title="Вас никто не ждёт" text="Новые вопросы появятся здесь сами." />
      )}
    </>
  );
}
