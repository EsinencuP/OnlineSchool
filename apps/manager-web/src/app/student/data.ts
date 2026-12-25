import {
  getStudentHomework,
  getStudentReports,
  getStudentSkillMaps,
  getStudentSubjects,
  getStudentUpcomingLessons,
  type HomeworkItemDto,
  type SkillDto,
} from '@online-school/api-contracts';
import { useData } from '../../api/data';
import type { Tone } from '../../shared/ui';

/** Requests shared by several pages: one key means one answer for the whole cabinet. */
export const useUpcoming = () =>
  useData('student/lessons/upcoming', (o) => getStudentUpcomingLessons(o));
export const useHomework = () =>
  useData('student/homework', (o) => getStudentHomework({ pageSize: 100 }, o));
export const useSkillMaps = () => useData('student/skills', (o) => getStudentSkillMaps({}, o));
export const useReports = () =>
  useData('student/reports', (o) => getStudentReports({ pageSize: 50 }, o));
export const useSubjects = () => useData('student/subjects', (o) => getStudentSubjects(o));

export type Level = SkillDto['status'];
/** What a skill level means in the words of the academy rules, in the order of growth. */
export const LEVELS: Record<Level, { step: number; name: string; means: string; tone: Tone }> = {
  NOT_STUDIED: { step: 0, name: 'Впереди', means: 'ещё не начинали', tone: 'neutral' },
  FAMILIARIZING: { step: 1, name: 'Знакомлюсь', means: 'разобрали на уроке', tone: 'blue' },
  PRACTICING: { step: 2, name: 'Практикую', means: 'решаю с подсказками', tone: 'yellow' },
  APPLYING: { step: 3, name: 'Применяю', means: 'справляюсь без помощи', tone: 'teal' },
};
export const LEVEL_ORDER: Level[] = ['APPLYING', 'PRACTICING', 'FAMILIARIZING', 'NOT_STUDIED'];

/** The path goes from what is mastered to what is ahead; the API gives no other order of learning. */
export const alongPath = (skills: SkillDto[]) =>
  [...skills].sort(
    (a, b) =>
      LEVELS[b.status].step - LEVELS[a.status].step ||
      a.lastUpdatedAt.localeCompare(b.lastUpdatedAt),
  );
/** Studied right now: the skill that moved last among the ones between "met" and "mastered". */
export const currentSkill = (skills: SkillDto[]) =>
  skills
    .filter((x) => x.status === 'FAMILIARIZING' || x.status === 'PRACTICING')
    .sort((a, b) => b.lastUpdatedAt.localeCompare(a.lastUpdatedAt))[0];

export const needsWork = (x: HomeworkItemDto) =>
  x.status === 'NOT_SUBMITTED' || x.status === 'NEEDS_REVISION';
export const byDue = (a: HomeworkItemDto, b: HomeworkItemDto) =>
  (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9');
