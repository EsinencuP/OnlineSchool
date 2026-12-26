import {
  getManagerDashboard,
  getManagerOptions,
  listManagerLeads,
  listManagerSchedule,
  listManagerStudents,
  listManagerTasks,
  type ManagerLessonDto,
  type ManagerTaskDto,
} from '@online-school/api-contracts';
import { ok } from '@online-school/shared';
import { read, type Request } from '../../api/client';
import { useData } from '../../api/data';
import { dayKey, fmtDate, fmtDateTime } from '../../shared/format';
import type { Finder, Found } from '../../shared/Palette';
import { addDays } from '../../shared/WeekGrid';
import { label, LEAD_STAGE, PUPIL_STATUS } from '../labels';

export type TaskFilter = NonNullable<Parameters<typeof listManagerTasks>[0]>;

/** Requests shared by several pages: one key means one answer for the whole cabinet. */
export const useDashboard = () =>
  useData('manager/dashboard', (o) => getManagerDashboard(undefined, o));
const OPEN = { status: 'OPEN,IN_PROGRESS', limit: 100 } as TaskFilter;
export const useOpenTasks = () => useData('manager/tasks?open', (o) => listManagerTasks(OPEN, o));
export const useOptions = () => useData('manager/options', (o) => getManagerOptions(undefined, o));

const HOUR = 3_600_000;
/** One request covers at most 31 days, a page of a month has up to 42: it is read in parts. */
const PART = 21;
/** Lessons of the school days `from`–`to`, both included. */
export function useSchedule(from: string, to = from) {
  const whole: Request<ManagerLessonDto[]> = async (o) => {
    const parts: ReturnType<typeof listManagerSchedule>[] = [];
    for (let day = from; day <= to; day = addDays(day, PART)) {
      const last = addDays(day, PART - 1);
      // School midnight is two or three hours before the midnight of UTC; the extra hour is cut off.
      const range = {
        from: new Date(Date.parse(`${day}T00:00:00Z`) - 3 * HOUR).toISOString(),
        to: new Date(Date.parse(`${last < to ? last : to}T00:00:00Z`) + 22 * HOUR).toISOString(),
      };
      parts.push(listManagerSchedule(range, o));
    }
    const all = new Map<string, ManagerLessonDto>();
    for (const part of await Promise.all(parts))
      if (part.ok) for (const x of part.value) all.set(x.lessonId, x);
      else return part;
    return ok([...all.values()]);
  };
  const lessons = useData(`manager/schedule?${from}&${to}`, whole);
  const days = lessons.data?.filter((x) => dayKey(x.startsAt) >= from && dayKey(x.startsAt) <= to);
  return { ...lessons, data: days };
}

/** The schedule has no names of pupils, they come from the list of the portfolio. */
export function usePupilName() {
  const { data } = useOptions();
  return (x: ManagerLessonDto) =>
    data?.students.find((s) => s.id === x.studentId)?.label ??
    (x.trialBrief ? `Пробный, ${x.trialBrief.subjectName}` : 'Ученик');
}

/** What the family asked for or what happened, in one line. */
export function taskText({ payload: p }: ManagerTaskDto): string {
  switch (p.kind) {
    case 'RESCHEDULE_REQUEST':
      return `Урок ${fmtDateTime(p.currentStartsAt)}${p.studentComment ? `. ${p.studentComment}` : ''}`;
    case 'CHARGE_DISPUTE':
      return p.studentComment;
    case 'SUBSCRIPTION_EXPIRING':
      return `Оплачено до ${fmtDate(p.endsAt)}`;
    case 'GENERAL':
      return p.text;
    // The kind of the task says it all, the rest is in the request itself.
    default:
      return '';
  }
}
/** Nobody took it in time: only the director can give it back. */
export const escalated = (x: ManagerTaskDto) => x.status === 'OPEN' && Boolean(x.escalatedAt);
/** The answer is owed to a family that is waiting for a lesson or for money. */
export const urgent = (x: ManagerTaskDto) =>
  x.status === 'OPEN' && (x.type === 'RESCHEDULE_REQUEST' || x.type === 'CHARGE_DISPUTE');
/** A task about a request is done by the next step of the request itself. */
export const taskLink = (x: ManagerTaskDto) =>
  x.leadId ? `/manager/leads?lead=${x.leadId}` : `/manager/tasks?task=${x.taskId}`;

/** Zero from the server also means that nobody applied, so it is said in words. */
export const conversionText = (bp: number) =>
  bp
    ? `За 30 дней учениками стали ${(bp / 100).toLocaleString('ru-RU', { maximumFractionDigits: 1 })}% заявок.`
    : 'За 30 дней новых учеников из заявок нет.';

/** Search of the whole cabinet: pupils and requests of the portfolio by name or phone. */
export const findRecords: Finder = async (search, signal) => {
  const [pupils, leads] = await Promise.all([
    read((o) => listManagerStudents({ search, limit: 6 }, o), signal),
    read((o) => listManagerLeads({ search, limit: 6 }, o), signal),
  ]);
  if (!pupils.ok || !leads.ok) return null;
  return [
    ...pupils.value.items.map((x): Found => ({
      id: x.studentId,
      title: x.fullName,
      hint: `Ученик, ${label(PUPIL_STATUS, x.status).text.toLowerCase()}`,
      to: `/manager/students?student=${x.studentId}`,
    })),
    ...leads.value.items
      .filter((x) => x.stage !== 'CONVERTED')
      .map((x): Found => ({
        id: x.leadId,
        title: x.contactName,
        hint: `Заявка, ${label(LEAD_STAGE, x.stage).text.toLowerCase()}`,
        to: `/manager/leads?lead=${x.leadId}${x.stage === 'LOST' ? '&view=closed' : ''}`,
      })),
  ];
};
