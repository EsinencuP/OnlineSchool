import type {
  ContactDto,
  LeadDto,
  LeadListItemDto,
  ManagerDashboardDto,
  ManagerLessonDto,
  ManagerSubscriptionDto,
  ManagerTaskDto,
  StudentCardDto,
  StudentListItemDto,
  TeacherDirectoryItemDto,
  TeacherWindowDto,
} from '@online-school/api-contracts';
import { enrollmentsOf, familyRoutes, planOf, pupilHere, pupilsOf, teacherOf } from './families';
import {
  closeTask,
  CURRENCY,
  dayOf,
  isOpen,
  isOverdue,
  LESSON_PRICE,
  managerName,
  money,
  moveLead,
  newTask,
  office,
  receiptState,
  type Change,
  type Lead,
  type Task,
} from './office';
import { notFound, refuse, type Call, type Routes } from './server';
import {
  byId,
  DAY,
  HOUR,
  nextId,
  schoolTime,
  schoolWeekday,
  type Lesson,
  type Pupil,
  type World,
} from './world';

const FREE_MOVE_HOURS = 24;
const LEAD_MS = 60 * 60_000;
const TRIAL_MIN = 50;
const EXPIRING_DAYS = 7;

const iso = (t: number) => new Date(t).toISOString();
const mask = (phone: string | null) => (phone ? `••• ${phone.replace(/\D/g, '').slice(-3)}` : null);
/** The cursor of the demo is the number of rows already shown. */
function cursorPage<T>(all: T[], query: URLSearchParams, size = 25) {
  const from = Number(query.get('cursor') ?? 0);
  const to = from + Number(query.get('limit') ?? size);
  return { items: all.slice(from, to), nextCursor: to < all.length ? String(to) : null };
}
const version = (own: { version: number }, sent: number, code: string) => {
  if (own.version !== sent) refuse(409, code);
};

// ---- lessons ----

const subjectName = (world: World, id: string) => byId(world.subjects, id)!.name;
const lessonsHere = (call: Call) => {
  const pupils = new Set(pupilsOf(call).map((x) => x.id));
  const leads = new Set(leadsHere(call).map((x) => x.trialLessonId));
  return call.world.lessons.filter((x) => pupils.has(x.pupilId) || leads.has(x.id));
};
function lessonView(call: Call, x: Lesson): ManagerLessonDto {
  const { world } = call;
  const lead = office(world).leads.find((l) => l.trialLessonId === x.id);
  return {
    trialBrief: lead
      ? {
          leadId: lead.id,
          audience: lead.audience,
          ageYears: null,
          grade: lead.grade,
          level: null,
          subjectName: subjectName(world, lead.subjectId),
        }
      : null,
    kind: x.kind,
    lessonId: x.id,
    studentId: x.pupilId,
    teacherId: x.teacherId,
    teacherName: teacherOf(world, x.teacherId).name,
    startsAt: x.startsAt,
    endsAt: x.endsAt,
    // A missed lesson is a lesson that did not take place, but it is charged.
    status: x.noShow ? 'CANCELLED' : x.status,
    meetLink: x.meetLink,
    subscriptionId: x.enrollmentId ? (planOf(world, x.enrollmentId)?.id ?? null) : null,
    chargedLessons: x.kind === 'REGULAR' && x.status === 'CONDUCTED' ? 1 : 0,
    pendingChangeId: null,
    requiresApproval: false,
  };
}
const teacherBusy = (world: World, teacherId: string, from: number, to: number, except?: string) =>
  world.lessons.some(
    (x) =>
      x.id !== except &&
      x.teacherId === teacherId &&
      x.status === 'SCHEDULED' &&
      Date.parse(x.startsAt) < to &&
      Date.parse(x.endsAt) > from,
  );
function lessonToChange(call: Call) {
  const x = byId(lessonsHere(call), call.params.lessonId!) ?? refuse(404, 'LESSON_NOT_FOUND');
  if (x.status !== 'SCHEDULED' || Date.parse(x.startsAt) <= call.now.getTime())
    refuse(409, 'LESSON_IMMUTABLE_STATE');
  return x;
}
/** The director has agreed to exactly this change, or is asked about it now. */
function agreed(
  { world, now }: Call,
  x: Lesson,
  action: Change['action'],
  to: { startsAt?: string; teacherId?: string; reason: string; taskId?: string },
) {
  const own = office(world);
  const startsAt = to.startsAt ? iso(Date.parse(to.startsAt)) : null;
  const same = own.changes.find(
    (c) =>
      c.lessonId === x.id &&
      c.lessonStartsAt === x.startsAt &&
      c.action === action &&
      c.startsAt === startsAt &&
      c.teacherId === (to.teacherId ?? null),
  );
  if (same?.approvedAt) return true;
  if (!same)
    own.changes.push({
      id: nextId(world),
      lessonId: x.id,
      lessonStartsAt: x.startsAt,
      action,
      startsAt,
      teacherId: to.teacherId ?? null,
      reason: to.reason,
      requestedBy: managerName(world, world.me.manager),
      requestedAt: now.toISOString(),
      taskId: to.taskId ?? null,
      approvedAt: null,
    });
  return false;
}
const pendingChange = (world: World, lessonId: string) =>
  office(world).changes.findLast((c) => c.lessonId === lessonId && !c.approvedAt)?.id ?? null;
/** The pupil may move a lesson freely only a day ahead; a later request is an exception. */
export function moveLesson(
  call: Call,
  x: Lesson,
  to: {
    startsAt: string;
    teacherId?: string;
    byPupil: boolean;
    exception: boolean;
    reason: string;
    taskId?: string;
  },
) {
  const start = Date.parse(to.startsAt);
  const teacherId = to.teacherId ?? x.teacherId;
  if (start - call.now.getTime() < LEAD_MS) refuse(422, 'LEAD_TIME_VIOLATION');
  if (start === Date.parse(x.startsAt) && teacherId === x.teacherId)
    refuse(422, 'NO_SCHEDULE_CHANGE');
  const late = Date.parse(x.startsAt) - call.now.getTime() < FREE_MOVE_HOURS * HOUR;
  const exception = x.kind === 'REGULAR' && to.byPupil && late;
  if (exception && !to.exception) refuse(409, 'LATE_RULE_OVERRIDE_REQUIRED');
  const length = Date.parse(x.endsAt) - Date.parse(x.startsAt);
  if (teacherBusy(call.world, teacherId, start, start + length, x.id)) refuse(409, 'SLOT_CONFLICT');
  // The director agrees to the exception first, the lesson keeps its time until then.
  if (exception && !agreed(call, x, 'RESCHEDULE', to)) return false;
  x.movedFrom = x.startsAt;
  x.startsAt = iso(start);
  x.endsAt = iso(start + length);
  x.teacherId = teacherId;
  call.world.lessons.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return true;
}
/** Working time of the demo teachers: weekdays from ten to eight, Saturday until four. */
function windows(world: World, teacherId: string, now: Date, days: number): TeacherWindowDto[] {
  const first = schoolWeekday(now);
  return Array.from({ length: days }, (_, d): TeacherWindowDto | null => {
    const weekday = (first + d) % 7;
    if (weekday === 6) return null;
    const startsAt = schoolTime(now, d, 10);
    const endsAt = schoolTime(now, d, weekday === 5 ? 16 : 20);
    const busy = world.lessons
      .filter(
        (x) =>
          x.teacherId === teacherId &&
          x.status === 'SCHEDULED' &&
          x.startsAt < endsAt &&
          x.endsAt > startsAt,
      )
      .map((x) => ({ startsAt: x.startsAt, endsAt: x.endsAt }));
    const free: TeacherWindowDto['free'] = [];
    let from = startsAt;
    for (const x of busy) {
      if (x.startsAt > from) free.push({ startsAt: from, endsAt: x.startsAt });
      if (x.endsAt > from) from = x.endsAt;
    }
    if (from < endsAt) free.push({ startsAt: from, endsAt });
    return { startsAt, endsAt, availabilityId: teacherId, timezone: 'Europe/Chisinau', busy, free };
  }).filter((x): x is TeacherWindowDto => x !== null);
}
const minutes = (all: { startsAt: string; endsAt: string }[]) =>
  all.reduce((sum, x) => sum + (Date.parse(x.endsAt) - Date.parse(x.startsAt)) / 60_000, 0);
function teacherLoad(call: Call, subjectId: string | null): TeacherDirectoryItemDto[] {
  const { world, now } = call;
  const week = now.getTime() + 7 * DAY;
  return world.teachers.map((t) => {
    const days = windows(world, t.id, now, 7);
    return {
      teacherId: t.id,
      fullName: t.name,
      subjects: t.subjects.map((id) => ({ id, name: subjectName(world, id) })),
      activeStudents: new Set(
        world.enrollments
          .filter((x) => x.teacherId === t.id && byId(world.pupils, x.pupilId)!.status === 'ACTIVE')
          .map((x) => x.pupilId),
      ).size,
      lessonsNext7Days: world.lessons.filter(
        (x) =>
          x.teacherId === t.id &&
          x.status === 'SCHEDULED' &&
          Date.parse(x.startsAt) > now.getTime() &&
          Date.parse(x.startsAt) < week,
      ).length,
      availableMinutesNext7Days: minutes(days),
      freeMinutesNext7Days: minutes(days.flatMap((x) => x.free)),
      teachesSubject: !subjectId || t.subjects.includes(subjectId),
    };
  });
}

// ---- leads ----

const leadsHere = ({ world }: Call) =>
  office(world).leads.filter((x) => x.managerId === world.me.manager);
const leadHere = (call: Call) =>
  byId(leadsHere(call), call.params.leadId!) ?? refuse(404, 'LEAD_NOT_FOUND');
const leadTasks = (call: Call, x: Lead) =>
  office(call.world)
    .tasks.filter((t) => t.leadId === x.id && isOpen(t))
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
function leadItem(call: Call, x: Lead): LeadListItemDto {
  const [next] = leadTasks(call, x);
  return {
    possibleDuplicateAtIntake: x.duplicate,
    leadId: x.id,
    stage: x.stage,
    audience: x.audience,
    contactName: x.name,
    subjectName: subjectName(call.world, x.subjectId),
    grade: x.grade,
    maskedPhone: mask(x.phone),
    source: x.source,
    createdAt: x.createdAt,
    stageChangedAt: x.stageChangedAt,
    trialAt: byId(call.world.lessons, x.trialLessonId ?? '')?.startsAt ?? null,
    nextActionAt: next?.dueAt ?? null,
    isOverdue: Boolean(next && isOverdue(next, call.now)),
  };
}
const outcomeOf = (x: Lesson) =>
  x.status === 'CANCELLED'
    ? 'CANCELLED'
    : x.status === 'CONDUCTED'
      ? x.noShow
        ? 'NO_SHOW'
        : 'ATTENDED'
      : 'PENDING';
function leadView(call: Call, x: Lead): LeadDto {
  const trial = byId(call.world.lessons, x.trialLessonId ?? '');
  return {
    ...leadItem(call, x),
    version: x.version,
    guardianName: x.guardian,
    phone: x.phone,
    email: x.email,
    ageYears: null,
    level: null,
    comment: x.comment,
    studentId: x.pupilId,
    subjectId: x.subjectId,
    lostReason: x.lostReason,
    lostComment: x.lostComment,
    trial: trial
      ? {
          lessonId: trial.id,
          startsAt: trial.startsAt,
          endsAt: trial.endsAt,
          teacherName: teacherOf(call.world, trial.teacherId).name,
          meetLink: trial.meetLink,
          outcome: outcomeOf(trial),
          feedbackStatus: x.feedback ? 'SUBMITTED' : 'PENDING',
          feedbackSummary: x.feedback,
        }
      : null,
    history: x.history,
    openTasks: leadTasks(call, x).map((t) => ({
      taskId: t.id,
      type: t.type === 'ASSIGN_TEACHER' ? 'ASSIGN_TEACHER' : 'LEAD_FOLLOWUP',
      dueAt: t.dueAt,
    })),
  };
}
function leadSummary(call: Call): ManagerDashboardDto['leads'] {
  const all = leadsHere(call);
  const count = (stage: Lead['stage']) => all.filter((x) => x.stage === stage).length;
  const today = dayOf(call.now.toISOString());
  const month = all.filter((x) => Date.parse(x.createdAt) >= call.now.getTime() - 30 * DAY);
  return {
    countsByStage: {
      NEW: count('NEW'),
      IN_PROGRESS: count('IN_PROGRESS'),
      TRIAL: count('TRIAL'),
      AWAITING_PAYMENT: count('AWAITING_PAYMENT'),
    },
    createdToday: all.filter((x) => dayOf(x.createdAt) === today).length,
    trialsToday: all.filter((x) => {
      const trial = byId(call.world.lessons, x.trialLessonId ?? '');
      return trial && dayOf(trial.startsAt) === today;
    }).length,
    overdueFollowups: office(call.world).tasks.filter(
      (t) =>
        t.type === 'LEAD_FOLLOWUP' &&
        t.managerId === call.world.me.manager &&
        isOverdue(t, call.now),
    ).length,
    conversion30dBp: month.length
      ? Math.floor((month.filter((x) => x.stage === 'CONVERTED').length * 10_000) / month.length)
      : 0,
  };
}
const STAGES: Record<Lead['stage'], Lead['stage'][]> = {
  NEW: ['IN_PROGRESS', 'LOST'],
  IN_PROGRESS: ['TRIAL', 'AWAITING_PAYMENT', 'LOST'],
  TRIAL: ['IN_PROGRESS', 'AWAITING_PAYMENT', 'LOST'],
  AWAITING_PAYMENT: ['TRIAL', 'LOST'],
  CONVERTED: [],
  LOST: ['IN_PROGRESS'],
};
function stepLead(call: Call, to: Lead['stage']) {
  const x = leadHere(call);
  version(x, call.body.version, 'LEAD_VERSION_CONFLICT');
  if (x.stage === 'CONVERTED') refuse(409, 'LEAD_TERMINAL');
  if (!STAGES[x.stage].includes(to)) refuse(409, 'INVALID_STAGE_TRANSITION');
  return x;
}
/** The card of the pupil appears when the family is ready to pay. */
function cardFor(call: Call, x: Lead): Pupil {
  const { world } = call;
  const found = byId(world.pupils, x.pupilId ?? '');
  if (found) return found;
  const pupil: Pupil = {
    id: nextId(world),
    name: x.name,
    grade: x.grade ?? 0,
    parent: x.guardian ?? '',
    phone: x.phone ?? '',
    email: x.email ?? '',
    status: 'LEAD',
    managerId: x.managerId,
  };
  world.pupils.push(pupil);
  x.pupilId = pupil.id;
  const trial = byId(world.lessons, x.trialLessonId ?? '');
  if (trial) assignTeacher(call, pupil.id, x.subjectId, trial.teacherId);
  return pupil;
}
function assignTeacher(call: Call, pupilId: string, subjectId: string, teacherId: string) {
  const { world, now } = call;
  const own = office(world);
  const at = now.toISOString();
  let enrollment = enrollmentsOf(world, pupilId).find((x) => x.subjectId === subjectId);
  if (!enrollment) {
    enrollment = { id: nextId(world), pupilId, teacherId, subjectId, since: at, slots: [] };
    world.enrollments.push(enrollment);
  }
  const { id: enrollmentId } = enrollment;
  if (
    own.assignments.some(
      (a) => a.enrollmentId === enrollmentId && a.teacherId === teacherId && !a.until,
    )
  )
    refuse(409, 'TEACHER_ALREADY_ASSIGNED');
  const x = { id: nextId(world), enrollmentId, teacherId, since: at, until: null };
  own.assignments.push(x);
  enrollment.teacherId = teacherId;
  return x;
}

// ---- tasks ----

const tasksHere = ({ world }: Call) =>
  office(world).tasks.filter((x) => x.managerId === world.me.manager);
const aboutName = (world: World, x: Task) =>
  x.leadId
    ? byId(office(world).leads, x.leadId)!.name
    : (byId(world.pupils, x.pupilId ?? '')?.name ?? '');
function payload({ world }: Call, x: Task): ManagerTaskDto['payload'] {
  if (x.type === 'LEAD_FOLLOWUP' || x.type === 'ASSIGN_TEACHER')
    return { kind: x.type, leadId: x.leadId! };
  const lesson = byId(world.lessons, x.lessonId ?? '');
  if (x.type === 'RESCHEDULE_REQUEST' && lesson)
    return {
      kind: 'RESCHEDULE_REQUEST',
      lessonId: lesson.id,
      currentStartsAt: lesson.startsAt,
      studentComment: x.text || null,
      preferredWindows: [],
      preferredDate: x.preferredDate,
    };
  if (x.type === 'CHARGE_DISPUTE' && lesson)
    return {
      kind: 'CHARGE_DISPUTE',
      lessonId: lesson.id,
      ledgerRef: null,
      chargedLessons: lesson.status === 'CONDUCTED' ? 1 : 0,
      chargedAmount: lesson.status === 'CONDUCTED' ? money(LESSON_PRICE) : null,
      currency: CURRENCY,
      studentComment: x.text,
    };
  const plan = byId(world.plans, x.planId ?? '');
  if (x.type === 'SUBSCRIPTION_EXPIRING' && plan)
    return { kind: 'SUBSCRIPTION_EXPIRING', subscriptionId: plan.id, endsAt: plan.validUntil };
  return { kind: 'GENERAL', text: x.text || x.title };
}
export const taskView = (call: Call, x: Task): ManagerTaskDto => ({
  taskId: x.id,
  type: x.type,
  status: x.status,
  version: x.version,
  studentId: x.pupilId,
  leadId: x.leadId,
  studentName: aboutName(call.world, x),
  createdAt: x.createdAt,
  dueAt: x.dueAt,
  isOverdue: isOverdue(x, call.now),
  escalatedAt: x.escalation?.at ?? null,
  approvalStatus: isOpen(x) ? x.approval : 'NONE',
  payload: payload(call, x),
  ledgerPublicationId: null,
});
const taskHere = (call: Call) =>
  byId(tasksHere(call), call.params.taskId!) ?? refuse(404, 'TASK_NOT_FOUND');
function taskInWork(call: Call, type: Task['type'][]) {
  const x = taskHere(call);
  if (!isOpen(x)) refuse(409, 'TASK_ALREADY_RESOLVED');
  version(x, call.body.version, 'TASK_VERSION_CONFLICT');
  if (!type.includes(x.type)) refuse(422, 'TASK_TYPE_MISMATCH');
  if (x.status !== 'IN_PROGRESS') refuse(409, 'TASK_NOT_IN_PROGRESS');
  return x;
}

// ---- pupils ----

const nextLesson = ({ world, now }: Call, pupilId: string) =>
  world.lessons.find(
    (x) =>
      x.pupilId === pupilId && x.status === 'SCHEDULED' && Date.parse(x.startsAt) >= now.getTime(),
  );
/** The period that ends first is the one the manager has to think about. */
const activePlan = ({ world, now }: Call, pupilId: string) =>
  enrollmentsOf(world, pupilId)
    .flatMap((x) => planOf(world, x.id) ?? [])
    .filter((x) => Date.parse(x.validUntil) >= now.getTime())
    .sort((a, b) => a.validUntil.localeCompare(b.validUntil))[0];
const planSummary = (call: Call, pupilId: string) => {
  const plan = activePlan(call, pupilId);
  return plan
    ? {
        id: plan.id,
        endsAt: plan.validUntil,
        remainingLessons: plan.remaining,
        currency: CURRENCY,
      }
    : null;
};
const NO_BALANCE = {
  balance: '0.0000',
  balanceCurrency: CURRENCY,
  balances: [{ currency: CURRENCY, amount: '0.0000' }],
};
function pupilItem(call: Call, x: Pupil): StudentListItemDto {
  const open = office(call.world).tasks.filter((t) => t.pupilId === x.id && isOpen(t));
  return {
    studentId: x.id,
    fullName: x.name,
    status: x.status,
    hasAccount: Boolean(office(call.world).accounts[x.id]),
    maskedPhone: mask(x.phone),
    activeSubscription: planSummary(call, x.id),
    ...NO_BALANCE,
    nextLessonAt: nextLesson(call, x.id)?.startsAt ?? null,
    openTasksCount: open.length,
    overdueTasksCount: open.filter((t) => isOverdue(t, call.now)).length,
  };
}
function pupilCard(call: Call, x: Pupil): StudentCardDto {
  const { world, now } = call;
  const own = office(world);
  const mine = new Set(enrollmentsOf(world, x.id).map((e) => e.id));
  const homework = world.homework.filter((h) => mine.has(h.enrollmentId) && !h.cancelled);
  const waiting = homework.filter((h) => !h.versions.length);
  const late = waiting.filter((h) => h.dueAt && Date.parse(h.dueAt) < now.getTime());
  const skills = world.skills.filter((s) => mine.has(s.enrollmentId));
  const reports = world.checkpoints.flatMap((c) =>
    mine.has(c.enrollmentId) && c.report?.publishedAt ? [c.report] : [],
  );
  const report = reports.sort((a, b) => b.publishedAt!.localeCompare(a.publishedAt!))[0];
  const parent = own.representatives.find(
    (r) => r.pupilId === x.id && r.verification === 'VERIFIED',
  );
  return {
    leadId: own.leads.find((l) => l.pupilId === x.id)?.id ?? null,
    studentId: x.id,
    version: own.versions[x.id] ?? 1,
    fullName: x.name,
    status: x.status,
    hasAccount: Boolean(own.accounts[x.id]),
    contacts: {
      phone: x.phone || null,
      email: x.email || null,
      guardianName: x.parent || (parent?.fullName ?? null),
      guardianPhone: parent?.phone ?? null,
    },
    managerNote: own.notes[x.id] ?? null,
    subscription: planSummary(call, x.id),
    ...NO_BALANCE,
    upcomingLessons: world.lessons
      .filter(
        (l) =>
          l.pupilId === x.id && l.status === 'SCHEDULED' && Date.parse(l.startsAt) >= now.getTime(),
      )
      .slice(0, 5)
      .map((l) => ({
        id: l.id,
        startsAt: l.startsAt,
        subjectName: subjectName(world, l.subjectId),
        teacherName: teacherOf(world, l.teacherId).name,
      })),
    openTasks: own.tasks
      .filter((t) => t.pupilId === x.id && isOpen(t))
      .map((t) => ({ id: t.id, type: t.type, status: t.status, title: t.title, dueAt: t.dueAt })),
    openTasksTruncated: false,
    recentPayments: [],
    learning: {
      skillsMastered: skills.filter((s) => s.history.at(-1)?.status === 'APPLYING').length,
      skillsTotal: skills.length,
      homeworkSubmitted: homework.length - waiting.length,
      homeworkPending: waiting.length - late.length,
      homeworkOverdue: late.length,
      lastReportAt: report?.publishedAt ?? null,
      lastReportStatus: report ? 'PUBLISHED' : null,
    },
  };
}
function periodView(call: Call, planId: string): ManagerSubscriptionDto {
  const x = byId(call.world.plans, planId)!;
  const frozen = Boolean(x.frozenUntil && Date.parse(x.frozenUntil) > call.now.getTime());
  return {
    id: x.id,
    studentId: byId(call.world.enrollments, x.enrollmentId)!.pupilId,
    enrollmentId: x.enrollmentId,
    planId: x.id,
    status: frozen
      ? 'FROZEN'
      : Date.parse(x.validUntil) < call.now.getTime()
        ? 'EXPIRED'
        : 'ACTIVE',
    startsAt: x.validFrom,
    endsAt: x.validUntil,
    frozenUntil: frozen ? x.frozenUntil : null,
    totalLessons: x.total,
    remainingLessons: x.remaining,
    freezeDaysUsed:
      x.frozenFrom && x.frozenUntil
        ? Math.round((Date.parse(x.frozenUntil) - Date.parse(x.frozenFrom)) / DAY)
        : 0,
    price: money(x.total * LESSON_PRICE),
    currency: CURRENCY,
  };
}
function planHere(call: Call) {
  const x = byId(call.world.plans, call.params.id!) ?? notFound();
  pupilHere(call, byId(call.world.enrollments, x.enrollmentId)!.pupilId);
  return x;
}
const issued = (call: Call, email: string) => ({
  accountId: nextId(call.world),
  loginEmail: email,
  temporaryPassword: `Demo-${Math.random().toString(36).slice(2, 10)}`,
  temporaryPasswordExpiresAt: iso(call.now.getTime() + 3 * DAY),
  passwordAlreadyIssued: false,
});

// ---- contacts ----

const CONTACT_TASKS: Task['type'][] = [
  'LEAD_FOLLOWUP',
  'SUBSCRIPTION_EXPIRING',
  'CHARGE_DISPUTE',
  'RESCHEDULE_REQUEST',
];
const contactsOf = (world: World, subjectId: string) =>
  office(world)
    .contacts.filter((x) => x.subjectId === subjectId)
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

export const managerRoutes: Routes = {
  ...familyRoutes,

  'GET /manager/me': ({ world, now }) => ({
    actorContext: {
      accountId: world.me.manager,
      role: 'MANAGER',
      staffProfileId: world.me.manager,
      teacherProfileId: null,
      displayName: managerName(world, world.me.manager),
      timezone: 'Europe/Chisinau',
      timezoneSource: 'SCHOOL_CONFIGURATION',
      asOf: now.toISOString(),
      accountUpdatedAt: null,
      profileUpdatedAt: null,
    },
    managerId: world.me.manager,
    displayName: managerName(world, world.me.manager),
    role: 'MANAGER',
    portfolioSize: world.pupils.filter((x) => x.managerId === world.me.manager).length,
    timezone: 'Europe/Chisinau',
    capabilities: ['LEADS_MANAGE', 'STUDENTS_VIEW', 'SCHEDULE_MANAGE', 'TASKS_PROCESS'],
  }),
  'GET /manager/availability': ({ world }) => office(world).availability[world.me.manager],
  'PUT /manager/availability': ({ world, body, now }) =>
    (office(world).availability[world.me.manager] = {
      status: body.status,
      changedAt: now.toISOString(),
    }),
  'GET /manager/options': (call) => {
    const { world } = call;
    const studentId = call.query.get('studentId');
    const own = office(world);
    const name = (x: { id: string; name: string }) => ({ id: x.id, label: x.name });
    return {
      teachers: world.teachers.map(name),
      students: [
        ...pupilsOf(call),
        // The API makes the card with the trial lesson, the demo only with the payment.
        ...leadsHere(call).filter((x) => x.trialLessonId && !x.pupilId),
      ].map(name),
      subjects: world.subjects.map((x) => ({ ...name(x), category: 'SCHOOL_EDUCATION' })),
      plans: own.sale.map((x) => ({
        id: x.id,
        label: x.code,
        category: 'SCHOOL_EDUCATION',
        price: money(x.lessons * x.lessonPrice),
        currency: CURRENCY,
        lessonCount: x.lessons,
        lessonMinutes: 60,
      })),
      enrollments: (studentId ? enrollmentsOf(world, studentId) : []).map((x) => ({
        id: x.id,
        label: subjectName(world, x.subjectId),
        category: 'SCHOOL_EDUCATION',
        subjectId: x.subjectId,
        teachers: own.assignments
          .filter((a) => a.enrollmentId === x.id && !a.until)
          .map((a) => name(teacherOf(world, a.teacherId))),
      })),
      financialSubscriptions: [],
    };
  },
  'GET /manager/dashboard': (call): ManagerDashboardDto => {
    const { world, now, query } = call;
    const pupils = pupilsOf(call);
    const tasks = tasksHere(call)
      .filter((x) => isOverdue(x, now))
      .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
    const horizon = now.getTime() + Number(query.get('lessonsHorizonHours') ?? 24) * HOUR;
    const expiry = now.getTime() + Number(query.get('expiringDays') ?? EXPIRING_DAYS) * DAY;
    const ids = new Set(pupils.map((x) => x.id));
    const checking = office(world).receipts.filter(
      (x) => ids.has(x.pupilId) && receiptState(x) === 'CHECKING',
    );
    return {
      leads: leadSummary(call),
      generatedAt: now.toISOString(),
      students: {
        active: pupils.filter((x) => x.status === 'ACTIVE').length,
        frozen: pupils.filter((x) => x.status === 'FROZEN').length,
        leads: pupils.filter((x) => x.status === 'LEAD').length,
      },
      upcomingLessons: world.lessons
        .filter(
          (x) =>
            ids.has(x.pupilId) &&
            x.status === 'SCHEDULED' &&
            Date.parse(x.startsAt) >= now.getTime() &&
            Date.parse(x.startsAt) <= horizon,
        )
        .slice(0, 50)
        .map((x) => ({
          lessonId: x.id,
          studentId: x.pupilId,
          studentName: x.pupilName,
          startsAt: x.startsAt,
          teacherName: teacherOf(world, x.teacherId).name,
          hasMeetLink: Boolean(x.meetLink),
        })),
      overdueTasks: {
        count: tasks.length,
        top: tasks.slice(0, 5).map((x) => ({
          taskId: x.id,
          type: x.type,
          studentName: aboutName(world, x),
          dueAt: x.dueAt,
        })),
      },
      expiringSubscriptions: world.plans
        .filter((x) => {
          const until = Date.parse(x.validUntil);
          const pupil = byId(world.enrollments, x.enrollmentId)!.pupilId;
          return ids.has(pupil) && until >= now.getTime() && until <= expiry;
        })
        .sort((a, b) => a.validUntil.localeCompare(b.validUntil))
        .map((x) => {
          const pupil = byId(world.pupils, byId(world.enrollments, x.enrollmentId)!.pupilId)!;
          return {
            subscriptionId: x.id,
            studentId: pupil.id,
            studentName: pupil.name,
            endsAt: x.validUntil,
            remainingLessons: x.remaining,
          };
        }),
      pendingPayments: {
        count: checking.length,
        totalsByCurrency: checking.length
          ? [
              {
                currency: CURRENCY,
                amount: money(checking.reduce((sum, x) => sum + x.amount, 0)),
              },
            ]
          : [],
      },
    };
  },

  'GET /manager/contacts': (call) => {
    const subject =
      call.query.get('leadId') ?? call.query.get('studentId') ?? call.query.get('teacherId') ?? '';
    return cursorPage(contactsOf(call.world, subject), call.query);
  },
  'POST /manager/contacts': (call): ContactDto => {
    const { world, body, now } = call;
    const occurredAt = body.occurredAt ?? now.toISOString();
    if (Date.parse(occurredAt) > now.getTime() + 60_000) refuse(422, 'CONTACT_IN_FUTURE');
    const wrong =
      body.correctsId && office(world).contacts.find((x) => x.contactId === body.correctsId);
    if (wrong?.supersededById) refuse(409, 'CONTACT_ALREADY_CORRECTED');
    const x: ContactDto = {
      contactId: nextId(world),
      subjectKind: body.leadId ? 'LEAD' : body.studentId ? 'STUDENT' : 'TEACHER',
      subjectId: body.leadId ?? body.studentId ?? body.teacherId,
      representativeId: body.representativeId ?? null,
      taskId: body.taskId ?? null,
      correctsId: body.correctsId ?? null,
      supersededById: null,
      channel: body.channel,
      result: body.result,
      summary: body.summary,
      nextAction: body.nextAction ?? null,
      occurredAt,
      recordedAt: now.toISOString(),
      managerId: world.me.manager,
      managerName: managerName(world, world.me.manager),
    };
    if (wrong) wrong.supersededById = x.contactId;
    office(world).contacts.push(x);
    return x;
  },
  'GET /manager/contacts/pending': (call) => ({
    items: tasksHere(call)
      .filter((x) => isOpen(x) && CONTACT_TASKS.includes(x.type))
      .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
      .map((x) => {
        const last = contactsOf(call.world, (x.leadId ?? x.pupilId)!).find(
          (c) => !c.supersededById,
        );
        return {
          taskId: x.id,
          taskType: x.type,
          title: x.title,
          dueAt: x.dueAt,
          overdue: isOverdue(x, call.now),
          subjectKind: x.leadId ? 'LEAD' : 'STUDENT',
          subjectId: x.leadId ?? x.pupilId,
          subjectName: aboutName(call.world, x),
          lastContact: last
            ? { occurredAt: last.occurredAt, channel: last.channel, result: last.result }
            : null,
        };
      }),
  }),

  'GET /manager/leads': (call) => {
    const { query } = call;
    const text = query.get('search')?.toLowerCase();
    const digits = text?.replace(/\D/g, '');
    const rows = leadsHere(call)
      .filter(
        (x) =>
          (!query.get('stage') || x.stage === query.get('stage')) &&
          (!query.get('source') || x.source === query.get('source')) &&
          (!query.get('subjectId') || x.subjectId === query.get('subjectId')) &&
          (!text ||
            x.name.toLowerCase().includes(text) ||
            x.guardian?.toLowerCase().includes(text) ||
            (digits && x.phone?.includes(digits))),
      )
      .map((x) => leadItem(call, x))
      .filter((x) => query.get('overdue') !== 'true' || x.isOverdue)
      .sort((a, b) =>
        a.isOverdue === b.isOverdue
          ? (a.nextActionAt ?? '9').localeCompare(b.nextActionAt ?? '9')
          : Number(b.isOverdue) - Number(a.isOverdue),
      );
    return cursorPage(rows, query);
  },
  'GET /manager/leads/summary': leadSummary,
  'GET /manager/leads/:leadId': (call) => leadView(call, leadHere(call)),
  'POST /manager/leads': (call) => {
    const { world, body, now } = call;
    if (!body.phone && !body.email) refuse(422, 'CONTACT_REQUIRED');
    if (body.audience === 'CHILD' && !body.guardianName) refuse(422, 'GUARDIAN_REQUIRED');
    const digits = (body.phone ?? '').replace(/\D/g, '');
    const same = [...office(world).leads, ...world.pupils].some(
      (x) =>
        (digits && x.phone?.replace(/\D/g, '') === digits) ||
        (body.email && x.email === body.email),
    );
    if (same && !body.forceCreate) refuse(409, 'LEAD_DUPLICATE_SUSPECTED');
    const at = now.toISOString();
    const x: Lead = {
      id: nextId(world),
      version: 1,
      stage: 'NEW',
      audience: body.audience,
      name: body.contactName,
      guardian: body.guardianName ?? null,
      phone: body.phone ?? null,
      email: body.email ?? null,
      subjectId: body.subjectId,
      grade: body.grade ?? null,
      source: body.source,
      comment: body.comment ?? null,
      createdAt: at,
      stageChangedAt: at,
      managerId: world.me.manager,
      pupilId: null,
      trialLessonId: null,
      feedback: null,
      duplicate: same,
      lostReason: null,
      lostComment: null,
      history: [{ from: null, to: 'NEW', at, byManager: true }],
    };
    const own = office(world);
    own.leads.push(x);
    for (const type of ['LEAD_FOLLOWUP', 'ASSIGN_TEACHER'] as const)
      own.tasks.push(
        newTask(nextId(world), at, {
          type,
          title: `Связаться: ${x.name}`,
          managerId: x.managerId,
          leadId: x.id,
          dueAt: iso(now.getTime() + (type === 'LEAD_FOLLOWUP' ? 2 * HOUR : DAY)),
        }),
      );
    return leadView(call, x);
  },
  'PATCH /manager/leads/:leadId': (call) => {
    const x = leadHere(call);
    const { version: sent, contactName, guardianName, ...rest } = call.body;
    version(x, sent, 'LEAD_VERSION_CONFLICT');
    Object.assign(x, rest, { name: contactName ?? x.name, guardian: guardianName ?? x.guardian });
    x.version += 1;
    return leadView(call, x);
  },
  'POST /manager/leads/:leadId/claim': (call) => {
    const x = stepLead(call, 'IN_PROGRESS');
    if (x.stage !== 'NEW') refuse(409, 'INVALID_STAGE_TRANSITION');
    moveLead(office(call.world), x, 'IN_PROGRESS', call.now);
    return leadView(call, x);
  },
  'POST /manager/leads/:leadId/transition': (call) => {
    const x = stepLead(call, call.body.to);
    const trial = byId(call.world.lessons, x.trialLessonId ?? '');
    if (x.stage === 'TRIAL' && (!trial || outcomeOf(trial) !== 'ATTENDED'))
      refuse(409, 'TRIAL_OUTCOME_REQUIRED');
    if (x.stage === 'IN_PROGRESS' && !call.body.skipTrialReason)
      refuse(422, 'SKIP_TRIAL_REASON_REQUIRED');
    cardFor(call, x);
    moveLead(office(call.world), x, call.body.to, call.now);
    return leadView(call, x);
  },
  'POST /manager/leads/:leadId/lose': (call) => {
    const x = stepLead(call, 'LOST');
    const trial = byId(call.world.lessons, x.trialLessonId ?? '');
    if (trial?.status === 'SCHEDULED') trial.status = 'CANCELLED';
    x.lostReason = call.body.reason;
    x.lostComment = call.body.comment ?? null;
    moveLead(office(call.world), x, 'LOST', call.now);
    return leadView(call, x);
  },
  'POST /manager/leads/:leadId/reopen': (call) => {
    const x = stepLead(call, 'IN_PROGRESS');
    x.lostReason = x.lostComment = null;
    moveLead(office(call.world), x, 'IN_PROGRESS', call.now);
    return leadView(call, x);
  },
  'GET /manager/leads/:leadId/teacher-candidates': (call) => {
    const { world, now, query } = call;
    const x = leadHere(call);
    const days = Number(query.get('days') ?? 7);
    return {
      leadId: x.id,
      subjectId: x.subjectId,
      trialMinutes: TRIAL_MIN,
      candidates: teacherLoad(call, x.subjectId)
        .sort((a, b) => Number(b.teachesSubject) - Number(a.teachesSubject))
        .map((t) => ({
          ...t,
          trialSlots: windows(world, t.teacherId, now, days)
            .flatMap((w) => w.free)
            .map((x) => ({
              startsAt: iso(Math.max(Date.parse(x.startsAt), now.getTime() + LEAD_MS)),
              endsAt: x.endsAt,
            }))
            .filter((x) => Date.parse(x.endsAt) - Date.parse(x.startsAt) >= TRIAL_MIN * 60_000)
            .slice(0, 40),
        })),
    };
  },
  'POST /manager/leads/:leadId/trial': (call) => {
    const { world, body } = call;
    const x = stepLead(call, 'TRIAL');
    const start = Date.parse(body.startsAt);
    if (teacherBusy(world, body.teacherId, start, start + TRIAL_MIN * 60_000))
      refuse(409, 'SLOT_CONFLICT');
    const lesson: Lesson = {
      id: nextId(world),
      kind: 'TRIAL',
      enrollmentId: null,
      pupilId: x.pupilId ?? x.id,
      pupilName: x.name,
      teacherId: body.teacherId,
      subjectId: x.subjectId,
      startsAt: iso(start),
      endsAt: iso(start + TRIAL_MIN * 60_000),
      status: 'SCHEDULED',
      noShow: false,
      meetLink: 'https://meet.google.com/demo-2k-trial',
      movedFrom: null,
      reports: [],
    };
    world.lessons.push(lesson);
    world.lessons.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    x.trialLessonId = lesson.id;
    x.feedback = null;
    moveLead(office(world), x, 'TRIAL', call.now);
    return leadView(call, x);
  },

  'GET /manager/tasks': (call) => {
    const { query } = call;
    const list = (name: string) => query.get(name)?.split(',').filter(Boolean) ?? [];
    const [status, type] = [list('status'), list('type')];
    const closed = status.length > 0 && !status.includes('OPEN');
    const rows = tasksHere(call)
      .filter(
        (x) =>
          (!status.length || status.includes(x.status)) &&
          (!type.length || type.includes(x.type)) &&
          (!query.get('studentId') || x.pupilId === query.get('studentId')) &&
          (query.get('overdue') !== 'true' || isOverdue(x, call.now)),
      )
      .sort((a, b) =>
        closed
          ? (b.resolvedAt ?? '').localeCompare(a.resolvedAt ?? '')
          : a.dueAt.localeCompare(b.dueAt),
      );
    return cursorPage(
      rows.map((x) => taskView(call, x)),
      query,
    );
  },
  'GET /manager/tasks/:taskId': (call) => {
    const x = taskHere(call);
    return { ...taskView(call, x), resolution: x.resolution };
  },
  'POST /manager/tasks/:taskId/claim': (call) => {
    const x = taskHere(call);
    if (!isOpen(x)) refuse(409, 'TASK_ALREADY_RESOLVED');
    if (x.escalation && x.escalation.state !== 'CLOSED') refuse(409, 'TASK_ESCALATED');
    version(x, call.body.version, 'TASK_VERSION_CONFLICT');
    x.status = 'IN_PROGRESS';
    x.version += 1;
    return taskView(call, x);
  },
  'POST /manager/tasks/:taskId/resolve': (call) => {
    const x = taskInWork(call, ['GENERAL']);
    closeTask(x, 'RESOLVED', call.now, { note: call.body.note });
    return taskView(call, x);
  },
  'POST /manager/tasks/:taskId/resolve-reschedule': (call) => {
    const { body, now, world } = call;
    const x = taskInWork(call, ['RESCHEDULE_REQUEST']);
    if (body.decision === 'DECLINE') closeTask(x, 'REJECTED', now, { reason: body.reason ?? '' });
    else {
      const lesson = byId(world.lessons, x.lessonId!)!;
      const moved = moveLesson(call, lesson, {
        startsAt: body.newStartsAt,
        teacherId: body.newTeacherId,
        byPupil: true,
        exception: Boolean(body.overrideLateRule),
        reason: body.reason ?? x.text,
        taskId: x.id,
      });
      if (moved) closeTask(x, 'RESOLVED', now, { note: body.reason ?? 'Урок перенесён.' });
      else {
        x.approval = 'AWAITING_SCHEDULE_APPROVAL';
        x.version += 1;
      }
    }
    return taskView(call, x);
  },
  'POST /manager/tasks/:taskId/resolve-dispute': (call) => {
    const { body, now } = call;
    const x = taskInWork(call, ['CHARGE_DISPUTE']);
    if (body.decision === 'REJECT') closeTask(x, 'REJECTED', now, { reason: body.reason });
    else {
      x.approval = body.decision === 'ACCEPT' ? 'AWAITING_DIRECTOR' : 'MANUAL_FINANCE_REVIEW';
      x.resolution = { reason: body.reason };
      x.version += 1;
    }
    return taskView(call, x);
  },

  'GET /manager/schedule': (call) => {
    const { query } = call;
    const from = Date.parse(query.get('from')!);
    const to = Date.parse(query.get('to')!);
    return lessonsHere(call)
      .filter(
        (x) =>
          Date.parse(x.startsAt) < to &&
          Date.parse(x.endsAt) > from &&
          (!query.get('teacherId') || x.teacherId === query.get('teacherId')) &&
          (!query.get('studentId') || x.pupilId === query.get('studentId')) &&
          (!query.get('kind') || x.kind === query.get('kind')) &&
          (!query.get('status') || x.status === query.get('status')),
      )
      .map((x) => lessonView(call, x));
  },
  'POST /manager/lessons/:lessonId/reschedule': (call) => {
    const { body } = call;
    const x = lessonToChange(call);
    const moved = moveLesson(call, x, {
      startsAt: body.newStartsAt,
      teacherId: body.newTeacherId,
      byPupil: (body.initiator ?? 'STUDENT') === 'STUDENT',
      exception: Boolean(body.overrideLateRule),
      reason: body.reason ?? '',
    });
    const view = lessonView(call, x);
    return moved
      ? view
      : { ...view, pendingChangeId: pendingChange(call.world, x.id), requiresApproval: true };
  },
  'POST /manager/lessons/:lessonId/cancel': (call) => {
    const { body, now, world } = call;
    const x = lessonToChange(call);
    const byPupil = (body.initiator ?? 'STUDENT') === 'STUDENT';
    const late =
      x.kind === 'REGULAR' && Date.parse(x.startsAt) - now.getTime() < FREE_MOVE_HOURS * HOUR;
    if (byPupil && late && !body.chargeable) {
      if (!body.overrideLateRule) refuse(409, 'LATE_RULE_OVERRIDE_REQUIRED');
      if (!agreed(call, x, 'CANCEL', { reason: body.reason ?? '' }))
        return {
          ...lessonView(call, x),
          pendingChangeId: pendingChange(world, x.id),
          requiresApproval: true,
        };
    }
    if (body.chargeable && !(byPupil && late)) refuse(409, 'CHARGEABLE_CANCELLATION_NOT_ALLOWED');
    x.status = 'CANCELLED';
    const plan = x.enrollmentId && planOf(world, x.enrollmentId);
    if (body.chargeable && plan) plan.remaining = Math.max(0, plan.remaining - 1);
    return { ...lessonView(call, x), chargedLessons: body.chargeable ? 1 : 0 };
  },
  'PUT /manager/lessons/:lessonId/meet-link': (call) => {
    const x = lessonToChange(call);
    x.meetLink = call.body.url;
    return lessonView(call, x);
  },
  'DELETE /manager/lessons/:lessonId/meet-link': (call) => {
    const x = lessonToChange(call);
    x.meetLink = null;
    return lessonView(call, x);
  },
  'POST /manager/students/:studentId/lessons': (call) => {
    const { world, body, now } = call;
    const pupil = pupilHere(call, call.params.studentId!);
    const start = Date.parse(body.startsAt);
    const end = start + body.durationMinutes * 60_000;
    if (start - now.getTime() < LEAD_MS) refuse(422, 'LEAD_TIME_VIOLATION');
    const enrollment = enrollmentsOf(world, pupil.id).find(
      (x) =>
        office(world).assignments.some(
          (a) => a.enrollmentId === x.id && a.teacherId === body.teacherId && !a.until,
        ) &&
        (!body.subscriptionId || planOf(world, x.id)?.id === body.subscriptionId),
    );
    if (!enrollment) return refuse(409, 'TEACHER_NOT_ASSIGNED');
    const plan = planOf(world, enrollment.id);
    const planned = world.lessons.filter(
      (x) => x.enrollmentId === enrollment.id && x.status === 'SCHEDULED',
    ).length;
    if (!plan || Date.parse(plan.validUntil) < end || planned >= plan.remaining)
      refuse(409, 'SUBSCRIPTION_NOT_ACTIVE');
    if (teacherBusy(world, body.teacherId, start, end)) refuse(409, 'SLOT_CONFLICT');
    const x: Lesson = {
      id: nextId(world),
      kind: 'REGULAR',
      enrollmentId: enrollment.id,
      pupilId: pupil.id,
      pupilName: pupil.name,
      teacherId: body.teacherId,
      subjectId: enrollment.subjectId,
      startsAt: iso(start),
      endsAt: iso(end),
      status: 'SCHEDULED',
      noShow: false,
      meetLink: body.meetLink ?? null,
      movedFrom: null,
      reports: [],
    };
    world.lessons.push(x);
    world.lessons.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    return lessonView(call, x);
  },
  'GET /manager/teachers': (call) => {
    const text = call.query.get('search')?.toLowerCase();
    return {
      items: teacherLoad(call, call.query.get('subjectId')).filter(
        (x) => !text || x.fullName.toLowerCase().includes(text),
      ),
    };
  },
  'GET /manager/teachers/:teacherId/availability': (call) => {
    const teacher = byId(call.world.teachers, call.params.teacherId!) ?? notFound();
    const from = call.query.get('from') ?? call.now.toISOString();
    const to = call.query.get('to') ?? iso(call.now.getTime() + 7 * DAY);
    return {
      teacherId: teacher.id,
      fullName: teacher.name,
      windows: windows(call.world, teacher.id, call.now, 28).filter(
        (x) => x.startsAt < to && x.endsAt > from,
      ),
    };
  },
  'POST /manager/students/:studentId/teaching-assignments': (call) => {
    const { body, params } = call;
    const pupil = pupilHere(call, params.studentId!);
    const x = assignTeacher(call, pupil.id, body.subjectId, body.teacherId);
    return {
      assignmentId: x.id,
      studentId: pupil.id,
      enrollmentId: x.enrollmentId,
      subjectId: body.subjectId,
      teacherId: x.teacherId,
      validFrom: x.since,
      validTo: null,
      basis: body.basis,
    };
  },
  'POST /manager/teaching-assignments/:assignmentId/revoke': (call) => {
    const { world, now } = call;
    const x = byId(office(world).assignments, call.params.assignmentId!) ?? notFound();
    const enrollment = byId(world.enrollments, x.enrollmentId)!;
    const pupil = pupilHere(call, enrollment.pupilId);
    if (x.until) refuse(409, 'ASSIGNMENT_ALREADY_ENDED');
    if (
      world.lessons.some(
        (l) =>
          l.enrollmentId === x.enrollmentId &&
          l.teacherId === x.teacherId &&
          l.status === 'SCHEDULED' &&
          Date.parse(l.startsAt) > now.getTime(),
      )
    )
      office(world).tasks.push(
        newTask(nextId(world), now.toISOString(), {
          type: 'GENERAL',
          title: 'Согласовать уроки после смены преподавателя',
          text: 'Назначение отозвано, а впереди остались уроки с прежним преподавателем.',
          managerId: pupil.managerId,
          pupilId: pupil.id,
          dueAt: iso(now.getTime() + DAY),
        }),
      );
    x.until = now.toISOString();
    return {
      assignmentId: x.id,
      studentId: enrollment.pupilId,
      enrollmentId: x.enrollmentId,
      subjectId: enrollment.subjectId,
      teacherId: x.teacherId,
      validFrom: x.since,
      validTo: x.until,
      basis: call.body.reason,
    };
  },

  'GET /manager/students': (call) => {
    const { query, now } = call;
    const text = query.get('search')?.toLowerCase();
    const digits = text?.replace(/\D/g, '');
    const sort = query.get('sort');
    const key = (x: StudentListItemDto) =>
      sort === 'nextLesson'
        ? (x.nextLessonAt ?? '9')
        : sort === 'subscriptionEnd'
          ? (x.activeSubscription?.endsAt ?? '9')
          : x.fullName;
    const rows = pupilsOf(call)
      .filter(
        (x) =>
          (!query.get('status') || x.status === query.get('status')) &&
          (!text || x.name.toLowerCase().includes(text) || (digits && x.phone.includes(digits))),
      )
      .map((x) => pupilItem(call, x))
      .filter(
        (x) =>
          (query.get('hasOverdueTask') !== 'true' || x.overdueTasksCount > 0) &&
          (query.get('subscriptionExpiringSoon') !== 'true' ||
            (x.activeSubscription?.endsAt &&
              Date.parse(x.activeSubscription.endsAt) < now.getTime() + EXPIRING_DAYS * DAY)),
      )
      .sort((a, b) => key(a).localeCompare(key(b), 'ru'));
    return cursorPage(rows, query);
  },
  'POST /manager/students': (call) => {
    const { world, body } = call;
    const x: Pupil = {
      id: nextId(world),
      name: body.fullName,
      grade: 0,
      parent: body.guardianName ?? '',
      phone: body.phone ?? '',
      email: body.email ?? '',
      status: 'LEAD',
      managerId: world.me.manager,
    };
    world.pupils.push(x);
    if (body.managerNote) office(world).notes[x.id] = body.managerNote;
    return pupilCard(call, x);
  },
  'GET /manager/students/:studentId': (call) =>
    pupilCard(call, pupilHere(call, call.params.studentId!)),
  'PATCH /manager/students/:studentId/contacts': (call) => {
    const { world, body } = call;
    const own = office(world);
    const x = pupilHere(call, call.params.studentId!);
    if ((own.versions[x.id] ?? 1) !== body.version) refuse(409, 'VERSION_CONFLICT');
    x.phone = body.phone ?? '';
    x.email = body.email ?? '';
    if (body.guardianName) x.parent = body.guardianName;
    if (body.managerNote) own.notes[x.id] = body.managerNote;
    else delete own.notes[x.id];
    own.versions[x.id] = body.version + 1;
    return pupilCard(call, x);
  },
  'POST /manager/students/:studentId/account': (call) => {
    const x = pupilHere(call, call.params.studentId!);
    const own = office(call.world);
    if (own.accounts[x.id]) refuse(409, 'ACCOUNT_ALREADY_EXISTS');
    if (x.status === 'LEAD') refuse(409, 'FIRST_PAYMENT_NOT_CONFIRMED');
    own.accounts[x.id] = call.body.loginEmail;
    return issued(call, call.body.loginEmail);
  },
  'POST /manager/students/:studentId/account/reset-password': (call) => {
    const x = pupilHere(call, call.params.studentId!);
    return issued(call, office(call.world).accounts[x.id] ?? notFound());
  },
  'GET /manager/students/:studentId/subscriptions': (call) =>
    enrollmentsOf(call.world, pupilHere(call, call.params.studentId!).id)
      .flatMap((x) => planOf(call.world, x.id) ?? [])
      .map((x) => periodView(call, x.id)),
  'POST /manager/subscriptions/:id/freeze': (call) => {
    const { world, body } = call;
    const x = planHere(call);
    const from = Date.parse(`${body.startsOn}T00:00:00Z`);
    const days = Math.round((Date.parse(`${body.endsOn}T00:00:00Z`) - from) / DAY);
    if (days < 1 || days > 30) refuse(422, 'FREEZE_LIMIT_EXCEEDED');
    const lessons = world.lessons.filter(
      (l) =>
        l.enrollmentId === x.enrollmentId &&
        l.status === 'SCHEDULED' &&
        Date.parse(l.startsAt) >= from &&
        Date.parse(l.startsAt) < from + days * DAY,
    );
    if (lessons.length && !body.cancelConflictingLessons) refuse(409, 'FREEZE_HAS_LESSONS');
    for (const l of lessons) l.status = 'CANCELLED';
    x.frozenFrom = iso(from);
    x.frozenUntil = iso(from + days * DAY);
    x.validUntil = iso(Date.parse(x.validUntil) + days * DAY);
    byId(world.pupils, byId(world.enrollments, x.enrollmentId)!.pupilId)!.status = 'FROZEN';
    return periodView(call, x.id);
  },
  'POST /manager/subscriptions/:id/unfreeze': (call) => {
    const { world, now } = call;
    const x = planHere(call);
    if (!x.frozenUntil) return refuse(409, 'INVALID_STATE_TRANSITION');
    const unused = Math.max(0, Math.floor((Date.parse(x.frozenUntil) - now.getTime()) / DAY));
    x.validUntil = iso(Date.parse(x.validUntil) - unused * DAY);
    x.frozenFrom = x.frozenUntil = null;
    byId(world.pupils, byId(world.enrollments, x.enrollmentId)!.pupilId)!.status = 'ACTIVE';
    return periodView(call, x.id);
  },
};
