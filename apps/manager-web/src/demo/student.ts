import type {
  DashboardResponseDto,
  EducationalReportDto,
  HomeworkItemDto,
  LessonCardDto,
  LessonHistoryItemDto,
  MaterialItemDto,
  NotificationItemDto,
  SkillAuditEntryDto,
  SkillSnapshotDto,
  StudentMeResponseDto,
  StudentSubjectDto,
  StudentSubscriptionLedgerEntryDto,
  SubjectSkillMapDto,
  SubscriptionDetailsDto,
} from '@online-school/api-contracts';
import {
  demoFile,
  notFound,
  notInDemo,
  pageOf,
  refuse,
  UPLOAD_HOST,
  type Call,
  type Routes,
} from './server';
import { pupilRequest } from './office';
import {
  byId,
  DAY,
  HOUR,
  nextId,
  skillStatus,
  slice,
  uid,
  type Homework,
  type Lesson,
  type World,
} from './world';

/** The link opens ten minutes before the lesson and closes with it. */
const JOIN_MS = 10 * 60_000;

interface StudentSlice {
  name: string;
  email: string;
  readUntil: string;
  read: string[];
  requests: Record<string, { type: 'RESCHEDULE_REQUEST' | 'ATTENDANCE_DISPUTE'; taskId: string }>;
  uploads: Record<string, { name: string; size: number; mime: string }>;
}
export const studentSlice = (world: World) =>
  slice<StudentSlice>(world, 'student', () => ({
    name: byId(world.pupils, world.me.student)!.name,
    email: 'daniela@example.test',
    readUntil: new Date(Date.parse(world.createdAt) - 2 * DAY).toISOString(),
    read: [],
    requests: {},
    uploads: {},
  }));

const mine = (world: World) => world.enrollments.filter((x) => x.pupilId === world.me.student);
const subjectName = (world: World, id: string) => byId(world.subjects, id)!.name;
const teacherName = (world: World, id: string) => byId(world.teachers, id)!.name;
const planOf = (world: World, enrollmentId: string) =>
  world.plans.find((x) => x.enrollmentId === enrollmentId)!;
const lessonsOf = (world: World) =>
  world.lessons.filter((x) => x.pupilId === world.me.student && x.kind === 'REGULAR');
const coming = ({ world, now }: Call) =>
  lessonsOf(world).filter((x) => x.status === 'SCHEDULED' && Date.parse(x.endsAt) > now.getTime());

function lessonCard({ world, now }: Call, x: Lesson): LessonCardDto {
  const start = Date.parse(x.startsAt);
  const canJoin =
    x.status === 'SCHEDULED' &&
    now.getTime() >= start - JOIN_MS &&
    now.getTime() <= Date.parse(x.endsAt);
  return {
    lessonId: x.id,
    scheduledAt: x.startsAt,
    durationMinutes: 60,
    teacherName: teacherName(world, x.teacherId),
    subjectName: subjectName(world, x.subjectId),
    subjectId: x.subjectId,
    ...(x.movedFrom ? { originalScheduledAt: x.movedFrom } : {}),
    status: x.status === 'CONDUCTED' ? (x.noShow ? 'NO_SHOW' : 'COMPLETED') : x.status,
    canJoin,
    meetLink: canJoin ? x.meetLink : null,
    canRequestReschedule: x.status === 'SCHEDULED' && start - now.getTime() >= DAY,
  };
}

/** Balances are counted back from the current rest; before a full period the previous one ended. */
function history({ world, now }: Call): LessonHistoryItemDto[] {
  const rest = new Map(mine(world).map((x) => [x.id, planOf(world, x.id).remaining]));
  return lessonsOf(world)
    .filter((x) => x.status !== 'SCHEDULED' && Date.parse(x.endsAt) <= now.getTime())
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt))
    .map((x) => {
      const charged = x.status !== 'CANCELLED';
      const left = rest.get(x.enrollmentId!)!;
      const after = charged && left >= planOf(world, x.enrollmentId!).total ? 0 : left;
      if (charged) rest.set(x.enrollmentId!, after + 1);
      return {
        lessonId: x.id,
        scheduledAt: x.startsAt,
        durationMinutes: 60,
        teacherName: teacherName(world, x.teacherId),
        subjectName: subjectName(world, x.subjectId),
        attendanceStatus: !charged ? 'CANCELLED' : x.noShow ? 'NO_SHOW' : 'COMPLETED',
        lessonDeducted: charged,
        balanceBefore: String(charged ? after + 1 : after),
        balanceAfter: String(after),
        canDispute:
          charged &&
          !studentSlice(world).requests[x.id] &&
          now.getTime() - Date.parse(x.startsAt) < 30 * DAY,
      };
    });
}

const file = (x: { id: string; name: string; size: number; mime: string }) => ({
  fileId: x.id,
  fileName: x.name,
  fileSizeBytes: x.size,
  mimeType: x.mime,
});
export const homeworkState = (x: Homework): HomeworkItemDto['status'] => {
  const last = x.versions.at(-1);
  return !last ? 'NOT_SUBMITTED' : (last.review ?? 'SUBMITTED');
};
function homeworkItem({ world, now }: Call, x: Homework): HomeworkItemDto {
  const enrollment = byId(world.enrollments, x.enrollmentId)!;
  const versions = x.versions.map((v) => ({
    versionNumber: v.number,
    content: v.content,
    submittedAt: v.submittedAt,
    teacherComment: v.comment,
    teacherStatus: v.review,
    attachments: v.files.map(file),
  }));
  const status = homeworkState(x);
  return {
    homeworkId: x.id,
    assignedAt: x.issuedAt,
    dueAt: x.dueAt,
    subjectName: subjectName(world, enrollment.subjectId),
    teacherName: teacherName(world, enrollment.teacherId),
    title: x.title,
    description: x.description,
    status,
    isLate:
      x.dueAt !== null &&
      (status === 'NOT_SUBMITTED' || status === 'NEEDS_REVISION') &&
      Date.parse(x.dueAt) < now.getTime(),
    draftContent: x.draft,
    latestVersion: versions.at(-1) ?? null,
    versions,
    attachments: x.files.map(file),
  };
}
const homeworkOf = (world: World) => {
  const ids = new Set(mine(world).map((x) => x.id));
  return world.homework.filter((x) => ids.has(x.enrollmentId) && !x.cancelled);
};
const homeworkById = ({ world, params }: Call) =>
  byId(homeworkOf(world), params.hwId!) ?? notFound();

function skillMaps({ world, query }: Call): SubjectSkillMapDto[] {
  return mine(world)
    .filter((x) => !query.get('subjectId') || x.subjectId === query.get('subjectId'))
    .map((x) => {
      const reviews = world.checkpoints.filter((c) => c.enrollmentId === x.id && c.completedAt);
      const conducted = world.lessons.filter(
        (l) => l.enrollmentId === x.id && l.status === 'CONDUCTED',
      ).length;
      const skills = world.skills.filter((s) => s.enrollmentId === x.id);
      return {
        subjectId: x.subjectId,
        subjectName: subjectName(world, x.subjectId),
        totalSkills: skills.length,
        skills: skills.map((s) => ({
          skillId: s.id,
          name: s.name,
          category: s.category,
          status: skillStatus(s),
          lastUpdatedAt: s.history.at(-1)?.at ?? x.since,
          lastUpdatedByTeacherName: s.history.at(-1)?.by ?? teacherName(world, x.teacherId),
        })),
        learningGoals: world.goals
          .filter((g) => g.enrollmentId === x.id && ['ACTIVE', 'ACHIEVED'].includes(g.status))
          .map((g) => ({
            goalId: g.id,
            text: g.text,
            targetDate: g.targetDate?.slice(0, 10) ?? null,
            isAchieved: g.status === 'ACHIEVED',
          })),
        lastSnapshotAt: reviews.at(-1)?.completedAt ?? null,
        nextSnapshotIn: 4 - (conducted % 4),
      };
    });
}

function reports(world: World): EducationalReportDto[] {
  const own = new Map(mine(world).map((x) => [x.id, x]));
  return world.checkpoints
    .flatMap((c) => {
      const x = own.get(c.enrollmentId);
      if (!x || !c.report?.publishedAt) return [];
      return [
        {
          reportId: c.report.id,
          subjectName: subjectName(world, x.subjectId),
          createdAt: c.report.publishedAt,
          periodFrom: c.report.periodStart.slice(0, 10),
          periodTo: c.report.periodEnd.slice(0, 10),
          lessonCount: 8 as const,
          teacherName: teacherName(world, x.teacherId),
          content: {
            achievements: c.report.achievements,
            growthAreas: c.report.growthAreas,
            recommendations: c.report.recommendations,
            teacherSignature: c.report.signature,
          },
          isNew: !c.report.readAt,
        },
      ];
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function subjects({ world, now }: Call): StudentSubjectDto[] {
  return mine(world).map((x) => {
    const plan = planOf(world, x.id);
    const frozen = plan.frozenUntil !== null && Date.parse(plan.frozenUntil) > now.getTime();
    const state = frozen
      ? ({ displayStatus: 'FROZEN', reasonCode: 'FROZEN', liveAccess: false } as const)
      : ({ displayStatus: 'ACTIVE', reasonCode: 'PAID_RIGHTS', liveAccess: true } as const);
    return {
      subjectId: x.subjectId,
      subjectName: subjectName(world, x.subjectId),
      enrollmentIds: [x.id],
      ...state,
      capabilities: {
        canViewHomework: true,
        canViewMaterials: true,
        canOpenSubscription: true,
        canOpenLessons: !frozen,
      },
      subscriptions: [
        {
          subscriptionId: plan.id,
          managerSubscriptionId: null,
          enrollmentId: x.id,
          ...state,
          validUntil: plan.validUntil,
          frozenUntil: plan.frozenUntil,
          paidLessonsRemaining: plan.remaining,
          temporaryAdmission: null,
        },
      ],
    };
  });
}

function plan({ world, query }: Call) {
  const own = mine(world).map((x) => planOf(world, x.id));
  const id = query.get('subscriptionId');
  return id ? (byId(own, id) ?? notFound()) : own[0]!;
}

function notifications(call: Call): NotificationItemDto[] {
  const { world, now } = call;
  const state = studentSlice(world);
  const made: Omit<NotificationItemDto, 'isRead'>[] = [];
  const add = (
    n: string,
    type: NotificationItemDto['type'],
    createdAt: string,
    title: string,
    body: string,
    payload: Record<string, unknown> = {},
  ) =>
    Date.parse(createdAt) <= now.getTime() &&
    made.push({ notificationId: n, type, createdAt, title, body, payload });
  for (const r of reports(world))
    add(
      r.reportId,
      'REPORT_READY',
      r.createdAt,
      `Готов отчёт: ${r.subjectName}`,
      `Итоги восьми уроков, ${r.teacherName}.`,
      { reportId: r.reportId },
    );
  for (const h of homeworkOf(world)) {
    const last = h.versions.at(-1);
    if (last?.review)
      add(
        h.id,
        last.review === 'REVIEWED' ? 'HOMEWORK_REVIEWED' : 'HOMEWORK_NEEDS_REVISION',
        new Date(Date.parse(last.submittedAt) + 18 * HOUR).toISOString(),
        last.review === 'REVIEWED' ? 'Работа принята' : 'Нужно доработать',
        h.title,
        { homeworkId: h.id },
      );
  }
  for (const x of lessonsOf(world))
    if (x.movedFrom)
      add(
        x.id,
        'LESSON_RESCHEDULED',
        new Date(Date.parse(world.createdAt) - 20 * HOUR).toISOString(),
        'Урок перенесён',
        `${subjectName(world, x.subjectId)}: новое время в расписании.`,
        { lessonId: x.id },
      );
  return made
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((x) => ({
      ...x,
      isRead: x.createdAt <= state.readUntil || state.read.includes(x.notificationId),
    }));
}

const me = ({ world, now }: Call): StudentMeResponseDto => ({
  id: world.me.student,
  userId: world.me.student,
  displayName: studentSlice(world).name,
  timeZone: 'Europe/Chisinau',
  email: studentSlice(world).email,
  avatarUrl: null,
  hasActiveAccess: subjects({ world, now } as Call).some((x) => x.liveAccess),
  mustChangePassword: false,
  createdAt: mine(world)[1]!.since,
  managerContacts: {
    displayName: world.managers[0]!.name,
    phoneE164: world.managers[0]!.phone,
    whatsapp: 'https://wa.me/37360000101',
    telegram: 'https://t.me/demo_2k_manager',
  },
});

const ask = (type: 'RESCHEDULE_REQUEST' | 'ATTENDANCE_DISPUTE') => (call: Call) => {
  const requests = studentSlice(call.world).requests;
  const lesson = byId(lessonsOf(call.world), call.params.lessonId!);
  if (!lesson) return notFound();
  const dispute = type === 'ATTENDANCE_DISPUTE';
  if (dispute && requests[lesson.id]) refuse(409, 'ATTENDANCE_DISPUTE_ALREADY_OPEN');
  const taskId = pupilRequest(
    call.world,
    lesson,
    dispute ? 'CHARGE_DISPUTE' : type,
    call.body?.description ?? call.body?.reason ?? '',
    call.body?.preferredDate ?? null,
    call.now,
  );
  requests[lesson.id] = { type, taskId };
  return { crmTaskId: taskId, status: 'CREATED' };
};

export const studentRoutes: Routes = {
  'GET /academy': () => ({
    operator: '2K Academy',
    timezone: 'Europe/Chisinau',
    hours: [1, 2, 3, 4, 5, 6].map((day) => ({
      day,
      opens: day === 6 ? '10:00' : '09:00',
      closes: day === 6 ? '16:00' : '20:00',
    })),
  }),
  'GET /student/me': me,
  'GET /student/dashboard': (call): DashboardResponseDto => {
    const next = coming(call)[0];
    const items = homeworkOf(call.world).map(homeworkState);
    const count = (s: string) => items.filter((x) => x === s).length;
    const statuses = skillMaps({ ...call, query: new URLSearchParams() }).flatMap((x) =>
      x.skills.map((s) => s.status),
    );
    const skills = (s: string) => statuses.filter((x) => x === s).length;
    const first = planOf(call.world, mine(call.world)[0]!.id);
    const card = next && lessonCard(call, next);
    return {
      nextLesson: card
        ? {
            lessonId: card.lessonId,
            scheduledAt: card.scheduledAt,
            durationMinutes: 60,
            teacherName: card.teacherName,
            subjectName: card.subjectName,
            meetLink: card.meetLink,
            canJoin: card.canJoin,
            status: 'SCHEDULED',
          }
        : null,
      homework: {
        notSubmitted: count('NOT_SUBMITTED'),
        submitted: count('SUBMITTED'),
        needsRevision: count('NEEDS_REVISION'),
        total: items.length,
      },
      subscription: {
        lessonsRemaining: first.remaining,
        validUntil: first.validUntil.slice(0, 10),
        isFrozen: false,
        frozenUntil: null,
      },
      skillProgress: {
        notStudied: skills('NOT_STUDIED'),
        familiarizing: skills('FAMILIARIZING'),
        practicing: skills('PRACTICING'),
        applying: skills('APPLYING'),
      },
      generatedAt: call.now.toISOString(),
    };
  },
  'GET /student/subjects': (call) => ({
    generatedAt: call.now.toISOString(),
    items: subjects(call),
  }),

  'GET /student/lessons': (call) => {
    const month = call.query.get('month');
    const subject = call.query.get('subjectId');
    const all = lessonsOf(call.world).filter(
      (x) => (!month || x.startsAt.startsWith(month)) && (!subject || x.subjectId === subject),
    );
    return pageOf(
      all.map((x) => lessonCard(call, x)),
      call.query,
    );
  },
  'GET /student/lessons/upcoming': (call) => {
    const items = coming(call).map((x) => lessonCard(call, x));
    return { items, total: items.length, page: 1, pageSize: Math.max(20, items.length) };
  },
  'GET /student/lessons/history': (call) => {
    const subject = call.query.get('subjectId');
    const name = subject && subjectName(call.world, subject);
    return pageOf(
      history(call).filter((x) => !name || x.subjectName === name),
      call.query,
    );
  },
  'GET /student/lessons/:lessonId': (call) =>
    lessonCard(call, byId(lessonsOf(call.world), call.params.lessonId!) ?? notFound()),
  'GET /student/lessons/:lessonId/requests/:requestKey': (call) => {
    const found = studentSlice(call.world).requests[call.params.lessonId!];
    return found
      ? { status: 'CREATED', crmTaskId: found.taskId, type: found.type }
      : { status: 'UNKNOWN', crmTaskId: null, type: null };
  },
  'POST /student/lessons/:lessonId/reschedule-request': ask('RESCHEDULE_REQUEST'),
  'POST /student/lessons/:lessonId/dispute': ask('ATTENDANCE_DISPUTE'),

  'GET /student/homework': (call) => {
    const status = call.query.get('status');
    return pageOf(
      homeworkOf(call.world)
        .map((x) => homeworkItem(call, x))
        .filter((x) => !status || x.status === status)
        .sort((a, b) => (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9')),
      call.query,
    );
  },
  'GET /student/homework/:hwId': (call) => homeworkItem(call, homeworkById(call)),
  'PATCH /student/homework/:hwId/draft': (call) => {
    const x = homeworkById(call);
    x.draft = String(call.body.content);
    return {
      homeworkId: x.id,
      status: 'SAVED',
      expiresAt: new Date(call.now.getTime() + 30 * DAY).toISOString(),
    };
  },
  'POST /student/homework/:hwId/upload-url': (call) => {
    const id = nextId(call.world);
    const { fileName, mimeType, fileSizeBytes } = call.body;
    studentSlice(call.world).uploads[id] = { name: fileName, mime: mimeType, size: fileSizeBytes };
    return { uploadUrl: `https://${UPLOAD_HOST}/${id}`, fileId: id };
  },
  'POST /student/homework/:hwId/files/:fileId/confirm': (call) =>
    studentSlice(call.world).uploads[call.params.fileId!]
      ? { fileId: call.params.fileId!, status: 'VERIFIED' }
      : notFound(),
  'POST /student/homework/:hwId/submit': (call) => {
    const x = homeworkById(call);
    if (homeworkState(x) === 'SUBMITTED') refuse(409, 'ALREADY_SUBMITTED');
    if (homeworkState(x) === 'REVIEWED') refuse(409, 'HOMEWORK_ALREADY_REVIEWED');
    const uploads = studentSlice(call.world).uploads;
    x.versions.push({
      number: x.versions.length + 1,
      content: String(call.body.content),
      submittedAt: call.now.toISOString(),
      review: null,
      comment: null,
      files: ((call.body.fileIds ?? []) as string[]).map((id) => ({ id, ...uploads[id]! })),
    });
    x.draft = null;
    return {
      submissionId: nextId(call.world),
      status: 'SUBMITTED',
      isLate: x.dueAt !== null && Date.parse(x.dueAt) < call.now.getTime(),
      versionNumber: x.versions.length,
    };
  },

  'GET /student/skills': skillMaps,
  'GET /student/skills/audit': (call) => {
    const own = new Set(mine(call.world).map((x) => x.id));
    const skillId = call.query.get('skillId');
    const entries: SkillAuditEntryDto[] = call.world.skills
      .filter((s) => own.has(s.enrollmentId) && (!skillId || s.id === skillId))
      .flatMap((s) =>
        s.history.map((h, i) => ({
          auditId: h.id,
          skillId: s.id,
          skillName: s.name,
          changedAt: h.at,
          fromStatus: s.history[i - 1]?.status ?? ('NOT_STUDIED' as const),
          toStatus: h.status,
          teacherName: h.by,
          comment: h.publicComment,
        })),
      )
      .sort((a, b) => b.changedAt.localeCompare(a.changedAt));
    return pageOf(entries, call.query);
  },
  'GET /student/skills/snapshots': (call) => {
    const own = new Map(mine(call.world).map((x) => [x.id, x]));
    const subject = call.query.get('subjectId');
    const items: SkillSnapshotDto[] = call.world.checkpoints
      .filter((c) => {
        const x = own.get(c.enrollmentId);
        return x && c.completedAt && (!subject || x.subjectId === subject);
      })
      .map((c) => ({
        snapshotId: c.id,
        subjectName: subjectName(call.world, own.get(c.enrollmentId)!.subjectId),
        createdAt: c.completedAt!,
        lessonNumber: c.lessons,
        teacherSummary: c.summary,
        skills: c.snapshot.map((s) => ({
          skillName: s.name,
          status: s.status,
          teacherComment: s.comment,
        })),
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return pageOf(items, call.query);
  },
  'GET /student/reports': ({ world, query }) => pageOf(reports(world), query),
  'GET /student/reports/:reportId': ({ world, params }) =>
    reports(world).find((x) => x.reportId === params.reportId) ?? notFound(),
  'POST /student/reports/:reportId/read': ({ world, params, now }) => {
    const found = world.checkpoints.find((x) => x.report?.id === params.reportId);
    if (!found?.report) return notFound();
    found.report.readAt ??= now.toISOString();
    return undefined;
  },
  'POST /student/reports/export-pdf': notInDemo,

  'GET /student/materials': ({ world, query }) => {
    const own = new Map(mine(world).map((x) => [x.id, x]));
    const subject = query.get('subjectId');
    const items: MaterialItemDto[] = world.materials
      .flatMap((m) =>
        m.shares
          .filter((s) => own.has(s.enrollmentId))
          .map((s) => ({
            subjectId: m.subjectId,
            canDownload: true,
            fileNameIsFallback: false,
            fileId: m.id,
            fileName: m.name,
            fileSizeBytes: m.size,
            mimeType: m.mime,
            subjectName: subjectName(world, m.subjectId),
            uploadedAt: m.uploadedAt,
            sharedAt: s.at,
            sharedByTeacherName: teacherName(world, m.teacherId),
            lessonTitle: s.lessonTitle,
          })),
      )
      .filter((x) => !subject || x.subjectId === subject)
      .sort((a, b) => b.sharedAt.localeCompare(a.sharedAt));
    return pageOf(items, query);
  },
  'GET /student/materials/:fileId/url': ({ world, params, now }) => {
    const found =
      byId([...world.materials, ...homeworkOf(world).flatMap((x) => x.files)], params.fileId!) ??
      notFound();
    return {
      url: demoFile(found.name),
      expiresAt: new Date(now.getTime() + 5 * 60_000).toISOString(),
      fileName: found.name,
    };
  },

  'GET /student/subscription': (call): SubscriptionDetailsDto => {
    const x = plan(call);
    const frozen = x.frozenUntil !== null;
    return {
      subscriptionId: x.id,
      planName: x.name,
      lessonsTotal: x.total,
      lessonsRemaining: x.remaining,
      validFrom: x.validFrom,
      validUntil: x.validUntil,
      isFrozen: frozen,
      frozenFrom: x.frozenFrom,
      frozenUntil: x.frozenUntil,
      status: frozen ? 'FROZEN' : 'ACTIVE',
    };
  },
  'GET /student/subscription/ledger': (call) => {
    const x = plan(call);
    const name = subjectName(call.world, byId(call.world.enrollments, x.enrollmentId)!.subjectId);
    const items: StudentSubscriptionLedgerEntryDto[] = history(call)
      .filter((h) => h.subjectName === name && h.lessonDeducted && h.scheduledAt >= x.validFrom)
      .slice(0, x.total - x.remaining)
      .map((h) => ({
        entryId: h.lessonId,
        entryDate: h.scheduledAt.slice(0, 10),
        type: 'DEDUCTION',
        balanceBefore: h.balanceBefore,
        balanceAfter: h.balanceAfter,
        description: h.attendanceStatus === 'NO_SHOW' ? 'Пропущенный урок' : 'Проведённый урок',
        lessonId: h.lessonId,
      }));
    if (x.frozenFrom)
      items.unshift({
        entryId: uid(20, 1),
        entryDate: x.frozenFrom.slice(0, 10),
        type: 'FREEZE',
        balanceBefore: String(x.remaining),
        balanceAfter: String(x.remaining),
        description: 'Заморозка по просьбе семьи',
        lessonId: null,
      });
    items.push({
      entryId: uid(20, 2),
      entryDate: x.validFrom.slice(0, 10),
      type: 'CREDIT',
      balanceBefore: '0',
      balanceAfter: String(x.total),
      description: `Новый период: ${x.total} занятий`,
      lessonId: null,
    });
    return pageOf(items, call.query);
  },
  'GET /student/subscription/payments': (call) => {
    const x = plan(call);
    return pageOf(
      [
        {
          paymentId: x.id,
          confirmedAt: x.validFrom,
          amount: `${x.total * 350}.00`,
          currency: 'MDL',
          description: x.name,
          lessonsAdded: x.total,
        },
      ],
      call.query,
    );
  },

  'GET /student/notifications': (call) => {
    const all = notifications(call);
    return { ...pageOf(all, call.query), unreadCount: all.filter((x) => !x.isRead).length };
  },
  'GET /student/notifications/count': (call) => ({
    unreadCount: notifications(call).filter((x) => !x.isRead).length,
  }),
  'PATCH /student/notifications/:id/read': ({ world, params }) => {
    studentSlice(world).read.push(params.id!);
    return undefined;
  },
  'POST /student/notifications/read-all': ({ world, now }) => {
    studentSlice(world).readUntil = now.toISOString();
    return undefined;
  },

  'PATCH /student/profile': (call) => {
    const state = studentSlice(call.world);
    if (call.body.displayName) state.name = String(call.body.displayName);
    return { ...me(call), avatarFileId: null };
  },
  'GET /student/security/sessions': ({ world, now }) => [
    {
      sessionId: uid(21, 1),
      createdAt: world.createdAt,
      lastActiveAt: now.toISOString(),
      userAgent: 'Chrome, этот компьютер',
      ipAddress: '192.0.2.10',
      isCurrent: true,
    },
    {
      sessionId: uid(21, 2),
      createdAt: new Date(Date.parse(world.createdAt) - 6 * DAY).toISOString(),
      lastActiveAt: new Date(Date.parse(world.createdAt) - DAY).toISOString(),
      userAgent: 'Safari, телефон',
      ipAddress: '192.0.2.24',
      isCurrent: false,
    },
  ],
  'DELETE /student/security/sessions/:sessionId': notInDemo,
  'PATCH /student/security/change-password': notInDemo,
  'POST /student/security/change-email/request': notInDemo,
  'POST /student/security/change-email/confirm': notInDemo,
};
