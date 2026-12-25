import {
  getDirectorCommission,
  getDirectorDecisions,
  getDirectorMe,
  getDirectorUnresolvedFinance,
  getTeacherOnboarding,
  listDirectorEscalations,
  listDirectorPeriods,
  listDirectorStaff,
  listTeacherCandidates,
  type CandidateDto,
  type ClientError,
  type CommissionMonthDto,
  type DecisionItemDto,
  type EscalationDto,
  type SchoolRequestOptions,
  type StaffItemDto,
  type TeacherOnboardingDto,
} from '@online-school/api-contracts';
import { ok, type Result } from '@online-school/shared';
import { read, type Request } from '../../api/client';
import { useData } from '../../api/data';
import { byCursor } from '../../api/pages';
import type { Finder, Found } from '../../shared/Palette';
import { AVAILABILITY, CANDIDATE, CANDIDATE_STEP, label } from '../labels';

/** Requests shared by several pages: one key means one answer for the whole cabinet. */
export const useDirector = () => useData('director/me', (o) => getDirectorMe(o));
export const useStaff = () => useData('director/staff', (o) => listDirectorStaff(undefined, o));
export const useCandidates = () =>
  useData('teacher-candidates', (o) => listTeacherCandidates(undefined, o));
export const usePeriods = () => useData('director/periods', (o) => listDirectorPeriods(o));
export const useEscalations = (state: EscalationDto['state'], limit: number) =>
  useData(`director/escalations?${state}&${limit}`, (o) =>
    listDirectorEscalations({ state, limit }, o),
  );
/** Every open task: the queue of the director is never cut. */
export const useOpenEscalations = () =>
  useData('director/escalations?all', (o) =>
    byCursor((cursor) => listDirectorEscalations({ state: 'OPEN', limit: 50, ...cursor }, o), 20),
  );
/** Lessons without an agreed result, of one period or of the whole time. */
export const useUnresolved = (periodId?: string) =>
  useData(`director/unresolved?${periodId ?? ''}`, (o) =>
    getDirectorUnresolvedFinance(periodId ? { periodId } : undefined, o),
  );

/** Several requests as one answer: a failure of any part is a failure of the whole. */
async function together<T>(
  parts: ((o: SchoolRequestOptions) => Promise<Result<T, ClientError>>)[],
  options: SchoolRequestOptions,
): Promise<Result<T[], ClientError>> {
  const results = await Promise.all(parts.map((part) => part(options)));
  const values: T[] = [];
  for (const result of results) {
    if (!result.ok) return result;
    values.push(result.value);
  }
  return ok(values);
}

/** Kinds of the present rules. Payments and distributions belong to the former model of money. */
const KINDS = ['SCHEDULE_EXCEPTION', 'DISPUTE', 'REFUND_REQUEST'] as const;
export const useDecisions = () =>
  useData<DecisionItemDto[]>('director/decisions', async (o) => {
    const pages = await together(
      KINDS.map(
        (kind) => (options) =>
          byCursor((cursor) => getDirectorDecisions({ kind, limit: 50, ...cursor }, options), 20),
      ),
      o,
    );
    return pages.ok ? ok(pages.value.flatMap((x) => x.items)) : pages;
  });

export type TeacherMonth = CommissionMonthDto & { teacherId: string };
/** The commission is served per teacher, the total of the academy is their sum. */
export function useAcademyCommission(month: string, teachers: StaffItemDto[] | undefined) {
  const ids = teachers?.map((x) => x.id);
  const request: Request<TeacherMonth[]> = (o) =>
    together(
      (ids ?? []).map((teacherId) => async (options) => {
        const result = await getDirectorCommission({ teacherId, month }, options);
        return result.ok ? ok({ ...result.value, teacherId }) : result;
      }),
      o,
    );
  return useData(ids ? `director/commission/${month}/${ids.join()}` : null, request);
}
/** Papers of the working teachers: there is no list of those that wait for a check. */
export function useOnboarding(staff: StaffItemDto[] | undefined) {
  const ids = staff && teachersOf(staff).flatMap((x) => (x.active ? [x.id] : []));
  const request: Request<TeacherOnboardingDto[]> = (o) =>
    together(
      (ids ?? []).map((id) => (options) => getTeacherOnboarding(id, options)),
      o,
    );
  return useData(ids ? `director/onboarding/${ids.join()}` : null, request);
}

export const teachersOf = (staff: StaffItemDto[]) => staff.filter((x) => x.kind === 'TEACHER');
export const managersOf = (staff: StaffItemDto[]) => staff.filter((x) => x.kind === 'MANAGER');

export const STEPS = Object.keys(CANDIDATE_STEP);
/** The last result of each step counts, like on the server. */
export const stepResult = (x: CandidateDto, step: string) =>
  x.steps
    .filter((s) => s.step === step)
    .sort((a, b) => a.heldAt.localeCompare(b.heldAt))
    .at(-1);
export const passed = (x: CandidateDto) => STEPS.filter((s) => stepResult(x, s)?.passed).length;

/** What of the papers the director can decide now. */
export const paperWork = (x: TeacherOnboardingDto) => ({
  check:
    x.executorStatuses.filter((s) => s.state === 'PENDING').length +
    x.requisites.filter((r) => r.state === 'PENDING' && r.teacherConfirmedAt).length,
  admit: !x.admitted && !x.missing.length,
});

/** Search of the whole cabinet: people of the team and candidates. */
export const findPeople: Finder = async (search, signal) => {
  const [staff, candidates] = await Promise.all([
    read((o) => listDirectorStaff({ search }, o), signal),
    read((o) => listTeacherCandidates(undefined, o), signal),
  ]);
  if (!staff.ok || !candidates.ok) return null;
  const text = search.toLowerCase();
  return [
    ...staff.value.items.map((x): Found => ({
      id: x.id,
      title: x.fullName,
      hint: [
        x.kind === 'MANAGER' ? 'Менеджер' : 'Преподаватель',
        x.active
          ? x.managerLoad && label(AVAILABILITY, x.managerLoad.availability).text.toLowerCase()
          : 'доступ отключён',
      ]
        .filter(Boolean)
        .join(', '),
      to: `/director/team?${x.kind === 'TEACHER' ? 'tab=teachers&' : ''}person=${x.kind}:${x.id}`,
    })),
    ...candidates.value.items
      .filter((x) => x.fullName.toLowerCase().includes(text) && !x.teacherId)
      .map((x): Found => ({
        id: x.id,
        title: x.fullName,
        hint: `Кандидат, ${label(CANDIDATE, x.status).text.toLowerCase()}`,
        to: `/director/team?tab=candidates&candidate=${x.id}`,
      })),
  ];
};
