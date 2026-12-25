import type {
  AssessSkillDto,
  CommissionLineDto,
  CommissionMonthDto,
  ContractDto,
  CreateGoalDto,
  IssueHomeworkDto,
  LessonOutcomeReportRequest,
  ReviewHomeworkDto,
  SaveReportDto,
  ScheduleChangeRequestInput,
  ShareMaterialDto,
  TeacherAvailabilityRequest,
  TeacherCheckpointCardDto,
  TeacherCheckpointItemDto,
  TeacherEnrollmentDto,
  TeacherHomeworkCardDto,
  TeacherHomeworkItemDto,
  TeacherJournalItemDto,
  TeacherLessonCardDto,
  TeacherMaterialDto,
  TeacherNotificationDto,
  TeacherOnboardingDto,
  TeacherProfileDto,
  TeacherScheduleRequestDto,
  TeacherSkillDto,
  TeacherStudentOverviewDto,
  TeacherTodayLessonDto,
  UpdateGoalDto,
} from '@online-school/api-contracts';
import { bani, dayOf, isOpen, LESSON_PRICE, money, newTask, office, type Office } from './office';
import {
  cursorOf,
  demoFile,
  notFound,
  notInDemo,
  refuse,
  UPLOAD_HOST,
  type Call,
  type Routes,
} from './server';
import {
  byId,
  DAY,
  HOUR,
  nextId,
  schoolTime,
  schoolWeekday,
  skillStatus,
  slice,
  uid,
  type Checkpoint,
  type Enrollment,
  type Homework,
  type HomeworkVersion,
  type Lesson,
  type Material,
  type World,
} from './world';

const MIN = 60_000;
const ZONE = 'Europe/Chisinau';
const JOIN_MS = 10 * MIN;

interface Grant {
  id: string;
  fileId: string;
  enrollmentId: string;
  lessonId: string | null;
  lessonTitle: string | null;
  canDownload: boolean;
  sharedAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
}
interface Window {
  id: string;
  startsAt: string;
  endsAt: string;
  cancelledAt: string | null;
}
interface ScheduleRequest {
  id: string;
  lessonId: string;
  createdAt: string;
  reason: string;
  startsAt: string | null;
  endsAt: string | null;
  /** The task of the manager decides the state; a request from the past has only its answer. */
  taskId: string | null;
  resolvedAt: string | null;
}
interface TeacherSlice {
  phone: string | null;
  meet: 'DISCONNECTED' | 'CONNECTED';
  readUntil: string;
  read: string[];
  /** Actual start of a lesson, by lesson. */
  started: Record<string, string>;
  /** The lesson a homework was given at. */
  lessonOf: Record<string, string>;
  reviewedAt: Record<string, string>;
  uploads: Record<string, Material>;
  grants: Grant[];
  windows: Window[];
  requests: ScheduleRequest[];
  papers: Pick<TeacherOnboardingDto, 'executorStatuses' | 'requisites' | 'rules'>;
}

/** An id of a part of a record: its number takes the first group of the parent id. */
const part = (id: string, n: number) => n.toString(16).padStart(8, '0') + id.slice(8);
const parent = (id: string) => part(id, 0);
const ASSIGNMENT = 0xa;

/** Free hours of the shown teacher by weekday (0 is Monday), for five weeks. */
const FREE: [number, number, number][] = [
  [0, 14, 20],
  [1, 14, 19],
  [2, 13, 18],
  [3, 14, 20],
  [4, 14, 19],
  [5, 10, 13],
];
const RULES_MARKS = [
  'Я прочитал регламент и согласен с ним',
  'Я храню данные учеников только в кабинете',
];

export const teacherSlice = (world: World) =>
  slice<TeacherSlice>(world, 'teacher', () => {
    const now = new Date(world.createdAt);
    const at = (days: number, hour: number) => schoolTime(now, days, hour);
    const me = world.me.teacher;
    const monday = -schoolWeekday(now);
    const last = world.lessons
      .filter((x) => x.teacherId === me && x.enrollmentId && x.status === 'CONDUCTED')
      .at(-4);
    const author = { fullName: byId(world.teachers, me)!.name, teacher: true };
    return {
      phone: '+37360000201',
      meet: 'CONNECTED',
      readUntil: at(-2, 9),
      read: [],
      started: {},
      lessonOf: {},
      reviewedAt: {},
      uploads: {},
      grants: world.materials
        .filter((m) => m.teacherId === me)
        .flatMap((m) =>
          m.shares.map((s, i) => ({
            id: part(m.id, i + 1),
            fileId: m.id,
            enrollmentId: s.enrollmentId,
            lessonId: null,
            lessonTitle: s.lessonTitle,
            canDownload: true,
            sharedAt: s.at,
            expiresAt: null,
            revokedAt: null,
          })),
        ),
      windows: Array.from({ length: 5 }, (_, week) =>
        FREE.map(([day, from, to], i) => ({
          id: uid(30, week * 10 + i + 1),
          startsAt: at(monday + week * 7 + day, from),
          endsAt: at(monday + week * 7 + day, to),
          cancelledAt: null,
        })),
      ).flat(),
      requests: last
        ? [
            {
              id: uid(31, 1),
              lessonId: last.id,
              createdAt: new Date(Date.parse(last.startsAt) - 4 * DAY).toISOString(),
              reason: 'Прошу перенести урок на час позже: в это время приём у врача.',
              startsAt: new Date(Date.parse(last.startsAt) + HOUR).toISOString(),
              endsAt: new Date(Date.parse(last.endsAt) + HOUR).toISOString(),
              taskId: null,
              resolvedAt: new Date(Date.parse(last.startsAt) - 3 * DAY).toISOString(),
            },
          ]
        : [],
      papers: {
        executorStatuses: [
          {
            id: uid(32, 1),
            state: 'VERIFIED',
            submittedBy: author,
            submittedAt: at(-280, 11),
            decidedAt: at(-278, 10),
            decisionReason: null,
            legalForm: 'Индивидуальный предприниматель',
            activity: 'Образовательные услуги, частные уроки',
            registrationNumber: 'ДЕМО-0001',
            hasDocument: true,
            checkDueOn: dayOf(at(85, 12)),
            overdue: false,
          },
        ],
        requisites: [
          {
            id: uid(33, 1),
            state: 'VERIFIED',
            submittedBy: author,
            submittedAt: at(-280, 11),
            decidedAt: at(-278, 10),
            decisionReason: null,
            teacherConfirmedAt: at(-280, 11),
            beneficiaryName: author.fullName,
            accountNumber: 'MD00 DEMO 0000 0000 0000 0001',
            bankName: 'Демонстрационный банк',
          },
        ],
        rules: [
          {
            revisionId: uid(34, 1),
            revision: '1.0',
            locale: 'ru',
            textSha256: null,
            marks: RULES_MARKS,
            requiredMarks: RULES_MARKS,
            hasDocument: true,
            acceptedAt: at(-3, 12),
          },
        ],
      },
    };
  });

const subjectName = (world: World, id: string) => byId(world.subjects, id)!.name;
const pupilName = (world: World, id: string) => byId(world.pupils, id)!.name;
/** Subjects the teacher leads now; one ended by the office disappears from the lists. */
const mine = (world: World): Enrollment[] => {
  const ended = (world.extra.office as Office | undefined)?.subjects;
  return world.enrollments.filter(
    (x) => x.teacherId === world.me.teacher && ended?.[x.id]?.state !== 'ENDED',
  );
};
const own = ({ world, params }: Call) => byId(mine(world), params.enrollmentId!) ?? notFound();
const conducted = (world: World, enrollmentId: string) =>
  world.lessons.filter((x) => x.enrollmentId === enrollmentId && x.status === 'CONDUCTED');
const lessonsOf = (world: World) => world.lessons.filter((x) => x.teacherId === world.me.teacher);
const lessonOf = (world: World, id: string) => byId(lessonsOf(world), id) ?? notFound();
const newest =
  <T>(key: (x: T) => string) =>
  (a: T, b: T) =>
    key(b).localeCompare(key(a));

// ---- lessons ----

const todayLesson = (world: World, x: Lesson): TeacherTodayLessonDto => {
  const subject = byId(world.subjects, x.subjectId)!;
  return {
    lessonId: x.id,
    startsAt: x.startsAt,
    endsAt: x.endsAt,
    status: x.status,
    kind: x.kind,
    studentId: x.pupilId,
    studentName: x.pupilName,
    subjectCode: subject.code,
    subjectName: subject.name,
    joinOpensAt: new Date(Date.parse(x.startsAt) - JOIN_MS).toISOString(),
    meetLinkState: x.meetLink ? 'PRESENT' : 'MISSING',
    outcomeRecorded: x.status === 'CONDUCTED' || x.status === 'CANCELLED',
  };
};

/** A lesson the pupil missed is confirmed as not conducted, like the real journal shows it. */
const journalState = (x: Lesson): TeacherJournalItemDto['state'] =>
  x.status === 'SCHEDULED'
    ? x.reports.length
      ? 'AWAITING_CONFIRMATION'
      : 'AWAITING_REPORT'
    : x.noShow
      ? 'CANCELLED'
      : x.status;
const reportResult = (x: Lesson, r: Lesson['reports'][number]) =>
  x.status !== 'SCHEDULED' && x.noShow ? 'NOT_CONDUCTED' : r.result;

function journalItem({ world, now }: Call, x: Lesson): TeacherJournalItemDto {
  const state = journalState(x);
  const deadline = Date.parse(x.endsAt) + DAY;
  const last = x.reports.at(-1);
  return {
    lessonId: x.id,
    startsAt: x.startsAt,
    endsAt: x.endsAt,
    state,
    kind: x.kind,
    studentId: x.pupilId,
    studentName: x.pupilName,
    subjectName: subjectName(world, x.subjectId),
    reportDeadlineAt: new Date(deadline).toISOString(),
    overdue: state === 'AWAITING_REPORT' && now.getTime() > deadline,
    latestReportResult: last ? reportResult(x, last) : null,
  };
}

function lessonCard(call: Call, x: Lesson): TeacherLessonCardDto {
  const last = x.reports.at(-1);
  return {
    ...journalItem(call, x),
    actualStartedAt: teacherSlice(call.world).started[x.id] ?? null,
    canReport: x.status === 'SCHEDULED' && Date.parse(x.endsAt) <= call.now.getTime(),
    reports: [...x.reports].reverse().map((r) => {
      const result = reportResult(x, r);
      return {
        reportId: r.id,
        version: r.version,
        result,
        studentNoShow: r.studentNoShow,
        actualStartedAt: result === 'CONDUCTED' ? r.actualStartedAt : null,
        durationMin: result === 'CONDUCTED' ? r.durationMin : null,
        note: r.note,
        reportedAt: r.reportedAt,
        current: r === last,
      };
    }),
    confirmedOutcome:
      x.status === 'CONDUCTED' && !x.noShow && last?.actualStartedAt && last.durationMin
        ? {
            confirmedAt: new Date(Date.parse(last.reportedAt) + 2 * HOUR).toISOString(),
            actualStartedAt: last.actualStartedAt,
            durationMin: last.durationMin,
          }
        : null,
  };
}

function start({ world, params, now }: Call) {
  const x = lessonOf(world, params.id!);
  const t = now.getTime();
  if (x.status !== 'SCHEDULED' || t < Date.parse(x.startsAt) || t >= Date.parse(x.endsAt))
    refuse(422, 'LESSON_NOT_IN_START_WINDOW');
  const { started } = teacherSlice(world);
  started[x.id] ??= now.toISOString();
  return {
    id: x.id,
    enrollment_id: x.enrollmentId ?? x.pupilId,
    teaching_assignment_id: part(x.enrollmentId ?? x.id, ASSIGNMENT),
    scheduled_teacher_id: x.teacherId,
    original_scheduled_at: x.movedFrom ?? x.startsAt,
    occurrence_date: null,
    scheduled_at: x.startsAt,
    scheduled_end_at: x.endsAt,
    status: x.status,
    version: 1,
    actual_start_at: started[x.id]!,
  };
}

function report({ world, params, body, now }: Call) {
  const x = lessonOf(world, params.id!);
  const input = body as LessonOutcomeReportRequest;
  if (x.status !== 'SCHEDULED' || Date.parse(x.endsAt) > now.getTime())
    refuse(422, 'LESSON_NOT_REPORTABLE');
  const done = input.result === 'CONDUCTED';
  if (input.studentNoShow && input.result !== 'NOT_CONDUCTED')
    refuse(422, 'INVALID_NO_SHOW_RESULT');
  if (done !== Boolean(input.actualStartedAt && input.durationMin)) refuse(400, 'INVALID_INPUT');
  if ((input.note ?? '').trim().length < 5) refuse(400, 'INVALID_INPUT');
  if (done) {
    const from = Date.parse(input.actualStartedAt!);
    if (from + input.durationMin! * MIN > now.getTime()) refuse(422, 'INVALID_ACTUAL_INTERVAL');
    const started = teacherSlice(world).started[x.id];
    if (started && Date.parse(started) !== from) refuse(422, 'ACTUAL_START_SNAPSHOT_MISMATCH');
  }
  if (x.kind === 'TRIAL' && input.result === 'DISPUTED') refuse(422, 'INVALID_TRIAL_OUTCOME');
  const late = now.getTime() > Date.parse(x.endsAt) + DAY;
  const made = {
    id: nextId(world),
    version: x.reports.length + 1,
    result: input.result,
    studentNoShow: input.studentNoShow === true,
    actualStartedAt: input.actualStartedAt ?? null,
    durationMin: input.durationMin ?? null,
    note: input.note.trim(),
    reportedAt: now.toISOString(),
  };
  x.reports.push(made);
  // A trial has no charge to confirm; any other lesson waits for the manager.
  if (x.kind === 'TRIAL') x.status = done ? 'CONDUCTED' : 'CANCELLED';
  else if (late && made.version === 1)
    officeTask(world, x, 'Срок результата урока прошёл', made.note, now);
  return {
    student_no_show: made.studentNoShow,
    id: made.id,
    lesson_occurrence_id: x.id,
    reported_by_id: x.teacherId,
    result: made.result,
    version: made.version,
    lesson_version: 1,
    reported_at: made.reportedAt,
    late,
  };
}

/** What the teacher asks of the office becomes a task of the family's manager. */
function officeTask(world: World, lesson: Lesson, title: string, text: string, now: Date) {
  const task = newTask(nextId(world), now.toISOString(), {
    type: 'GENERAL',
    title,
    managerId: byId(world.pupils, lesson.pupilId)?.managerId ?? world.me.manager,
    dueAt: new Date(now.getTime() + DAY).toISOString(),
    pupilId: byId(world.pupils, lesson.pupilId) ? lesson.pupilId : null,
    lessonId: lesson.id,
    text: `${title}. ${text}`,
  });
  office(world).tasks.push(task);
  return task.id;
}

// ---- schedule ----

const overlap = (x: { startsAt: string; endsAt: string }, from: string, to: string) =>
  x.startsAt < to && x.endsAt > from;
const lessonsIn = (world: World, from: string, to: string) =>
  lessonsOf(world).filter((x) => x.status !== 'CANCELLED' && overlap(x, from, to));

function availability({ world, query, now }: Call) {
  const from = query.get('from') ?? now.toISOString();
  const to = query.get('to') ?? new Date(Date.parse(from) + 90 * DAY).toISOString();
  if (to <= from || Date.parse(to) - Date.parse(from) > 366 * DAY) refuse(422, 'INVALID_INPUT');
  return {
    from,
    to,
    asOf: now.toISOString(),
    windows: teacherSlice(world)
      .windows.filter(
        (x) => overlap(x, from, to) && (query.get('includeCancelled') === 'true' || !x.cancelledAt),
      )
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
      .slice(0, 200)
      .map((x) => {
        const lessonCount = lessonsIn(world, x.startsAt, x.endsAt).length;
        return {
          availabilityId: x.id,
          startsAt: x.startsAt,
          endsAt: x.endsAt,
          timezone: ZONE,
          cancelledAt: x.cancelledAt,
          occupied: lessonCount > 0,
          lessonCount,
        };
      }),
  };
}

function changeAvailability({ world, body, now }: Call) {
  const input = body as TeacherAvailabilityRequest;
  const { windows } = teacherSlice(world);
  const old = input.availabilityId ? byId(windows, input.availabilityId) : undefined;
  if (input.availabilityId && !old) refuse(403, 'FORBIDDEN');
  const startsAt = input.startsAt ?? old?.startsAt;
  const endsAt = input.endsAt ?? old?.endsAt;
  if (!startsAt || !endsAt || endsAt <= startsAt) return refuse(422, 'INVALID_AVAILABILITY');
  if (Date.parse(startsAt) < now.getTime()) refuse(422, 'AVAILABILITY_FUTURE_ONLY');
  if (old?.cancelledAt) refuse(409, 'AVAILABILITY_ALREADY_CANCELLED');
  if (
    lessonsIn(world, startsAt, endsAt).length ||
    (old && lessonsIn(world, old.startsAt, old.endsAt).length)
  )
    refuse(409, 'OCCUPIED_AVAILABILITY_REQUIRES_MANAGER');
  const x = old ?? { id: nextId(world), startsAt, endsAt, cancelledAt: null };
  if (!old) windows.push(x);
  x.startsAt = startsAt;
  x.endsAt = endsAt;
  if (input.cancel) x.cancelledAt = now.toISOString();
  return {
    id: x.id,
    teacher_id: world.me.teacher,
    starts_at: x.startsAt,
    ends_at: x.endsAt,
    timezone: ZONE,
    cancelled_at: x.cancelledAt,
  };
}

const answeredAt = (world: World, x: ScheduleRequest) => {
  const task = x.taskId ? byId(office(world).tasks, x.taskId) : undefined;
  return task && !isOpen(task) ? task.resolvedAt : x.resolvedAt;
};
const scheduleRequests = (world: World): TeacherScheduleRequestDto[] =>
  teacherSlice(world)
    .requests.map((x) => {
      const lesson = byId(world.lessons, x.lessonId)!;
      return {
        requestId: x.id,
        status: answeredAt(world, x) ? ('RESOLVED' as const) : ('PENDING' as const),
        createdAt: x.createdAt,
        reason: x.reason,
        requestedStartAt: x.startsAt,
        requestedEndAt: x.endsAt,
        lessonId: x.lessonId,
        slotId: null,
        lessonStartsAt: lesson.startsAt,
        studentName: lesson.pupilName,
        subjectName: subjectName(world, lesson.subjectId),
      };
    })
    .sort(newest((x) => x.createdAt));

function askSchedule({ world, body, now }: Call) {
  const input = body as ScheduleChangeRequestInput;
  if (!input.lessonId === !input.slotId) refuse(400, 'ONE_SCHEDULE_TARGET_REQUIRED');
  const lesson = byId(lessonsOf(world), input.lessonId ?? '');
  if (!lesson) return refuse(403, 'FORBIDDEN');
  const { requestedStartAt: from, requestedEndAt: to } = input;
  if (from && to && to <= from) refuse(422, 'INVALID_LESSON_INTERVAL');
  if (input.reason.trim().length < 5) refuse(400, 'INVALID_INPUT');
  const reason = input.reason.trim();
  const id = nextId(world);
  teacherSlice(world).requests.push({
    id,
    lessonId: lesson.id,
    createdAt: now.toISOString(),
    reason,
    startsAt: from ?? null,
    endsAt: to ?? null,
    taskId: officeTask(world, lesson, 'Преподаватель просит изменить урок', reason, now),
    resolvedAt: null,
  });
  return { id, teacher_id: world.me.teacher, status: 'PENDING', reason };
}

// ---- pupils ----

const enrollmentItem = ({ world, now }: Call, x: Enrollment): TeacherEnrollmentDto => ({
  enrollmentId: x.id,
  studentId: x.pupilId,
  studentName: pupilName(world, x.pupilId),
  subjectId: x.subjectId,
  subjectName: subjectName(world, x.subjectId),
  assignedFrom: x.since,
  confirmedLessons: conducted(world, x.id).length,
  nextLessonAt:
    world.lessons.find(
      (l) =>
        l.enrollmentId === x.id &&
        l.status === 'SCHEDULED' &&
        Date.parse(l.startsAt) > now.getTime(),
    )?.startsAt ?? null,
});

const reviewState = (c: Checkpoint): TeacherCheckpointItemDto['state'] =>
  (c.type === 'LESSON_4' ? c.completedAt : c.report?.status === 'PUBLISHED')
    ? 'COMPLETED'
    : 'PENDING';

function overview(call: Call): TeacherStudentOverviewDto {
  const { world, now } = call;
  const x = own(call);
  const count = conducted(world, x.id).length;
  const lessons = world.lessons.filter((l) => l.enrollmentId === x.id);
  const short = (l: Lesson) => ({ lessonId: l.id, startsAt: l.startsAt, status: l.status });
  const homework = world.homework.filter((h) => h.enrollmentId === x.id).map(homeworkState);
  const levels = world.skills.filter((s) => s.enrollmentId === x.id).map(skillStatus);
  const works = (s: string) => homework.filter((h) => h === s).length;
  const skills = (s: string) => levels.filter((l) => l === s).length;
  const future = (l: Lesson) => Date.parse(l.startsAt) > now.getTime();
  return {
    enrollmentId: x.id,
    studentId: x.pupilId,
    studentName: pupilName(world, x.pupilId),
    subjectName: subjectName(world, x.subjectId),
    confirmedLessons: count,
    lessonsToNextReview: 4 - (count % 4),
    upcomingLessons: lessons
      .filter((l) => l.status === 'SCHEDULED' && future(l))
      .slice(0, 5)
      .map(short),
    recentLessons: lessons
      .filter((l) => !future(l))
      .reverse()
      .slice(0, 5)
      .map(short),
    homework: {
      notSubmitted: works('NOT_SUBMITTED'),
      awaitingReview: works('AWAITING_REVIEW'),
      needsRevision: works('NEEDS_REVISION'),
      reviewed: works('REVIEWED'),
    },
    skills: {
      notStudied: skills('NOT_STUDIED'),
      familiarizing: skills('FAMILIARIZING'),
      practicing: skills('PRACTICING'),
      applying: skills('APPLYING'),
    },
    activeGoals: world.goals.filter((g) => g.enrollmentId === x.id && g.status === 'ACTIVE').length,
    pendingCheckpoints: world.checkpoints.filter(
      (c) => c.enrollmentId === x.id && reviewState(c) === 'PENDING',
    ).length,
  };
}

const skillOf = (call: Call) => {
  const x = own(call);
  const found = byId(call.world.skills, call.params.skillId!);
  return found?.enrollmentId === x.id ? found : notFound();
};
const skillMap = (world: World, enrollmentId: string): TeacherSkillDto[] =>
  world.skills
    .filter((s) => s.enrollmentId === enrollmentId)
    .map((s) => {
      const last = s.history.at(-1);
      return {
        skillId: s.id,
        name: s.name,
        category: s.category,
        personal: s.personal,
        status: skillStatus(s),
        assessedAt: last?.at ?? null,
        assessedByName: last?.by ?? null,
        publicComment: last?.publicComment ?? null,
      };
    })
    .sort(
      (a, b) => a.category.localeCompare(b.category, 'ru') || a.name.localeCompare(b.name, 'ru'),
    );

function assess(call: Call) {
  const { world, body, now } = call;
  const input = body as AssessSkillDto;
  const x = own(call);
  const skill = skillOf(call);
  const from = skillStatus(skill);
  if (from === input.level) refuse(409, 'SKILL_LEVEL_UNCHANGED');
  if (input.basis.trim().length < 5) refuse(400, 'INVALID_INPUT');
  if (input.lessonId) {
    const lesson = byId(world.lessons, input.lessonId);
    if (lesson?.enrollmentId !== x.id || lesson.status !== 'CONDUCTED')
      refuse(422, 'SKILL_LESSON_NOT_CONFIRMED');
  }
  const made = {
    id: nextId(world),
    status: input.level,
    at: now.toISOString(),
    by: byId(world.teachers, world.me.teacher)!.name,
    publicComment: input.publicComment?.trim() || null,
    internalComment: input.basis.trim(),
  };
  skill.history.push(made);
  return {
    id: made.id,
    skillId: skill.id,
    enrollmentId: x.id,
    fromStatus: from,
    toStatus: input.level,
    assessedAt: made.at,
  };
}

const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
function createGoal(call: Call) {
  const { world, now } = call;
  const input = call.body as CreateGoalDto;
  const x = own(call);
  if (input.targetDate && !dayPattern.test(input.targetDate)) refuse(422, 'INVALID_INPUT');
  if (input.targetDate && input.targetDate < dayOf(now.toISOString()))
    refuse(422, 'GOAL_DATE_IN_PAST');
  if (input.skillId && byId(world.skills, input.skillId)?.enrollmentId !== x.id) notFound();
  const at = now.toISOString();
  const goal = {
    id: nextId(world),
    enrollmentId: x.id,
    text: input.text.trim(),
    targetDate: input.targetDate ? `${input.targetDate}T10:00:00.000Z` : null,
    status: 'ACTIVE' as const,
    skillId: input.skillId ?? null,
    createdAt: at,
    updatedAt: at,
  };
  world.goals.push(goal);
  return { id: goal.id, status: goal.status };
}
function updateGoal(call: Call) {
  const input = call.body as UpdateGoalDto;
  const x = own(call);
  const goal = byId(call.world.goals, call.params.goalId!);
  if (goal?.enrollmentId !== x.id) return notFound();
  if (goal.status === 'ARCHIVED') refuse(409, 'GOAL_ARCHIVED');
  if (input.text !== undefined) goal.text = input.text.trim();
  if (input.targetDate !== undefined)
    goal.targetDate = input.targetDate && `${input.targetDate}T10:00:00.000Z`;
  if (input.status) goal.status = input.status;
  goal.updatedAt = call.now.toISOString();
  return { id: goal.id, status: goal.status };
}

// ---- homework ----

const homeworkState = (x: Homework): TeacherHomeworkItemDto['state'] => {
  const last = x.versions.at(-1);
  if (x.cancelled) return 'CANCELLED';
  return !last ? 'NOT_SUBMITTED' : (last.review ?? 'AWAITING_REVIEW');
};
const homeworkOf = (world: World) => {
  const ids = new Set(mine(world).map((x) => x.id));
  return world.homework.filter((x) => ids.has(x.enrollmentId));
};
function homeworkItem(world: World, x: Homework): TeacherHomeworkItemDto {
  const enrollment = byId(world.enrollments, x.enrollmentId)!;
  const last = x.versions.at(-1);
  return {
    deliveryId: x.id,
    title: x.title,
    issuedAt: x.issuedAt,
    dueAt: x.dueAt,
    state: homeworkState(x),
    studentId: enrollment.pupilId,
    studentName: pupilName(world, enrollment.pupilId),
    subjectName: subjectName(world, enrollment.subjectId),
    submissionCount: x.versions.length,
    latestSubmittedAt: last?.submittedAt ?? null,
    isLate: Boolean(last && x.dueAt && last.submittedAt > x.dueAt),
  };
}
const submissionId = (x: Homework, v: HomeworkVersion) => part(x.id, v.number);
function homeworkCard(world: World, x: Homework): TeacherHomeworkCardDto {
  const { reviewedAt, lessonOf: lesson } = teacherSlice(world);
  return {
    ...homeworkItem(world, x),
    description: x.description,
    lessonId: lesson[x.id] ?? null,
    submissions: [...x.versions].reverse().map((v) => {
      const id = submissionId(x, v);
      return {
        submissionId: id,
        version: v.number,
        submittedAt: v.submittedAt,
        text: v.content,
        review: v.review
          ? {
              reviewId: part(x.id, 0x1000 + v.number),
              result: v.review === 'REVIEWED' ? 'ACCEPTED' : 'NEEDS_REVISION',
              comment: v.comment,
              reviewedAt:
                reviewedAt[id] ?? new Date(Date.parse(v.submittedAt) + 18 * HOUR).toISOString(),
            }
          : null,
      };
    }),
    canReview: homeworkState(x) === 'AWAITING_REVIEW',
  };
}

function issueHomework({ world, body, now }: Call) {
  const input = body as IssueHomeworkDto;
  if (input.dueAt && Date.parse(input.dueAt) <= now.getTime()) refuse(422, 'HOMEWORK_DUE_IN_PAST');
  const to = input.enrollmentIds.map(
    (id) => byId(mine(world), id) ?? refuse(403, 'HOMEWORK_ENROLLMENT_NOT_ASSIGNED'),
  );
  if (to.some((x) => x.subjectId !== to[0]!.subjectId)) refuse(422, 'HOMEWORK_SUBJECT_MISMATCH');
  if (input.lessonId) {
    const lesson = byId(lessonsOf(world), input.lessonId);
    if (!lesson?.enrollmentId || !input.enrollmentIds.includes(lesson.enrollmentId))
      refuse(422, 'HOMEWORK_LESSON_NOT_APPLICABLE');
  }
  const files = (input.attachmentFileIds ?? []).map(
    (id) =>
      world.materials.find((m) => m.id === id && m.teacherId === world.me.teacher) ??
      refuse(422, 'HOMEWORK_ATTACHMENT_NOT_AVAILABLE'),
  );
  const deliveries = to.map((x) => {
    const made: Homework = {
      id: nextId(world),
      enrollmentId: x.id,
      title: input.title.trim(),
      description: input.description.trim(),
      issuedAt: now.toISOString(),
      dueAt: input.dueAt ?? null,
      cancelled: false,
      draft: null,
      files: files.map(({ id, name, size, mime }) => ({ id, name, size, mime })),
      versions: [],
    };
    world.homework.push(made);
    if (input.lessonId) teacherSlice(world).lessonOf[made.id] = input.lessonId;
    for (const file of files)
      if (!openGrant(world, file.id, x.id)) grant(world, file, x.id, now, input.lessonId ?? null);
    return { deliveryId: made.id, enrollmentId: x.id, studentId: x.pupilId };
  });
  return { id: nextId(world), deliveries };
}

function reviewHomework({ world, params, body, now }: Call) {
  const input = body as ReviewHomeworkDto;
  const x = byId(homeworkOf(world), params.deliveryId!) ?? notFound();
  if (x.cancelled) refuse(409, 'HOMEWORK_CANCELLED');
  const comment = input.comment?.trim() ?? null;
  if (input.result === 'NEEDS_REVISION' && !comment) refuse(422, 'REVIEW_COMMENT_REQUIRED');
  const last = x.versions.at(-1);
  if (!last || submissionId(x, last) !== input.submissionId)
    return refuse(409, 'NOT_LATEST_SUBMISSION');
  if (last.review) refuse(409, 'HOMEWORK_ALREADY_REVIEWED');
  last.review = input.result === 'ACCEPTED' ? 'REVIEWED' : 'NEEDS_REVISION';
  last.comment = comment;
  teacherSlice(world).reviewedAt[input.submissionId] = now.toISOString();
  return {
    id: nextId(world),
    deliveryId: x.id,
    submissionId: input.submissionId,
    result: input.result,
  };
}

// ---- materials ----

const openGrant = (world: World, fileId: string, enrollmentId: string) =>
  teacherSlice(world).grants.find(
    (g) => g.fileId === fileId && g.enrollmentId === enrollmentId && !g.revokedAt,
  );
/** The pupil sees shares of the common world, the teacher also sees what was closed. */
function grant(
  world: World,
  file: Material,
  enrollmentId: string,
  now: Date,
  lessonId: string | null,
  input: Partial<ShareMaterialDto> = {},
): Grant {
  const made: Grant = {
    id: nextId(world),
    fileId: file.id,
    enrollmentId,
    lessonId,
    lessonTitle: (lessonId && input.lessonTitle?.trim()) || null,
    canDownload: input.canDownload ?? true,
    sharedAt: now.toISOString(),
    expiresAt: input.expiresAt ?? null,
    revokedAt: null,
  };
  teacherSlice(world).grants.push(made);
  file.shares.push({ enrollmentId, at: made.sharedAt, lessonTitle: made.lessonTitle });
  return made;
}
const library = (world: World): TeacherMaterialDto[] => {
  const { uploads, grants } = teacherSlice(world);
  const view = (m: Material, status: TeacherMaterialDto['status']): TeacherMaterialDto => ({
    fileId: m.id,
    fileName: m.name,
    sizeBytes: m.size,
    mimeType: m.mime,
    status,
    createdAt: m.uploadedAt,
    activeGrants: grants.filter((g) => g.fileId === m.id && !g.revokedAt).length,
  });
  return [
    ...world.materials
      .filter((m) => m.teacherId === world.me.teacher)
      .map((m) => view(m, 'VERIFIED')),
    ...Object.values(uploads).map((m) => view(m, 'PENDING')),
  ].sort(newest((x) => x.createdAt));
};

function share({ world, params, body, now }: Call) {
  const input = body as ShareMaterialDto;
  if (teacherSlice(world).uploads[params.fileId!]) refuse(409, 'MATERIAL_NOT_VERIFIED');
  const file = byId(world.materials, params.fileId!);
  const x = byId(mine(world), input.enrollmentId);
  if (!x || file?.teacherId !== world.me.teacher) return notFound();
  if (input.expiresAt && Date.parse(input.expiresAt) <= now.getTime())
    refuse(422, 'MATERIAL_EXPIRY_IN_PAST');
  if (input.lessonId && byId(world.lessons, input.lessonId)?.enrollmentId !== x.id)
    refuse(422, 'MATERIAL_LESSON_NOT_APPLICABLE');
  if (openGrant(world, file.id, x.id)) refuse(409, 'MATERIAL_ALREADY_SHARED');
  return { id: grant(world, file, x.id, now, input.lessonId ?? null, input).id, fileId: file.id };
}
function revoke({ world, params, now }: Call) {
  const found = byId(teacherSlice(world).grants, params.permissionId!) ?? notFound();
  if (found.revokedAt) refuse(409, 'MATERIAL_ALREADY_REVOKED');
  found.revokedAt = now.toISOString();
  const file = byId(world.materials, found.fileId);
  if (file) file.shares = file.shares.filter((s) => s.enrollmentId !== found.enrollmentId);
  return { id: found.id, revokedAt: found.revokedAt };
}

// ---- reviews and reports ----

const checkpointsOf = (world: World) => {
  const ids = new Set(mine(world).map((x) => x.id));
  return world.checkpoints.filter((x) => ids.has(x.enrollmentId));
};
const checkpointItem = (world: World, x: Checkpoint): TeacherCheckpointItemDto => {
  const enrollment = byId(world.enrollments, x.enrollmentId)!;
  return {
    checkpointId: x.id,
    type: x.type,
    confirmedLessonCount: x.lessons,
    triggeredAt: x.triggeredAt,
    state: reviewState(x),
    completedAt: x.type === 'LESSON_4' ? x.completedAt : (x.report?.publishedAt ?? null),
    enrollmentId: x.enrollmentId,
    studentId: enrollment.pupilId,
    studentName: pupilName(world, enrollment.pupilId),
    subjectName: subjectName(world, enrollment.subjectId),
  };
};
/** The eight conducted lessons a report is written about. */
const period = (world: World, x: Checkpoint) => {
  const lessons = conducted(world, x.enrollmentId).slice(Math.max(0, x.lessons - 8), x.lessons);
  return lessons.length ? { from: lessons[0]!.startsAt, to: lessons.at(-1)!.startsAt } : null;
};
function checkpointCard(world: World, x: Checkpoint): TeacherCheckpointCardDto {
  const range = x.type === 'LESSON_8' ? period(world, x) : null;
  const { report: r } = x;
  return {
    ...checkpointItem(world, x),
    teacherSummary: x.type === 'LESSON_4' ? x.summary : null,
    snapshotId: x.type === 'LESSON_4' && x.completedAt ? part(x.id, 1) : null,
    suggestedPeriodStart: range?.from ?? null,
    suggestedPeriodEnd: range?.to ?? null,
    report: r && {
      reportId: r.id,
      status: r.status,
      achievements: r.achievements,
      growthAreas: r.growthAreas,
      recommendations: r.recommendations,
      teacherSignature: r.signature,
      periodStart: r.periodStart,
      periodEnd: r.periodEnd,
      publishedAt: r.publishedAt,
    },
  };
}
const checkpointOf = ({ world, params }: Call) =>
  byId(checkpointsOf(world), params.checkpointId!) ?? notFound();

function completeReview(call: Call) {
  const { world, body, now } = call;
  const x = checkpointOf(call);
  if (x.type !== 'LESSON_4') refuse(409, 'CHECKPOINT_USES_REPORT');
  if (x.completedAt) refuse(409, 'CHECKPOINT_ALREADY_COMPLETED');
  if (String(body.teacherSummary).trim().length < 5) refuse(400, 'INVALID_INPUT');
  x.completedAt = now.toISOString();
  x.summary = String(body.teacherSummary).trim();
  x.snapshot = skillMap(world, x.enrollmentId).map((s) => ({
    name: s.name,
    status: s.status,
    comment: s.publicComment,
  }));
  return { id: x.id, completedAt: x.completedAt, snapshotId: part(x.id, 1) };
}
function saveReport(call: Call) {
  const { world } = call;
  const input = call.body as SaveReportDto;
  const x = checkpointOf(call);
  if (x.type !== 'LESSON_8') refuse(409, 'CHECKPOINT_HAS_NO_REPORT');
  if (x.report?.status === 'PUBLISHED') refuse(409, 'REPORT_ALREADY_PUBLISHED');
  const range = period(world, x) ?? refuse(422, 'REPORT_NEEDS_EIGHT_LESSONS');
  x.report = {
    id: x.report?.id ?? nextId(world),
    status: 'DRAFT',
    achievements: input.achievements.trim(),
    growthAreas: input.growthAreas.trim(),
    recommendations: input.recommendations.trim(),
    signature: input.teacherSignature.trim(),
    periodStart: range.from,
    periodEnd: range.to,
    publishedAt: null,
    readAt: null,
  };
  return { id: x.report.id, status: 'DRAFT' };
}
function publishReport(call: Call) {
  const x = checkpointOf(call);
  if (!x.report) return refuse(409, 'REPORT_DRAFT_REQUIRED');
  if (x.report.status === 'PUBLISHED') refuse(409, 'REPORT_ALREADY_PUBLISHED');
  x.report.status = 'PUBLISHED';
  x.report.publishedAt = x.completedAt = call.now.toISOString();
  return { id: x.report.id, status: 'PUBLISHED', publishedAt: x.report.publishedAt };
}

// ---- commission ----

/** Full months of work with the academy in the month of the demo. */
const MONTHS = 9;
/**
 * Points are fixed on the first day of a month: one for two months of work (up to 6) and one for
 * two pupils with paid lessons (up to 4). The share is 200 + 5 for a point, the rest is the commission.
 */
export function commissionMonth(world: World, month: string, now: Date): CommissionMonthDto {
  const current = dayOf(now.toISOString()).slice(0, 7);
  const index = (key: string) => Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7));
  const back = index(current) - index(month);
  const from = `${month}-01`;
  const eligibleMonths = MONTHS - back;
  const activeStudents = new Set(
    mine(world)
      .filter((x) => dayOf(x.since) <= from)
      .map((x) => x.pupilId),
  ).size;
  const known = back >= 0 && back <= 3;
  const tenurePoints = Math.min(6, Math.floor(eligibleMonths / 2));
  const studentPoints = Math.min(4, Math.floor(activeStudents / 2));
  const points = tenurePoints + studentPoints;
  const share = 20_000 + 500 * points;
  const lines: CommissionLineDto[] = mine(world)
    .flatMap((x) =>
      conducted(world, x.id).map((l, i) => {
        const chargedAt = l.reports.at(-1)?.reportedAt ?? l.endsAt;
        const kept = l.noShow ? 20_000 : share;
        const amount = money(LESSON_PRICE - kept);
        return {
          id: part(l.id, 0xc),
          chargedAt,
          lessonAt: l.startsAt,
          studentName: l.pupilName,
          subjectName: subjectName(world, l.subjectId),
          reason: l.noShow ? ('NO_SHOW' as const) : ('LESSON' as const),
          rightNumber: i + 1,
          price: money(LESSON_PRICE),
          points: l.noShow ? 0 : points,
          shareBasis: l.noShow ? ('FIXED_LATE_CANCELLATION' as const) : ('POINTS_LINEAR' as const),
          share: money(kept),
          charged: amount,
          amount,
          currency: 'MDL',
          reversed: false,
          corrections: [],
        };
      }),
    )
    .filter((x) => dayOf(x.chargedAt).startsWith(month))
    .sort(newest((x) => x.chargedAt));
  const sum = (key: 'price' | 'charged' | 'amount') =>
    money(lines.reduce((total, x) => total + bani(x[key]), 0));
  return {
    month,
    teacherName: byId(world.teachers, world.me.teacher)!.name,
    points: known
      ? {
          version: 1,
          eligibleMonths,
          activeStudents,
          tenurePoints,
          studentPoints,
          points,
          share: money(share),
          reason: null,
          calculatedAt: `${from}T04:00:00.000Z`,
        }
      : null,
    price: sum('price'),
    charged: sum('charged'),
    corrected: '0.00',
    total: sum('amount'),
    lines,
    truncated: false,
  };
}

// ---- notifications ----

function notifications({ world, now }: Call): TeacherNotificationDto[] {
  const state = teacherSlice(world);
  const made: Omit<TeacherNotificationDto, 'read'>[] = [];
  const add = (x: (typeof made)[number]) =>
    now.getTime() - Date.parse(x.occurredAt) < 90 * DAY &&
    x.occurredAt <= now.toISOString() &&
    made.push(x);
  for (const x of lessonsOf(world)) {
    const base = {
      studentName: x.pupilName,
      subjectName: subjectName(world, x.subjectId),
      lessonAt: x.startsAt,
      targetKind: 'LESSON' as const,
      targetId: x.id,
    };
    if (x.kind === 'TRIAL')
      add({
        ...base,
        key: `lesson-scheduled:${x.id}`,
        type: 'LESSON_SCHEDULED',
        occurredAt: new Date(Date.parse(world.createdAt) - 5 * HOUR).toISOString(),
      });
    if (x.movedFrom)
      add({
        ...base,
        key: `lesson-change:${x.id}`,
        type: 'LESSON_RESCHEDULED',
        occurredAt: new Date(Date.parse(world.createdAt) - 20 * HOUR).toISOString(),
      });
  }
  for (const x of homeworkOf(world))
    for (const v of x.versions) {
      const { studentName, subjectName: name } = homeworkItem(world, x);
      add({
        key: `homework-submitted:${submissionId(x, v)}`,
        type: 'HOMEWORK_SUBMITTED',
        occurredAt: v.submittedAt,
        studentName,
        subjectName: name,
        lessonAt: null,
        targetKind: 'HOMEWORK',
        targetId: x.id,
      });
    }
  for (const x of checkpointsOf(world)) {
    const { studentName, subjectName: name } = checkpointItem(world, x);
    add({
      key: `checkpoint:${x.id}`,
      type: 'CHECKPOINT_DUE',
      occurredAt: x.triggeredAt,
      studentName,
      subjectName: name,
      lessonAt: null,
      targetKind: 'CHECKPOINT',
      targetId: x.id,
    });
  }
  for (const x of state.requests) {
    const at = answeredAt(world, x);
    const lesson = byId(world.lessons, x.lessonId)!;
    if (at)
      add({
        key: `schedule-request:${x.id}`,
        type: 'SCHEDULE_REQUEST_RESOLVED',
        occurredAt: at,
        studentName: lesson.pupilName,
        subjectName: subjectName(world, lesson.subjectId),
        lessonAt: lesson.startsAt,
        targetKind: 'SCHEDULE_REQUEST',
        targetId: x.id,
      });
  }
  return made
    .sort(newest((x) => x.occurredAt))
    .map((x) => ({ ...x, read: x.occurredAt <= state.readUntil || state.read.includes(x.key) }));
}

// ---- papers and profile ----

function onboarding({ world }: Call): TeacherOnboardingDto {
  const { papers } = teacherSlice(world);
  const operator = contracts(world).find((x) => x.kind === 'TEACHER_OPERATOR')!;
  return {
    id: world.me.teacher,
    fullName: byId(world.teachers, world.me.teacher)!.name,
    admitted: true,
    admittedAt: operator.validFrom,
    missing: [],
    contractId: operator.id,
    ...papers,
  };
}
const contracts = (world: World): ContractDto[] => {
  const me = byId(world.teachers, world.me.teacher)!;
  const at = schoolTime(new Date(world.createdAt), -275, 9);
  return [
    {
      id: uid(35, 1),
      kind: 'TEACHER_OPERATOR',
      status: 'ACTIVE',
      revision: {
        id: uid(35, 2),
        kind: 'TEACHER_OPERATOR',
        revision: '1.0',
        locale: 'ru',
        publishedAt: at,
        textSha256: null,
        marks: [],
        requiredMarks: [],
      },
      operator: { id: uid(35, 3), legalName: '2K Academy', legalForm: 'Предприниматель' },
      teacher: { id: me.id, fullName: me.name },
      student: null,
      representative: null,
      signedOn: dayOf(at),
      validFrom: at,
      endedAt: null,
      endReason: null,
      endCheckedAt: null,
      acceptedMarks: [],
      outdated: false,
    },
    ...office(world).contracts.filter((x) => x.teacher?.id === me.id),
  ];
};
const paperFile = (name: string, now: Date) => ({
  url: demoFile(name),
  expiresAt: new Date(now.getTime() + 5 * MIN).toISOString(),
});
const newPaper = (world: World, now: Date) => ({
  id: nextId(world),
  state: 'PENDING' as const,
  submittedBy: { fullName: byId(world.teachers, world.me.teacher)!.name, teacher: true },
  submittedAt: now.toISOString(),
  decidedAt: null,
  decisionReason: null,
});

const profile = ({ world }: Call): TeacherProfileDto => ({
  teacherId: world.me.teacher,
  fullName: byId(world.teachers, world.me.teacher)!.name,
  email: 'elena.morozan@example.test',
  phone: teacherSlice(world).phone,
  timezone: ZONE,
  passkeys: [
    {
      id: uid(36, 1),
      createdAt: schoolTime(new Date(world.createdAt), -120, 10),
      lastUsedAt: schoolTime(new Date(world.createdAt), 0, 8),
      backedUp: true,
    },
  ],
});
const meet = ({ world }: Call) => ({ state: teacherSlice(world).meet, available: true });

const listOf = <T extends object, K extends keyof T>(
  all: T[],
  { query }: Call,
  key: K,
  param = 'state',
) => {
  const want = query.get(param);
  return cursorOf(want ? all.filter((x) => x[key] === want) : all, query, 20);
};

export const teacherRoutes: Routes = {
  'GET /teacher/me': ({ world, now }) => ({
    actorContext: {
      accountId: world.me.teacher,
      role: 'TEACHER',
      staffProfileId: null,
      teacherProfileId: world.me.teacher,
      displayName: byId(world.teachers, world.me.teacher)!.name,
      timezone: ZONE,
      timezoneSource: 'SCHOOL_DEFAULT',
      asOf: now.toISOString(),
      accountUpdatedAt: world.createdAt,
      profileUpdatedAt: world.createdAt,
    },
    teacherId: world.me.teacher,
    displayName: byId(world.teachers, world.me.teacher)!.name,
    role: 'TEACHER',
    activeStudentCount: new Set(mine(world).map((x) => x.pupilId)).size,
    timezone: ZONE,
  }),
  'GET /teacher/today': ({ world, query, now }) => {
    const date = query.get('date') ?? dayOf(now.toISOString());
    return {
      date,
      timezone: ZONE,
      asOf: now.toISOString(),
      lessons: lessonsOf(world)
        .filter((x) => dayOf(x.startsAt) === date)
        .map((x) => todayLesson(world, x)),
    };
  },
  'GET /teacher/journal': (call) => {
    const items = lessonsOf(call.world)
      .filter((x) => Date.parse(x.endsAt) <= call.now.getTime())
      .reverse()
      .map((x) => journalItem(call, x));
    return { ...listOf(items, call, 'state'), asOf: call.now.toISOString() };
  },
  'GET /teacher/lessons/:id': (call) => lessonCard(call, lessonOf(call.world, call.params.id!)),
  'POST /lessons/:id/start': start,
  'POST /lessons/:id/outcome': report,

  'GET /teacher/availability': availability,
  'POST /teacher-availability': changeAvailability,
  'GET /teacher/schedule-requests': (call) =>
    listOf(scheduleRequests(call.world), call, 'status', 'status'),
  'POST /schedule-requests': askSchedule,

  'GET /teacher/enrollments': (call) => ({
    items: mine(call.world)
      .map((x) => enrollmentItem(call, x))
      .sort((a, b) => a.studentName.localeCompare(b.studentName, 'ru')),
  }),
  'GET /teacher/enrollments/:enrollmentId/overview': overview,
  'GET /teacher/enrollments/:enrollmentId/skills': (call) => {
    const x = own(call);
    return {
      enrollmentId: x.id,
      studentName: pupilName(call.world, x.pupilId),
      subjectName: subjectName(call.world, x.subjectId),
      skills: skillMap(call.world, x.id),
    };
  },
  'GET /teacher/enrollments/:enrollmentId/skills/:skillId/history': (call) => {
    const skill = skillOf(call);
    return {
      skillId: skill.id,
      skillName: skill.name,
      items: skill.history
        .map((h, i) => ({
          auditId: h.id,
          changedAt: h.at,
          fromStatus: skill.history[i - 1]?.status ?? 'NOT_STUDIED',
          toStatus: h.status,
          teacherName: h.by,
          publicComment: h.publicComment,
          basis: h.internalComment ?? 'Работа на уроке',
        }))
        .reverse(),
    };
  },
  'POST /teacher/enrollments/:enrollmentId/skills/:skillId/assessments': assess,
  'GET /teacher/enrollments/:enrollmentId/goals': (call) => {
    const x = own(call);
    return {
      enrollmentId: x.id,
      goals: call.world.goals
        .filter((g) => g.enrollmentId === x.id)
        .map((g) => ({
          goalId: g.id,
          text: g.text,
          targetDate: g.targetDate && dayOf(g.targetDate),
          status: g.status,
          skillId: g.skillId,
          createdAt: g.createdAt,
          updatedAt: g.updatedAt,
        }))
        .sort(newest((g) => g.createdAt)),
    };
  },
  'POST /teacher/enrollments/:enrollmentId/goals': createGoal,
  'PATCH /teacher/enrollments/:enrollmentId/goals/:goalId': updateGoal,
  'GET /teacher/enrollments/:enrollmentId/materials': (call) => {
    const x = own(call);
    return {
      enrollmentId: x.id,
      items: teacherSlice(call.world)
        .grants.filter((g) => g.enrollmentId === x.id)
        .map((g) => ({
          permissionId: g.id,
          fileId: g.fileId,
          fileName: byId(call.world.materials, g.fileId)?.name ?? 'Материал',
          canDownload: g.canDownload,
          lessonId: g.lessonId,
          lessonTitle: g.lessonTitle,
          sharedAt: g.sharedAt,
          expiresAt: g.expiresAt,
          revokedAt: g.revokedAt,
        }))
        .sort(newest((g) => g.sharedAt)),
    };
  },

  'GET /teacher/homework': (call) =>
    listOf(
      homeworkOf(call.world)
        .map((x) => homeworkItem(call.world, x))
        .sort(newest((x) => x.issuedAt)),
      call,
      'state',
    ),
  'GET /teacher/homework/:deliveryId': ({ world, params }) =>
    homeworkCard(world, byId(homeworkOf(world), params.deliveryId!) ?? notFound()),
  'POST /teacher/homework': issueHomework,
  'POST /teacher/homework/:deliveryId/review': reviewHomework,

  'GET /teacher/checkpoints': (call) => {
    const type = call.query.get('type');
    return listOf(
      checkpointsOf(call.world)
        .filter((x) => !type || x.type === type)
        .map((x) => checkpointItem(call.world, x))
        .sort(newest((x) => x.triggeredAt)),
      call,
      'state',
    );
  },
  'GET /teacher/checkpoints/:checkpointId': (call) =>
    checkpointCard(call.world, checkpointOf(call)),
  'POST /teacher/checkpoints/:checkpointId/complete': completeReview,
  'POST /teacher/checkpoints/:checkpointId/report': saveReport,
  'POST /teacher/checkpoints/:checkpointId/report/publish': publishReport,

  'GET /teacher/materials': (call) => listOf(library(call.world), call, 'status'),
  'POST /teacher/materials/uploads': ({ world, body, now }) => {
    const id = nextId(world);
    teacherSlice(world).uploads[id] = {
      id,
      name: String(body.fileName),
      size: Number(body.fileSizeBytes),
      mime: String(body.mimeType),
      teacherId: world.me.teacher,
      subjectId: byId(world.teachers, world.me.teacher)!.subjects[0]!,
      uploadedAt: now.toISOString(),
      shares: [],
    };
    return {
      id,
      uploadUrl: `https://${UPLOAD_HOST}/${id}`,
      expiresAt: new Date(now.getTime() + 15 * MIN).toISOString(),
    };
  },
  'POST /teacher/materials/:fileId/confirm': ({ world, params }) => {
    const id = params.fileId!;
    const { uploads } = teacherSlice(world);
    const file = uploads[id];
    if (file) {
      world.materials.push(file);
      delete uploads[id];
    } else if (byId(world.materials, id)?.teacherId !== world.me.teacher) return notFound();
    return { id, status: 'VERIFIED' };
  },
  'POST /teacher/materials/:fileId/grants': share,
  'DELETE /teacher/materials/grants/:permissionId': revoke,

  'GET /teacher/commission': ({ world, query, now }) =>
    commissionMonth(world, query.get('month') ?? dayOf(now.toISOString()).slice(0, 7), now),

  'GET /teacher/notifications': (call) => {
    const all = notifications(call);
    return cursorOf(
      call.query.get('state') === 'UNREAD' ? all.filter((x) => !x.read) : all,
      call.query,
      20,
    );
  },
  'GET /teacher/notifications/summary': (call) => {
    const unread = notifications(call).filter((x) => !x.read);
    return { unreadCount: unread.length, latestAt: unread[0]?.occurredAt ?? null };
  },
  'POST /teacher/notifications/read': (call) => {
    const { read } = teacherSlice(call.world);
    const fresh = notifications(call).filter((x) => !x.read && call.body.keys.includes(x.key));
    read.push(...fresh.map((x) => x.key));
    return { marked: fresh.length };
  },
  'POST /teacher/notifications/read-all': (call) => {
    const marked = notifications(call).filter((x) => !x.read).length;
    teacherSlice(call.world).readUntil = call.now.toISOString();
    return { marked };
  },

  'GET /teacher/profile': profile,
  'PATCH /teacher/profile': (call) => {
    const phone = call.body.phone as string | null;
    if (phone !== null && !/^\+[1-9][0-9]{6,14}$/.test(phone)) refuse(400, 'INVALID_INPUT');
    teacherSlice(call.world).phone = phone;
    return { id: call.world.me.teacher, phone };
  },
  'GET /teacher/meet/oauth': meet,
  'POST /teacher/meet/oauth/start': notInDemo,
  'POST /teacher/meet/oauth/complete': notInDemo,
  'POST /teacher/meet/oauth/disconnect': (call) => {
    teacherSlice(call.world).meet = 'DISCONNECTED';
    return meet(call);
  },
  'GET /teacher/assignments/:assignmentId/meet': ({ world, params, now }) => {
    const id = parent(params.assignmentId!);
    const all = lessonsOf(world).filter((x) => x.enrollmentId === id || x.id === id);
    if (!all.length) refuse(404, 'MEET_ASSIGNMENT_NOT_FOUND');
    const link = all.find((x) => x.meetLink && x.endsAt > now.toISOString())?.meetLink;
    return {
      assignmentId: params.assignmentId!,
      published: link ? { meetLink: link, lastVerifiedAt: world.createdAt } : null,
      latestOperation: null,
      unresolvedOperationId: null,
    };
  },
  'POST /teacher/assignments/:assignmentId/meet/create': notInDemo,

  'GET /teacher/onboarding': onboarding,
  'POST /teacher/onboarding/executor-status': ({ world, body, now }) => {
    const { executorStatuses } = teacherSlice(world).papers;
    if (executorStatuses.some((x) => x.state === 'PENDING')) refuse(409, 'PAPER_ALREADY_PENDING');
    const made = {
      ...newPaper(world, now),
      legalForm: String(body.legalForm),
      activity: String(body.activity),
      registrationNumber: body.registrationNumber ?? null,
      hasDocument: Boolean(body.documentId),
      checkDueOn: null,
      overdue: false,
    };
    executorStatuses.unshift(made);
    return made;
  },
  'POST /teacher/onboarding/requisites': ({ world, body, now }) => {
    const { requisites } = teacherSlice(world).papers;
    if (requisites.some((x) => x.state === 'PENDING')) refuse(409, 'PAPER_ALREADY_PENDING');
    if (!/^MD[0-9A-Z]{22}$/.test(String(body.accountNumber))) refuse(422, 'ACCOUNT_NUMBER_INVALID');
    const made = {
      ...newPaper(world, now),
      teacherConfirmedAt: now.toISOString(),
      beneficiaryName: String(body.beneficiaryName),
      accountNumber: String(body.accountNumber),
      bankName: String(body.bankName),
    };
    requisites.unshift(made);
    return made;
  },
  'POST /teacher/onboarding/requisites/:requisitesId/confirm': ({ world, params, now }) => {
    const x = byId(teacherSlice(world).papers.requisites, params.requisitesId!) ?? notFound();
    if (x.state !== 'PENDING') refuse(409, 'PAPER_ALREADY_DECIDED');
    if (x.teacherConfirmedAt) refuse(409, 'REQUISITES_ALREADY_CONFIRMED');
    x.teacherConfirmedAt = now.toISOString();
    return x;
  },
  'POST /teacher/onboarding/rules/:revisionId/accept': ({ world, params, now }) => {
    const x =
      teacherSlice(world).papers.rules.find((r) => r.revisionId === params.revisionId) ??
      notFound();
    if (x.acceptedAt) refuse(409, 'TERMS_ALREADY_ACCEPTED');
    x.acceptedAt = now.toISOString();
    return { id: nextId(world), revisionId: x.revisionId, acceptedAt: x.acceptedAt };
  },
  'GET /teacher/onboarding/rules/:revisionId/document': ({ now }) =>
    paperFile('Регламент преподавателя', now),
  'GET /teacher/contracts': ({ world }) => ({ items: contracts(world), next: null }),
  'GET /teacher/contracts/:id/document': ({ world, params, now }) => {
    if (!byId(contracts(world), params.id!)) return notFound();
    return paperFile('Договор', now);
  },
};
