import {
  getTeacherAvailability,
  getTeacherCheckpoints,
  getTeacherEnrollments,
  getTeacherHomework,
  getTeacherJournal,
  getTeacherLesson,
  getTeacherMaterials,
  getTeacherMe,
  getTeacherSharedMaterials,
  getTeacherSkillMap,
  getTeacherStudentOverview,
  getTeacherToday,
  type ClientError,
  type TeacherEnrollmentDto,
  type TeacherHomeworkItemDto,
  type TeacherJournalItemDto,
  type TeacherSharedMaterialDto,
  type TeacherSkillDto,
  type TeacherTodayLessonDto,
} from '@online-school/api-contracts';
import { ok, type Result } from '@online-school/shared';
import { useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { write, type Request } from '../../api/client';
import { createCommand } from '../../api/command';
import { refreshAll, useData } from '../../api/data';
import type { Problem } from '../../api/errors';
import { notify } from '../../api/toasts';
import type { Tone } from '../../shared/ui';
import { addDays } from '../../shared/WeekGrid';
import type { Label } from '../labels';
import { schoolIso } from './hours';

/** The API gives lists by pages; a queue of work is only useful as a whole. */
async function allPages<T>(
  page: (cursor: {
    cursor?: string;
  }) => Promise<Result<{ items: T[]; nextCursor: string | null }, ClientError>>,
  most = 4,
): Promise<Result<{ items: T[]; more: boolean }, ClientError>> {
  const items: T[] = [];
  let cursor: string | null = null;
  for (let i = 0; i < most; i++) {
    const result = await page(cursor ? { cursor } : {});
    if (!result.ok) return result;
    items.push(...result.value.items);
    cursor = result.value.nextCursor;
    if (!cursor) break;
  }
  return ok({ items, more: cursor !== null });
}

export const useMe = () => useData('teacher/me', (o) => getTeacherMe(o));

/** Requests shared by several pages: one key means one answer for the whole cabinet. */
export const useEnrollments = () => useData('teacher/enrollments', (o) => getTeacherEnrollments(o));
export const useOverview = (enrollmentId: string | null) =>
  useData(enrollmentId && `teacher/overview/${enrollmentId}`, (o) =>
    getTeacherStudentOverview(enrollmentId!, o),
  );
export const useSkills = (enrollmentId: string | null) =>
  useData(enrollmentId && `teacher/skills/${enrollmentId}`, (o) =>
    getTeacherSkillMap(enrollmentId!, o),
  );
/** Lessons without a result, the oldest deadline first. */
export const useWaiting = () =>
  useData('teacher/journal/waiting', async (o) => {
    const result = await allPages((cursor) =>
      getTeacherJournal({ state: 'AWAITING_REPORT', limit: 50, ...cursor }, o),
    );
    return result.ok ? ok(result.value.items.reverse()) : result;
  });
/** The server filters by state but not by pupil: for one pupil more pages are read at once. */
export const useJournal = ({
  size,
  pages,
  state,
}: {
  size: number;
  pages: number;
  state?: TeacherJournalItemDto['state'];
}) =>
  useData(`teacher/journal/${state ?? 'all'}/${size}/${pages}`, (o) =>
    allPages(
      (cursor) => getTeacherJournal({ limit: size, ...(state && { state }), ...cursor }, o),
      pages,
    ),
  );
export const useHomework = () =>
  useData('teacher/homework', (o) =>
    allPages((cursor) => getTeacherHomework({ limit: 50, ...cursor }, o)),
  );
export const useCheckpoints = () =>
  useData('teacher/checkpoints', (o) =>
    allPages((cursor) => getTeacherCheckpoints({ limit: 50, ...cursor }, o)),
  );
export const useLibrary = () =>
  useData('teacher/materials', (o) =>
    allPages((cursor) => getTeacherMaterials({ limit: 50, ...cursor }, o)),
  );

export const useLesson = (lessonId: string | null) =>
  useData(lessonId && `teacher/lesson/${lessonId}`, (o) => getTeacherLesson(lessonId!, o));
export const useDay = (day: string | null) =>
  useData(day && `teacher/day/${day}`, (o) => getTeacherToday({ date: day! }, o));
export const useShared = (enrollmentId: string | null) =>
  useData(enrollmentId && `teacher/shared/${enrollmentId}`, (o) =>
    getTeacherSharedMaterials(enrollmentId!, o),
  );

export interface Access extends TeacherSharedMaterialDto {
  enrollment: TeacherEnrollmentDto;
}
/** Who sees which file: the API answers for one pupil, the library needs all of them. */
export const useAccess = (enrollments: TeacherEnrollmentDto[] | undefined) =>
  useData(
    enrollments ? `teacher/access/${enrollments.map((x) => x.enrollmentId).join()}` : null,
    async (o) => {
      const all = enrollments ?? [];
      const answers = await Promise.all(
        all.map((x) => getTeacherSharedMaterials(x.enrollmentId, o)),
      );
      const access: Access[] = [];
      for (const [i, answer] of answers.entries()) {
        if (!answer.ok) return answer;
        for (const x of answer.value.items)
          if (!x.revokedAt) access.push({ ...x, enrollment: all[i]! });
      }
      return ok(access);
    },
  );

/** The API answers for one day, so a week is seven questions asked at once. */
export const useWeek = (days: string[]) =>
  useData(`teacher/week/${days[0]}`, async (o) => {
    const answers = await Promise.all(days.map((date) => getTeacherToday({ date }, o)));
    const lessons: TeacherTodayLessonDto[] = [];
    for (const answer of answers) {
      if (!answer.ok) return answer;
      lessons.push(...answer.value.lessons);
    }
    return ok(lessons.sort((a, b) => a.startsAt.localeCompare(b.startsAt)));
  });
export const useFreeHours = (days: string[]) =>
  useData(`teacher/availability/${days[0]}`, (o) =>
    getTeacherAvailability(
      { from: schoolIso(days[0]!, '00:00'), to: schoolIso(addDays(days.at(-1)!, 1), '00:00') },
      o,
    ),
  );

export type Level = TeacherSkillDto['status'];
/** The pupil reads the same levels in the first person; the scale and the colours are common. */
export const LEVELS: Record<Level, { step: number; name: string; means: string; tone: Tone }> = {
  NOT_STUDIED: { step: 0, name: 'Впереди', means: 'ещё не начинали', tone: 'neutral' },
  FAMILIARIZING: { step: 1, name: 'Знакомится', means: 'разобрали на уроке', tone: 'blue' },
  PRACTICING: { step: 2, name: 'Практикует', means: 'решает с подсказками', tone: 'yellow' },
  APPLYING: { step: 3, name: 'Применяет', means: 'справляется без помощи', tone: 'teal' },
};
export const LEVEL_ORDER: Level[] = ['NOT_STUDIED', 'FAMILIARIZING', 'PRACTICING', 'APPLYING'];

const say = (text: string, tone: Tone): Label => ({ text, tone });
export const JOURNAL: Record<TeacherJournalItemDto['state'], Label> = {
  AWAITING_REPORT: say('Нужен результат', 'coral'),
  AWAITING_CONFIRMATION: say('Проверяет менеджер', 'yellow'),
  CONDUCTED: say('Проведён', 'teal'),
  CANCELLED: say('Не состоялся', 'neutral'),
  DISPUTED: say('Разбирают спор', 'violet'),
};
export const HOMEWORK: Record<TeacherHomeworkItemDto['state'], Label> = {
  AWAITING_REVIEW: say('Ждёт проверки', 'coral'),
  NEEDS_REVISION: say('На доработке', 'yellow'),
  NOT_SUBMITTED: say('Не сдано', 'blue'),
  REVIEWED: say('Принято', 'teal'),
  CANCELLED: say('Отменено', 'neutral'),
};

/** Lists of works and lessons name the pupil and the subject, not the enrollment. */
export const enrollmentOf = (
  all: TeacherEnrollmentDto[] | undefined,
  x: { studentId: string; subjectName: string },
) => all?.find((e) => e.studentId === x.studentId && e.subjectName === x.subjectName);

/**
 * Windows of a lesson and of a pupil open over any page and live in its address:
 * the page underneath, its filters and the way back stay as they were.
 */
export function useHere() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const here = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(search);
    for (const [name, value] of Object.entries(changes))
      if (value) next.set(name, value);
      else next.delete(name);
    const text = next.toString();
    return text ? `${pathname}?${text}` : pathname;
  };
  return {
    here,
    open: (changes: Record<string, string | null>) => navigate(here(changes)),
    close: (...names: string[]) =>
      navigate(here(Object.fromEntries(names.map((name) => [name, null]))), { replace: true }),
  };
}

export interface Step {
  /** The record the step changes: a repeated attempt does not touch the ones already saved. */
  key: string;
  input: unknown;
  request: Request<unknown>;
}
/** Several commands behind one button, e.g. five skills after one lesson. */
export function useSteps() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Problem>();
  const commands = useRef(new Map<string, ReturnType<typeof createCommand>>());
  /** Returns the keys that were saved; the first refusal stops the rest. */
  const run = async (steps: Step[], done: (count: number) => string) => {
    if (busy) return [];
    setBusy(true);
    setError(undefined);
    const saved: string[] = [];
    for (const step of steps) {
      let command = commands.current.get(step.key);
      if (!command) commands.current.set(step.key, (command = createCommand(write)));
      const result = await command(step.input, step.request);
      if (!result?.ok) {
        if (result) setError(result.error);
        break;
      }
      saved.push(step.key);
    }
    setBusy(false);
    refreshAll();
    if (saved.length) notify(done(saved.length));
    return saved;
  };
  return { busy, error, run };
}
