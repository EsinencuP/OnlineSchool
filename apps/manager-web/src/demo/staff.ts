import type {
  CandidateDto,
  HandoverDto,
  StaffAccessDto,
  StaffCardDto,
  StaffItemDto,
  StatusChangeDto,
  TeacherOnboardingDto,
} from '@online-school/api-contracts';
import { author } from './families';
import { dayOf, isOpen, managerName, office } from './office';
import { notFound, refuse, type Call, type Routes } from './server';
import { teacherSlice } from './teacher';
import { byId, DAY, nextId, schoolTime, slice, uid, type World } from './world';

/** People of the academy as the director sees them: load, access, papers and the way in and out. */
type Kind = StaffItemDto['kind'];
type Papers = Pick<
  TeacherOnboardingDto,
  'admittedAt' | 'missing' | 'executorStatuses' | 'requisites' | 'contractId' | 'rules'
>;
interface Access {
  email: string;
  invitedUntil: string | null;
  joinedAt: string | null;
  lastSeenAt: string | null;
  startsOn: string | null;
}
interface StaffSlice {
  /** People who were invited but do not work yet: other cabinets must not offer them. */
  newcomers: { kind: Kind; id: string; name: string }[];
  off: Record<string, string>;
  history: Record<string, StatusChangeDto[]>;
  handovers: HandoverDto[];
  access: Record<string, Access>;
  candidates: CandidateDto[];
  papers: Record<string, Papers>;
}
const INVITE_MS = 3 * DAY;

export const staff = (world: World) =>
  slice<StaffSlice>(world, 'staff', () => {
    const now = new Date(world.createdAt);
    const at = (days: number, hour: number) => schoolTime(now, days, hour);
    const subject = (code: string) => {
      const x = world.subjects.find((s) => s.code === code)!;
      return { id: x.id, name: x.name };
    };
    const newcomer = { kind: 'TEACHER' as const, id: uid(42, 1), name: 'Виктор Чеботарь' };
    const access: StaffSlice['access'] = {};
    [...world.managers, ...world.teachers].forEach((x, i) => {
      const since = -120 - 34 * i;
      access[x.id] = {
        email: `staff${i + 1}@example.test`,
        invitedUntil: null,
        joinedAt: at(since, 11),
        lastSeenAt: at(i % 4 ? 0 : -1, 9 + (i % 5)),
        startsOn: dayOf(at(since + 5, 12)),
      };
    });
    access[newcomer.id] = {
      email: 'chebotar@example.test',
      invitedUntil: null,
      joinedAt: at(-2, 14),
      lastSeenAt: at(-1, 19),
      startsOn: null,
    };
    const step = (name: CandidateDto['steps'][number]['step'], days: number, note: string) => ({
      step: name,
      passed: true,
      note,
      heldAt: at(days, 12),
    });
    const candidate = (
      n: number,
      fullName: string,
      code: string,
      days: number,
      experience: string,
      steps: CandidateDto['steps'],
      extra: Partial<CandidateDto> = {},
    ): CandidateDto => ({
      id: uid(43, n),
      fullName,
      email: `candidate${n}@example.test`,
      phone: null,
      experience,
      subjects: [subject(code)],
      status: 'OPEN',
      decisionReason: null,
      decidedAt: null,
      teacherId: null,
      responsibleName: managerName(world, world.me.manager),
      createdAt: at(days, 10),
      steps,
      ...extra,
    });
    const paper = (person: string, days: number, state: 'PENDING' | 'VERIFIED', n: number) => ({
      id: uid(44, n),
      state,
      submittedBy: { fullName: person, teacher: true },
      submittedAt: at(days, 16),
      decidedAt: state === 'VERIFIED' ? at(days + 1, 11) : null,
      decisionReason: null,
    });
    const papers = (person: string, i: number, days: number, ready: boolean): Papers => {
      const done = ready ? ('VERIFIED' as const) : ('PENDING' as const);
      return {
        admittedAt: ready ? at(days + 3, 12) : null,
        missing: ready ? [] : ['EXECUTOR_STATUS', 'REQUISITES', 'CONTRACT'],
        contractId: ready ? uid(45, i) : null,
        executorStatuses: [
          {
            ...paper(person, days, done, 10 * i + 1),
            legalForm: 'Самостоятельная деятельность',
            activity: 'Частные уроки',
            registrationNumber: null,
            hasDocument: true,
            checkDueOn: ready ? dayOf(at(150 - 20 * i, 12)) : null,
            overdue: false,
          },
        ],
        requisites: [
          {
            ...paper(person, days, done, 10 * i + 2),
            teacherConfirmedAt: at(days, 17),
            beneficiaryName: person,
            accountNumber: `MD00DEMO00000000000000${String(i).padStart(2, '0')}`,
            bankName: 'Демо Банк',
          },
        ],
        rules: [],
      };
    };
    return {
      newcomers: [newcomer],
      off: {},
      history: {},
      handovers: [],
      access,
      candidates: [
        candidate(1, 'Алина Чеботару', 'ENGLISH', -9, 'Пять лет в языковом центре, экзамены.', [
          step('DOCUMENTS', -7, 'Диплом и справка в порядке.'),
          step('INTERVIEW', -4, 'Говорит спокойно и понятно, готова вести вечером.'),
          step('DEMO_LESSON', -1, 'Ученик говорил больше половины урока.'),
        ]),
        candidate(2, 'Денис Кирияк', 'PHYSICS', -5, 'Работает в лицее, ведёт кружок.', [
          step('DOCUMENTS', -3, 'Документы проверены.'),
        ]),
        candidate(
          3,
          newcomer.name,
          'IT',
          -20,
          'Разработчик, три года ведёт курсы Python.',
          [
            step('DOCUMENTS', -18, 'Документы проверены.'),
            step('INTERVIEW', -16, 'Хорошо объясняет простыми словами.'),
            step('DEMO_LESSON', -12, 'Урок по циклам, ученик написал игру.'),
          ],
          { status: 'ACCEPTED', decidedAt: at(-11, 12), teacherId: newcomer.id },
        ),
      ],
      papers: Object.fromEntries([
        ...world.teachers.map((x, i) => [x.id, papers(x.name, i + 1, -100 - 34 * i, true)]),
        [newcomer.id, papers(newcomer.name, 9, -2, false)],
      ]),
    };
  });

export const people = (world: World) => [
  ...world.managers.map((x) => ({ kind: 'MANAGER' as const, id: x.id, name: x.name })),
  ...world.teachers.map((x) => ({ kind: 'TEACHER' as const, id: x.id, name: x.name })),
  ...staff(world).newcomers,
];
const personHere = ({ world, params }: Call) =>
  people(world).find((x) => x.kind === params.kind && x.id === params.id) ??
  refuse(404, 'STAFF_NOT_FOUND');
const futureLessons = (world: World, teacherId: string, now: Date) =>
  world.lessons.filter(
    (x) =>
      x.teacherId === teacherId &&
      x.status !== 'CANCELLED' &&
      Date.parse(x.startsAt) >= now.getTime(),
  );
const openLeads = (world: World, managerId: string) =>
  office(world).leads.filter(
    (x) => x.managerId === managerId && !['CONVERTED', 'LOST'].includes(x.stage),
  );
const openTasks = (world: World, managerId: string) =>
  office(world).tasks.filter((x) => x.managerId === managerId && isOpen(x));

function item({ world, now }: Call, x: { kind: Kind; id: string; name: string }): StaffItemDto {
  const tasks = openTasks(world, x.id);
  const lessons = futureLessons(world, x.id, now);
  const off = staff(world).off[x.id] ?? null;
  return {
    kind: x.kind,
    id: x.id,
    fullName: x.name,
    active: !off,
    deactivatedAt: off,
    managerLoad:
      x.kind === 'MANAGER'
        ? {
            students: world.pupils.filter((p) => p.managerId === x.id && p.status !== 'ARCHIVED')
              .length,
            leads: openLeads(world, x.id).length,
            openTasks: tasks.length,
            openEscalations: tasks.filter((t) => t.escalation?.state === 'OPEN').length,
            availability: office(world).availability[x.id]?.status ?? 'AVAILABLE',
          }
        : null,
    teacherLoad:
      x.kind === 'TEACHER'
        ? {
            activeStudents: new Set(
              world.enrollments.filter((e) => e.teacherId === x.id).map((e) => e.pupilId),
            ).size,
            lessonsNext7Days: lessons.filter(
              (l) => Date.parse(l.startsAt) < now.getTime() + 7 * DAY,
            ).length,
            futureLessons: lessons.length,
          }
        : null,
  };
}
function card(call: Call, x: { kind: Kind; id: string; name: string }): StaffCardDto {
  const { world } = call;
  return {
    ...item(call, x),
    clients:
      x.kind === 'MANAGER'
        ? [
            ...world.pupils
              .filter((p) => p.managerId === x.id && p.status !== 'ARCHIVED')
              .map((p) => ({ kind: 'STUDENT' as const, id: p.id, name: p.name })),
            ...openLeads(world, x.id).map((l) => ({
              kind: 'LEAD' as const,
              id: l.id,
              name: l.name,
            })),
          ]
        : [],
    statusHistory: staff(world).history[x.id] ?? [],
    handovers: staff(world).handovers.filter(
      (h) => h.fromManagerId === x.id || h.toManagerId === x.id,
    ),
  };
}

function access(call: Call): StaffAccessDto {
  const { world, now } = call;
  const x = personHere(call);
  const own = staff(world).access[x.id]!;
  const closed = Boolean(staff(world).off[x.id]);
  const waiting = own.invitedUntil !== null && Date.parse(own.invitedUntil) > now.getTime();
  return {
    id: x.id,
    kind: x.kind,
    email: own.email,
    state: closed ? 'CLOSED' : own.joinedAt ? 'READY' : waiting ? 'INVITED' : 'INVITATION_NEEDED',
    canInvite: !closed && !own.joinedAt,
    invitationExpiresAt: own.joinedAt ? null : own.invitedUntil,
    joinedAt: own.joinedAt,
    lastSeenAt: own.lastSeenAt,
    startsOn: own.startsOn,
  };
}
const invitation = (call: Call, kind: Kind, id: string) => {
  const { world, now } = call;
  const own = staff(world).access[id]!;
  own.invitedUntil = new Date(now.getTime() + INVITE_MS).toISOString();
  const invitationId = nextId(world);
  return {
    id,
    kind,
    email: own.email,
    invitationId,
    token: `demo-${invitationId.slice(-6)}`,
    expiresAt: own.invitedUntil,
  };
};
const mailTaken = (world: World, email: string) =>
  Object.values(staff(world).access).some((x) => x.email === email);

function setStatus(action: StatusChangeDto['action']) {
  return (call: Call) => {
    const { world, body, now } = call;
    const x = personHere(call);
    const own = staff(world);
    const off = Boolean(own.off[x.id]);
    if (action === 'DEACTIVATED') {
      if (off) refuse(409, 'STAFF_ALREADY_INACTIVE');
      if (x.kind === 'MANAGER' && card(call, x).clients.length + openTasks(world, x.id).length)
        refuse(409, 'MANAGER_HAS_PORTFOLIO');
      if (x.kind === 'TEACHER' && futureLessons(world, x.id, now).length)
        refuse(409, 'TEACHER_HAS_FUTURE_LESSONS');
      own.off[x.id] = now.toISOString();
    } else {
      if (!off) refuse(409, 'STAFF_ALREADY_ACTIVE');
      delete own.off[x.id];
    }
    (own.history[x.id] ??= []).unshift({
      action,
      reason: body.reason,
      byDirectorName: author(call),
      changedAt: now.toISOString(),
    });
    return item(call, x);
  };
}

/** The family goes to another manager together with its open tasks. */
function move(call: Call, kind: HandoverDto['subjectKind'], id: string): HandoverDto {
  const { world, body, now } = call;
  const subject = kind === 'STUDENT' ? byId(world.pupils, id) : byId(office(world).leads, id);
  if (!subject) return refuse(404, `${kind}_NOT_FOUND`);
  const to = activeManager(world, body.managerId);
  if (subject.managerId === to.id) refuse(409, 'SAME_MANAGER');
  const tasks = office(world).tasks.filter(
    (x) => isOpen(x) && (kind === 'STUDENT' ? x.pupilId : x.leadId) === id,
  );
  for (const task of tasks) {
    task.managerId = to.id;
    task.version += 1;
  }
  const made: HandoverDto = {
    handoverId: nextId(world),
    subjectKind: kind,
    subjectId: id,
    fromManagerId: subject.managerId,
    fromManagerName: managerName(world, subject.managerId),
    toManagerId: to.id,
    toManagerName: to.name,
    movedTasks: tasks.length,
    comment: body.comment ?? null,
    handedOverAt: now.toISOString(),
  };
  subject.managerId = to.id;
  staff(world).handovers.unshift(made);
  return made;
}
const activeManager = (world: World, id: string) =>
  world.managers.find((x) => x.id === id && !staff(world).off[x.id]) ??
  refuse(422, 'MANAGER_NOT_FOUND');

const candidateHere = ({ world, params }: Call) => {
  const x = byId(staff(world).candidates, params.id!) ?? notFound();
  if (x.status !== 'OPEN') refuse(409, 'CANDIDATE_ALREADY_DECIDED');
  return x;
};
const STEPS = ['DOCUMENTS', 'INTERVIEW', 'DEMO_LESSON'] as const;

/** The shown teacher keeps own papers in own cabinet: a decision here is seen there. */
function papersOf(world: World, id: string): Papers {
  const own = staff(world).papers[id] ?? notFound();
  if (id === world.me.teacher) Object.assign(own, teacherSlice(world).papers);
  return own;
}
function onboarding({ world, params }: Call): TeacherOnboardingDto {
  const x = people(world).find((p) => p.kind === 'TEACHER' && p.id === params.id) ?? notFound();
  const papers = papersOf(world, x.id);
  return {
    id: x.id,
    fullName: x.name,
    admitted: papers.admittedAt !== null,
    ...papers,
  };
}
function decidePaper(
  { world, params, body, now }: Call,
  kind: 'executorStatuses' | 'requisites',
  id: string,
) {
  const own = papersOf(world, params.id!);
  const x = own[kind].find((p) => p.id === id) ?? notFound();
  if (x.state !== 'PENDING') refuse(409, 'PAPER_ALREADY_DECIDED');
  if (body.decision === 'REJECTED' && !body.reason) refuse(422, 'REASON_REQUIRED');
  for (const old of own[kind])
    if (body.decision === 'VERIFIED' && old.state === 'VERIFIED') old.state = 'REPLACED';
  x.state = body.decision;
  x.decidedAt = now.toISOString();
  x.decisionReason = body.reason ?? null;
  if (body.decision === 'VERIFIED')
    own.missing = own.missing.filter(
      (m) => m !== (kind === 'requisites' ? 'REQUISITES' : 'EXECUTOR_STATUS'),
    );
  return x;
}

export const staffRoutes: Routes = {
  'GET /director/staff': (call) => ({
    items: people(call.world)
      .map((x) => item(call, x))
      .filter(
        (x) =>
          (!call.query.get('kind') || x.kind === call.query.get('kind')) &&
          (!call.query.get('active') || String(x.active) === call.query.get('active')) &&
          x.fullName.toLowerCase().includes((call.query.get('search') ?? '').toLowerCase()),
      )
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'ru')),
  }),
  'GET /director/staff/:kind/:id': (call) => card(call, personHere(call)),
  'GET /director/staff/:kind/:id/access': access,
  'GET /director/managers/availability': ({ world }) => ({
    managers: world.managers
      .filter((x) => !staff(world).off[x.id])
      .map((x) => ({
        managerId: x.id,
        fullName: x.name,
        status: 'AVAILABLE',
        changedAt: null,
        ...office(world).availability[x.id],
      })),
  }),
  'POST /director/staff': (call) => {
    const { world, body } = call;
    const own = staff(world);
    const candidate = body.candidateId ? byId(own.candidates, body.candidateId) : undefined;
    if (body.kind === 'TEACHER' && candidate?.status !== 'ACCEPTED')
      refuse(409, 'CANDIDATE_NOT_ACCEPTED');
    if (mailTaken(world, body.email)) refuse(409, 'EMAIL_ALREADY_USED');
    const id = nextId(world);
    if (body.kind === 'MANAGER')
      world.managers.push({ id, name: body.fullName, phone: body.phone ?? '' });
    else own.newcomers.push({ kind: 'TEACHER', id, name: body.fullName });
    own.access[id] = {
      email: body.email,
      invitedUntil: null,
      joinedAt: null,
      lastSeenAt: null,
      startsOn: null,
    };
    own.papers[id] = {
      admittedAt: null,
      missing: ['EXECUTOR_STATUS', 'REQUISITES', 'CONTRACT', 'RULES', 'SECOND_FACTOR'],
      executorStatuses: [],
      requisites: [],
      contractId: null,
      rules: [],
    };
    if (candidate) candidate.teacherId = id;
    return invitation(call, body.kind, id);
  },
  'POST /director/staff/:kind/:id/invitation': (call) => {
    const x = personHere(call);
    const own = staff(call.world);
    if (own.off[x.id]) refuse(409, 'STAFF_ALREADY_INACTIVE');
    if (own.access[x.id]!.joinedAt) refuse(409, 'STAFF_ALREADY_JOINED');
    const email = call.body.email;
    if (email && email !== own.access[x.id]!.email) {
      if (mailTaken(call.world, email)) refuse(409, 'EMAIL_ALREADY_USED');
      own.access[x.id]!.email = email;
    }
    return invitation(call, x.kind, x.id);
  },
  'POST /director/staff/:kind/:id/deactivate': setStatus('DEACTIVATED'),
  'POST /director/staff/:kind/:id/reactivate': setStatus('REACTIVATED'),
  'POST /director/staff/MANAGER/:id/portfolio': (call) => {
    const { world, body } = call;
    const from = byId(world.managers, call.params.id!) ?? refuse(404, 'STAFF_NOT_FOUND');
    if (from.id === body.managerId) refuse(409, 'SAME_MANAGER');
    const to = activeManager(world, body.managerId);
    const { clients } = card(call, { kind: 'MANAGER', id: from.id, name: from.name });
    const moved = clients.map((x) => move(call, x.kind, x.id).movedTasks);
    const rest = openTasks(world, from.id);
    for (const task of rest) task.managerId = to.id;
    const students = clients.filter((x) => x.kind === 'STUDENT').length;
    return {
      fromManagerId: from.id,
      toManagerId: to.id,
      students,
      leads: clients.length - students,
      tasks: moved.reduce((a, b) => a + b, 0) + rest.length,
    };
  },
  'POST /director/staff/TEACHER/:id/start': ({ world, params, body, now }) => {
    const own = staff(world);
    const x = own.access[params.id!] ?? refuse(404, 'STAFF_NOT_FOUND');
    if (own.off[params.id!]) refuse(409, 'STAFF_ALREADY_INACTIVE');
    if (x.startsOn) refuse(409, 'TEACHER_ALREADY_STARTED');
    if (body.startsOn > dayOf(new Date(now.getTime() + 31 * DAY).toISOString()))
      refuse(422, 'START_DATE_INVALID');
    x.startsOn = body.startsOn;
    return { id: nextId(world), teacherId: params.id, startsOn: body.startsOn };
  },
  'POST /director/students/:studentId/manager': (call) =>
    move(call, 'STUDENT', call.params.studentId!),
  'POST /director/leads/:leadId/manager': (call) => move(call, 'LEAD', call.params.leadId!),
  'GET /director/handovers': ({ world, query }) => ({
    items: staff(world).handovers.filter(
      (x) =>
        (!query.get('studentId') || x.subjectId === query.get('studentId')) &&
        (!query.get('leadId') || x.subjectId === query.get('leadId')),
    ),
  }),

  'GET /teacher-candidates': ({ world, query }) => ({
    items: staff(world)
      .candidates.filter((x) => !query.get('status') || x.status === query.get('status'))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  }),
  'POST /teacher-candidates': (call) => {
    const { world, body, now } = call;
    const own = staff(world);
    if (own.candidates.some((x) => x.email === body.email && x.status === 'OPEN'))
      refuse(409, 'CANDIDATE_ALREADY_OPEN');
    if (mailTaken(world, body.email)) refuse(409, 'EMAIL_ALREADY_USED');
    const made: CandidateDto = {
      id: nextId(world),
      fullName: body.fullName,
      email: body.email,
      phone: body.phone ?? null,
      experience: body.experience ?? null,
      subjects: world.subjects
        .filter((x) => body.subjectIds.includes(x.id))
        .map((x) => ({ id: x.id, name: x.name })),
      status: 'OPEN',
      decisionReason: null,
      decidedAt: null,
      teacherId: null,
      responsibleName: author(call),
      createdAt: now.toISOString(),
      steps: [],
    };
    own.candidates.push(made);
    return made;
  },
  'POST /teacher-candidates/:id/steps': (call) => {
    const x = candidateHere(call);
    if (Date.parse(call.body.heldAt) > call.now.getTime()) refuse(422, 'INVALID_DATE');
    x.steps.push(call.body);
    return x;
  },
  'POST /director/teacher-candidates/:id/decision': (call) => {
    const x = candidateHere(call);
    const { decision, reason } = call.body;
    if (decision === 'REJECTED' && !reason) refuse(422, 'REASON_REQUIRED');
    const passed = (step: string) => x.steps.filter((s) => s.step === step).at(-1)?.passed;
    if (decision === 'ACCEPTED' && !STEPS.every(passed)) refuse(409, 'CANDIDATE_STEPS_INCOMPLETE');
    x.status = decision;
    x.decisionReason = reason ?? null;
    x.decidedAt = call.now.toISOString();
    return x;
  },

  'GET /teachers/:id/onboarding': onboarding,
  'POST /director/teachers/:id/executor-statuses/:statusId/decision': (call) => {
    const x = decidePaper(call, 'executorStatuses', call.params.statusId!);
    if ('checkDueOn' in x) x.checkDueOn = call.body.checkDueOn ?? null;
    return x;
  },
  'POST /director/teachers/:id/requisites/:requisitesId/decision': (call) =>
    decidePaper(call, 'requisites', call.params.requisitesId!),
  'POST /director/teachers/:id/admission': (call) => {
    const { world, params, now } = call;
    const own = papersOf(world, params.id!);
    if (own.admittedAt) refuse(409, 'TEACHER_ALREADY_ADMITTED');
    if (own.missing.length) refuse(409, 'TEACHER_NOT_READY');
    own.admittedAt = now.toISOString();
    return { id: nextId(world), teacherId: params.id, admittedAt: own.admittedAt };
  },
};
