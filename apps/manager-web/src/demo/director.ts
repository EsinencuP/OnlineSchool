import type {
  DecisionDetailDto,
  DecisionItemDto,
  DocumentTemplateDto,
  EscalationDto,
  HoursVersionDto,
  OperatorVersionDto,
  PeriodDto,
  SaleConditionVersionDto,
  LessonDisputeDecisionDto,
  LessonDisputeReviewDto,
} from '@online-school/api-contracts';
import {
  commissionMonth,
  correctCommission,
  correctPoints,
  monthOf,
  reverseCommission,
} from './commission';
import { planOf, purchaseView, receiptView, teacherOf } from './families';
import {
  bani,
  closeTask,
  CURRENCY,
  dayOf,
  isOpen,
  LESSON_PRICE,
  managerName,
  money,
  office,
  openLessons,
  paidFor,
  priceOf,
  receiptState,
  type Change,
  type Escalation,
  type Task,
  without,
} from './office';
import { notFound, refuse, type Call, type Routes } from './server';
import { people, staff, staffRoutes } from './staff';
import { byId, DAY, HOUR, nextId, schoolTime, slice, uid, type Lesson, type World } from './world';

/** Decisions, commission, periods, rules of the academy and the work of the platform. */
interface RefundRequest {
  id: string;
  enrollmentId: string;
  reason: string;
  requestedBy: string;
  requestedAt: string;
  decided: 'APPROVED' | 'DECLINED' | null;
}
interface DirectorSlice {
  periods: { id: string; startsAt: string; endsAt: string; closedAt: string | null }[];
  refunds: RefundRequest[];
  sale: SaleConditionVersionDto[];
  hours: Omit<HoursVersionDto, 'status'>[];
  operators: Omit<OperatorVersionDto, 'status'>[];
  templates: DocumentTemplateDto[];
  /** Disputed lessons with a decision: the page still shows what was decided and why. */
  reviews: Record<string, LessonDisputeReviewDto>;
  /** A job that the platform could not finish by itself. */
  deadJob: { id: string; repeated: boolean };
}
const PERIODS = 4;
const iso = (t: number) => new Date(t).toISOString();
/** The first minute of a school month, `back` months ago. */
function monthStart(now: Date, back: number) {
  const [year, month] = dayOf(now.toISOString()).split('-').map(Number) as [number, number];
  const noon = new Date(Date.UTC(year, month - 1 - back, 1, 12));
  return schoolTime(noon, 0, 0);
}

const own = (world: World) =>
  slice<DirectorSlice>(world, 'director', () => {
    const now = new Date(world.createdAt);
    const at = (days: number, hour: number) => schoolTime(now, days, hour);
    const enrollment = world.enrollments.find((x) => x.pupilId === world.pupils[2]!.id)!;
    return {
      reviews: {},
      periods: Array.from({ length: PERIODS }, (_, back) => ({
        id: uid(50, back + 1),
        startsAt: monthStart(now, back),
        endsAt: monthStart(now, back - 1),
        closedAt: back > 1 ? iso(Date.parse(monthStart(now, back - 1)) + 9 * DAY) : null,
      })),
      refunds: [
        {
          id: uid(51, 1),
          enrollmentId: enrollment.id,
          reason: 'Семья переезжает и просит вернуть деньги за оставшиеся занятия.',
          requestedBy: managerName(world, world.pupils[2]!.managerId),
          requestedAt: iso(now.getTime() - 26 * HOUR),
          decided: null,
        },
      ],
      sale: office(world).sale.map((x) => ({
        id: x.id,
        code: x.code,
        version: 1,
        category: 'SCHOOL_EDUCATION',
        lessonMinutes: 60,
        lessonCount: x.lessons,
        durationDays: 60,
        priceBeforeDiscount: money(x.lessons * x.lessonPrice),
        discount: '0.00',
        price: money(x.lessons * x.lessonPrice),
        unitPrice: money(x.lessonPrice),
        currency: CURRENCY,
        validFrom: at(-120, 9),
        validTo: null,
        status: 'ACTIVE',
        publishedById: world.me.director,
        publicationBasis: 'Цены учебного года',
        retiredById: null,
        retirementBasis: null,
      })),
      hours: [
        {
          id: uid(52, 1),
          days: [1, 2, 3, 4, 5, 6].map((day) => ({
            day,
            opens: day < 6 ? '09:00' : '10:00',
            closes: day < 6 ? '20:00' : '16:00',
          })),
          validFrom: at(-120, 9),
          basis: 'Часы учебного года',
        },
      ],
      operators: [
        {
          id: uid(53, 1),
          legalName: '2K Academy (демо)',
          legalForm: 'Демонстрационные данные',
          registrationNumber: null,
          validFrom: at(-120, 9),
          validTo: null,
        },
      ],
      templates: (['PAYMENT_DETAILS', 'PAYMENT_CONFIRMATION', 'LESSON_SUMMARY'] as const).map(
        (kind, i) => ({
          kind,
          version: i < 2 ? 1 : 0,
          ro: {
            intro: 'Datele pentru plata lecțiilor.',
            note: 'Plata se face direct profesorului.',
          },
          ru: {
            intro: 'Данные для оплаты занятий.',
            note: 'Оплата идёт напрямую преподавателю.',
          },
          validDays: kind === 'PAYMENT_DETAILS' ? 3 : null,
          retentionYears: null,
          publishedAt: i < 2 ? at(-110, 12) : null,
          publishedBy: i < 2 ? world.directorName : null,
        }),
      ),
      deadJob: { id: uid(54, 1), repeated: false },
    };
  });

// ---- decisions ----

type Decision = DecisionDetailDto;
type Kind = Decision['kind'];
const command = (path: string, effect: string): Decision['commands'][number] => ({
  operationId: path,
  method: 'POST',
  path,
  effect,
});
const pupilFields = (world: World, id: string) => ({
  studentId: id,
  studentName: byId(world.pupils, id)?.name ?? null,
});

function change(world: World, now: Date, x: Change): Decision {
  const lesson = byId(world.lessons, x.lessonId)!;
  const ready =
    lesson.startsAt === x.lessonStartsAt &&
    lesson.status === 'SCHEDULED' &&
    Date.parse(lesson.startsAt) > now.getTime();
  return {
    kind: 'SCHEDULE_EXCEPTION',
    id: x.id,
    requestedAt: x.requestedAt,
    requestedBy: x.requestedBy,
    ...pupilFields(world, lesson.pupilId),
    amount: null,
    currency: null,
    ready,
    blockedBy: ready ? null : 'STALE',
    facts: {
      lessonId: x.lessonId,
      lessonStartsAt: lesson.startsAt,
      action: x.action,
      initiator: 'STUDENT',
      reason: x.reason,
      newStartsAt: x.startsAt,
      chargeable: x.action === 'CANCEL' ? false : null,
    },
    commands: ready ? [command(`/director/schedule-exceptions/${x.id}/approve`, 'APPROVED')] : [],
  };
}
function dispute(world: World, x: Task): Decision {
  const ready = x.approval === 'AWAITING_DIRECTOR';
  return {
    kind: 'DISPUTE',
    id: x.id,
    requestedAt: x.createdAt,
    requestedBy: managerName(world, x.managerId),
    ...pupilFields(world, x.pupilId!),
    amount: money(LESSON_PRICE),
    currency: CURRENCY,
    ready,
    blockedBy: ready ? null : 'MANUAL_FINANCE_REVIEW',
    facts: {
      lessonId: x.lessonId,
      createdAt: x.createdAt,
      escalatedAt: x.createdAt,
      mode: ready ? 'FULL_REVERSAL' : 'MANUAL_REVIEW',
      reason: x.resolution?.reason ?? x.text,
      lessons: 1,
      taskVersion: x.version,
    },
    commands: ready ? [command(`/director/disputes/${x.id}/approve`, 'APPROVED')] : [],
  };
}
function refund(world: World, x: RefundRequest): Decision {
  const enrollment = byId(world.enrollments, x.enrollmentId)!;
  const bought = office(world).purchases.findLast(
    (p) => p.enrollmentId === x.enrollmentId && p.opened,
  )!;
  return {
    kind: 'REFUND_REQUEST',
    id: x.id,
    requestedAt: x.requestedAt,
    requestedBy: x.requestedBy,
    ...pupilFields(world, enrollment.pupilId),
    amount: null,
    currency: null,
    ready: true,
    blockedBy: null,
    facts: {
      reason: x.reason,
      subscriptionId: bought.id,
      subscriptionPrice: money(priceOf(bought)),
      lessonCount: bought.lessons,
      confirmedPaid: money(paidFor(office(world), bought)),
      shortfall: '0.00',
      proposedLessons: null,
      proposedUntil: null,
    },
    commands: [
      command(`/director/requests/${x.id}/approve`, 'APPROVED'),
      command(`/director/requests/${x.id}/decline`, 'DECLINED'),
    ],
  };
}
function decisions({ world, now }: Pick<Call, 'world' | 'now'>): Decision[] {
  const { tasks, changes } = office(world);
  return [
    ...changes.filter((x) => !x.approvedAt).map((x) => change(world, now, x)),
    ...tasks
      .filter(
        (x) => isOpen(x) && ['AWAITING_DIRECTOR', 'MANUAL_FINANCE_REVIEW'].includes(x.approval),
      )
      .map((x) => dispute(world, x)),
    ...own(world)
      .refunds.filter((x) => !x.decided)
      .map((x) => refund(world, x)),
  ].sort((a, b) => a.requestedAt.localeCompare(b.requestedAt));
}
function counts(call: Pick<Call, 'world' | 'now'>) {
  const all = decisions(call);
  const of = (kind: Kind) => all.filter((x) => x.kind === kind).length;
  return {
    payment: 0,
    distribution: 0,
    scheduleException: of('SCHEDULE_EXCEPTION'),
    dispute: of('DISPUTE'),
    temporaryAccess: 0,
    refundRequest: of('REFUND_REQUEST'),
    total: all.length,
  };
}
const decided = (
  { now }: Call,
  kind: Kind,
  id: string,
  outcome: 'APPROVED' | 'DECLINED',
  result: Record<string, unknown> = {},
) => ({ kind, id, outcome, decidedAt: now.toISOString(), result });
const refundHere = ({ world, params }: Call) => {
  const x = byId(own(world).refunds, params.id!) ?? refuse(404, 'REQUEST_NOT_FOUND');
  if (x.decided) refuse(409, 'REQUEST_NOT_PENDING');
  return x;
};

/** The charged lesson goes back to the family and the teacher owes nothing for it. */
function giveBack(call: Call, lesson: Lesson, reason: string) {
  const plan = lesson.enrollmentId && planOf(call.world, lesson.enrollmentId);
  if (plan) plan.remaining = Math.min(plan.total, plan.remaining + 1);
  reverseCommission(call.world, lesson, reason, call.now);
}

// ---- questions nobody took ----

type Escalated = Task & { escalation: Escalation };
const escalated = (world: World) =>
  office(world).tasks.filter((x): x is Escalated => x.escalation !== null);
function escalationView(world: World, x: Escalated): EscalationDto {
  const lead = x.leadId && byId(office(world).leads, x.leadId);
  const manager = byId(world.managers, x.managerId);
  return {
    escalationId: x.escalation.id,
    taskId: x.id,
    taskType: x.type,
    title: x.title,
    taskStatus: x.status,
    state: x.escalation.state,
    reason: x.escalation.reason,
    managerStatus: manager
      ? (office(world).availability[manager.id]?.status ?? 'AVAILABLE')
      : 'UNASSIGNED',
    primaryManagerId: manager?.id ?? null,
    primaryManagerName: manager?.name ?? null,
    studentId: x.pupilId,
    studentName: x.pupilId ? (byId(world.pupils, x.pupilId)?.name ?? null) : null,
    leadId: x.leadId,
    leadName: lead ? lead.name : null,
    acceptDueAt: x.dueAt,
    escalatedAt: x.escalation.at,
    acceptedAt: x.escalation.acceptedAt,
    acceptedByName: x.escalation.acceptedAt ? world.directorName : null,
  };
}
const escalationHere = ({ world, params }: Call) =>
  escalated(world).find((x) => x.escalation.id === params.id) ??
  refuse(404, 'ESCALATION_NOT_FOUND');

// ---- disputed lessons and periods ----

const disputedLessons = (world: World) => {
  // The quarrel of the family starts together with the office.
  office(world);
  return world.lessons.filter((x) => x.status === 'DISPUTED');
};
function disputeReview(world: World, lessonId: string): LessonDisputeReviewDto {
  const x = disputedLessons(world).find((l) => l.id === lessonId);
  const report = x?.reports.at(-1);
  if (!x || !report) return refuse(404, 'LESSON_DISPUTE_NOT_FOUND');
  return {
    lessonId: x.id,
    reportId: report.id,
    studentId: x.pupilId,
    teacherId: x.teacherId,
    scheduledAt: x.startsAt,
    scheduledEndAt: x.endsAt,
    reportedAt: report.reportedAt,
    reportNote: report.note,
    actualStartedAt: report.actualStartedAt,
    decision: null,
    decisionEvidenceReference: null,
    decisionReason: null,
  };
}
const inside = (x: { startsAt: string; endsAt: string }, at: string) =>
  at >= x.startsAt && at < x.endsAt;
function periodView({ world, now }: Call, x: DirectorSlice['periods'][number]): PeriodDto {
  const finished = Date.parse(x.endsAt) <= now.getTime();
  // A past lesson without a result has no commission yet.
  const blockers = x.closedAt
    ? 0
    : world.lessons.filter(
        (l) =>
          l.kind === 'REGULAR' &&
          l.status === 'SCHEDULED' &&
          Date.parse(l.endsAt) < now.getTime() &&
          inside(x, l.startsAt),
      ).length;
  return { ...x, finished, blockers, readyToClose: finished && !x.closedAt && !blockers };
}
const periodHere = ({ world, params }: Call) =>
  byId(own(world).periods, params.id!) ?? refuse(404, 'PERIOD_NOT_FOUND');
function periodDisputes({ world }: Call, x: DirectorSlice['periods'][number]) {
  const item = (lesson: Lesson, task: Task | null) => ({
    lessonId: lesson.id,
    taskId: task?.id ?? null,
    reportId: task ? null : (lesson.reports.at(-1)?.id ?? null),
    sourceEntryId: null,
    managerId: byId(world.pupils, lesson.pupilId)?.managerId ?? null,
    managerAtCloseId: null,
    sourceVersion: task?.version ?? 1,
    statusAtClose: null,
    currentStatus: task?.status ?? 'DISPUTED',
    resolvedAt: null,
    correctionEntryId: null,
  });
  if (x.closedAt) return [];
  return [
    ...disputedLessons(world)
      .filter((l) => inside(x, l.startsAt))
      .map((l) => item(l, null)),
    ...office(world).tasks.flatMap((t) => {
      const lesson = t.type === 'CHARGE_DISPUTE' && isOpen(t) && byId(world.lessons, t.lessonId!);
      return lesson && inside(x, lesson.startsAt) ? [item(lesson, t)] : [];
    }),
  ];
}
const revisionOf = (items: ReturnType<typeof periodDisputes>) =>
  items
    .map((x) => `${(x.taskId ?? x.lessonId).slice(-6)}${x.sourceVersion}`)
    .join('')
    .replace(/[^0-9a-f]/g, '')
    .padStart(64, '0')
    .slice(-64);

// ---- rules of the academy ----

const versionState = (now: Date, x: { validFrom: string; validTo?: string | null }) =>
  Date.parse(x.validFrom) > now.getTime()
    ? ('SCHEDULED' as const)
    : x.validTo && Date.parse(x.validTo) <= now.getTime()
      ? ('ENDED' as const)
      : ('ACTIVE' as const);
const saleView = (now: Date, x: SaleConditionVersionDto): SaleConditionVersionDto => {
  const state = versionState(now, x);
  return { ...x, status: state === 'ENDED' ? 'RETIRED' : state };
};
/** What managers can sell now. */
function syncSale(world: World, now: Date) {
  office(world).sale = own(world)
    .sale.map((x) => saleView(now, x))
    .filter((x) => x.status === 'ACTIVE')
    .map((x) => ({
      id: x.id,
      code: x.code,
      lessons: x.lessonCount,
      lessonPrice: bani(x.unitPrice),
    }));
}
function hoursView({ world, now }: Call): HoursVersionDto[] {
  const all = [...own(world).hours].sort((a, b) => b.validFrom.localeCompare(a.validFrom));
  const current = all.find((x) => Date.parse(x.validFrom) <= now.getTime());
  return all.map((x) => ({
    ...x,
    status:
      Date.parse(x.validFrom) > now.getTime() ? 'SCHEDULED' : x === current ? 'ACTIVE' : 'ENDED',
  }));
}
const startOf = ({ body, now }: Call) => {
  const from = body.validFrom ? Date.parse(body.validFrom) : now.getTime();
  // The clock of the form may be a second behind.
  if (from < now.getTime() - 60_000) refuse(422, 'SETTING_DATE_IN_PAST');
  return iso(Math.max(from, now.getTime()));
};

export const directorRoutes: Routes = {
  ...staffRoutes,
  'GET /director/me': (call) => {
    const { world, now } = call;
    return {
      actorContext: {
        accountId: '00000000-0000-4000-8000-000000000001',
        role: 'DIRECTOR',
        staffProfileId: world.me.director,
        teacherProfileId: null,
        displayName: world.directorName,
        timezone: 'Europe/Chisinau',
        timezoneSource: 'SCHOOL_CONFIGURATION',
        asOf: now.toISOString(),
        accountUpdatedAt: null,
        profileUpdatedAt: null,
      },
      staffId: world.me.director,
      displayName: world.directorName,
      role: 'DIRECTOR',
      timezone: 'Europe/Chisinau',
      pending: counts(call),
      openEscalations: escalated(world).filter((x) => x.escalation.state === 'OPEN').length,
    };
  },

  'GET /director/decisions': (call) => {
    const { query } = call;
    const all = decisions(call).filter((x) => !query.get('kind') || x.kind === query.get('kind'));
    const from = Number(query.get('cursor') ?? 0);
    const to = from + Number(query.get('limit') ?? 20);
    return {
      items: all
        .slice(from, to)
        .map((x): DecisionItemDto => without(without(x, 'commands'), 'facts')),
      nextCursor: to < all.length ? String(to) : null,
    };
  },
  'GET /director/decisions/summary': counts,
  'GET /director/decisions/:kind/:id': (call) =>
    decisions(call).find((x) => x.kind === call.params.kind && x.id === call.params.id) ??
    refuse(404, 'NOT_FOUND'),
  'POST /director/schedule-exceptions/:id/approve': (call) => {
    const { world, params, now } = call;
    const x = byId(office(world).changes, params.id!) ?? refuse(404, 'CHANGE_REQUEST_NOT_FOUND');
    if (x.approvedAt) refuse(409, 'CHANGE_REQUEST_ALREADY_APPROVED');
    if (!change(world, now, x).ready) refuse(409, 'CHANGE_REQUEST_STALE');
    x.approvedAt = now.toISOString();
    return decided(call, 'SCHEDULE_EXCEPTION', x.id, 'APPROVED', { lessonId: x.lessonId });
  },
  'POST /director/disputes/:id/approve': (call) => {
    const { world, params, body, now } = call;
    const x = byId(office(world).tasks, params.id!) ?? refuse(404, 'TASK_NOT_FOUND');
    if (!isOpen(x)) refuse(409, 'TASK_ALREADY_RESOLVED');
    if (x.version !== body.version) refuse(409, 'TASK_VERSION_CONFLICT');
    if (x.approval !== 'AWAITING_DIRECTOR') refuse(409, 'MANUAL_FINANCE_REVIEW_REQUIRED');
    giveBack(call, byId(world.lessons, x.lessonId!)!, 'Занятие возвращено семье по спору.');
    closeTask(x, 'RESOLVED', now, { note: 'Занятие возвращено семье.' });
    return decided(call, 'DISPUTE', x.id, 'APPROVED');
  },
  'POST /director/requests/:id/approve': (call) => {
    const x = refundHere(call);
    x.decided = 'APPROVED';
    return decided(call, 'REFUND_REQUEST', x.id, 'APPROVED');
  },
  'POST /director/requests/:id/decline': (call) => {
    const x = refundHere(call);
    x.decided = 'DECLINED';
    return decided(call, 'REFUND_REQUEST', x.id, 'DECLINED');
  },

  'GET /director/escalations': ({ world, query }) => {
    const state = query.get('state');
    return {
      items: escalated(world)
        .filter((x) => !state || x.escalation.state === state)
        .sort((a, b) => a.escalation.at.localeCompare(b.escalation.at))
        .map((x) => escalationView(world, x)),
      nextCursor: null,
    };
  },
  'GET /director/escalations/:id': (call) => escalationView(call.world, escalationHere(call)),
  'POST /director/escalations/:id/accept': (call) => {
    const x = escalationHere(call);
    if (x.escalation.state === 'CLOSED') refuse(409, 'ESCALATION_CLOSED');
    if (x.escalation.state === 'ACCEPTED') refuse(409, 'ESCALATION_ALREADY_ACCEPTED');
    x.escalation.state = 'ACCEPTED';
    x.escalation.acceptedAt = call.now.toISOString();
    return escalationView(call.world, x);
  },
  'POST /director/escalations/:id/hand-back': (call) => {
    const { world } = call;
    const x = escalationHere(call);
    if (x.escalation.state === 'CLOSED') refuse(409, 'ESCALATION_CLOSED');
    const { status = 'AVAILABLE' } = office(world).availability[x.managerId] ?? {};
    if (staff(world).off[x.managerId] || status !== 'AVAILABLE')
      refuse(409, 'MANAGER_NOT_AVAILABLE');
    x.escalation.state = 'CLOSED';
    x.status = 'IN_PROGRESS';
    x.version += 1;
    return escalationView(world, x);
  },

  'GET /director/finance/unresolved': ({ world, query }) => {
    const period = query.get('periodId') && byId(own(world).periods, query.get('periodId')!);
    const items = disputedLessons(world).filter((x) => !period || inside(period, x.startsAt));
    return {
      periodId: query.get('periodId'),
      counts: {
        UNACCRUED_LESSON: 0,
        DISPUTED_LESSON: items.length,
        OPEN_PAYOUT_ATTEMPT: 0,
        DRAFT_LEDGER_ENTRY: 0,
      },
      items: items.map((x) => ({
        kind: 'DISPUTED_LESSON',
        id: x.id,
        at: x.startsAt,
        teacherName: teacherOf(world, x.teacherId).name,
        studentName: x.pupilName,
        amount: null,
        currency: null,
        detail: 'DISPUTED',
      })),
    };
  },
  'GET /director/lessons/:id/outcome-dispute': ({ world, params }) =>
    own(world).reviews[params.id!] ?? disputeReview(world, params.id!),
  'POST /director/lessons/:id/outcome-dispute/resolve': (call) => {
    const { world, params, body, now } = call;
    const x = byId(world.lessons, params.id!) ?? refuse(404, 'LESSON_DISPUTE_NOT_FOUND');
    if (x.status !== 'DISPUTED') refuse(409, 'LESSON_DISPUTE_ALREADY_RESOLVED');
    const report = x.reports.at(-1)!;
    if (report.id !== body.reportId) refuse(409, 'LESSON_DISPUTE_REPORT_CHANGED');
    const conducted = body.result === 'CONDUCTED';
    const startedAt = report.actualStartedAt ?? body.actualStartedAt ?? null;
    if (conducted && !startedAt) refuse(422, 'DOCUMENTED_LESSON_START_REQUIRED');
    const review = disputeReview(world, x.id);
    x.status = conducted ? 'CONDUCTED' : 'CANCELLED';
    x.reports.push({
      id: nextId(world),
      version: report.version + 1,
      result: body.result,
      studentNoShow: false,
      actualStartedAt: startedAt,
      durationMin: conducted ? body.durationMin : null,
      note: body.reason,
      reportedAt: now.toISOString(),
    });
    const plan = x.enrollmentId && planOf(world, x.enrollmentId);
    if (conducted && plan) plan.remaining = Math.max(0, plan.remaining - 1);
    const decision: LessonDisputeDecisionDto = {
      id: nextId(world),
      lessonId: x.id,
      reportId: report.id,
      outcomeId: null,
      originPeriodId: null,
      directorId: world.me.director,
      result: body.result,
      reconstructedSnapshot: false,
      decidedAt: now.toISOString(),
      requiresFinancialDecision: false,
    };
    own(world).reviews[x.id] = {
      ...review,
      decision,
      decisionEvidenceReference: body.evidenceReference,
      decisionReason: body.reason,
    };
    return decision;
  },

  'GET /director/commission': ({ world, query, now }) => {
    const teacher = byId(people(world), query.get('teacherId')!) ?? notFound();
    const month = query.get('month') ?? monthOf(now);
    return commissionMonth(world, teacher.id, month, now, teacher.name);
  },
  'POST /director/commission/:id/correct': ({ world, params, body, now }) =>
    correctCommission(world, params.id!, body, now),
  'POST /director/teachers/:id/points': ({ world, params, body, now }) =>
    correctPoints(world, params.id!, body, now),

  'GET /director/periods': (call) => ({
    items: own(call.world)
      .periods.map((x) => periodView(call, x))
      .sort((a, b) => b.startsAt.localeCompare(a.startsAt)),
  }),
  'POST /director/periods': (call) => {
    const { world, body } = call;
    const days = (Date.parse(body.endsAt) - Date.parse(body.startsAt)) / DAY;
    if (!(days >= 1 && days <= 32)) refuse(422, 'INVALID_PERIOD');
    if (own(world).periods.some((x) => body.startsAt < x.endsAt && body.endsAt > x.startsAt))
      refuse(409, 'PERIOD_OVERLAP');
    const x = { id: nextId(world), startsAt: body.startsAt, endsAt: body.endsAt, closedAt: null };
    own(world).periods.push(x);
    return periodView(call, x);
  },
  'GET /director/periods/:id/disputes': (call) => {
    const x = periodHere(call);
    const items = periodDisputes(call, x);
    return {
      periodId: x.id,
      startsAt: x.startsAt,
      endsAt: x.endsAt,
      closedAt: x.closedAt,
      closedById: x.closedAt ? call.world.me.director : null,
      revision: x.closedAt ? null : revisionOf(items),
      total: items.length,
      page: 1,
      items,
    };
  },
  'POST /director/periods/:id/close': (call) => {
    const x = periodHere(call);
    const view = periodView(call, x);
    if (x.closedAt) refuse(409, 'PERIOD_ALREADY_CLOSED');
    if (!view.finished) refuse(409, 'PERIOD_NOT_FINISHED');
    if (view.blockers) refuse(409, 'PERIOD_HAS_UNRESOLVED_FACTS');
    const items = periodDisputes(call, x);
    const sent = call.body?.disputesRevision;
    if (items.length && !sent) refuse(409, 'PERIOD_DISPUTES_CONFIRMATION_REQUIRED');
    if (items.length && sent !== revisionOf(items)) refuse(409, 'PERIOD_DISPUTES_CHANGED');
    x.closedAt = call.now.toISOString();
    return periodView(call, x);
  },

  'POST /director/family-receipts/:id/revoke': (call) => {
    const { world, params, body, now } = call;
    const x = byId(office(world).receipts, params.id!) ?? notFound();
    if (receiptState(x) !== 'VERIFIED') refuse(409, 'RECEIPT_NOT_VERIFIED');
    let retired = 0;
    let used = 0;
    for (const place of x.allocations) {
      const purchase = byId(office(world).purchases, place.purchaseId)!;
      const plan = planOf(world, purchase.enrollmentId);
      // Lessons that already took place stay; the unused ones close.
      const closed = Math.min(plan?.remaining ?? 0, purchase.opened);
      if (plan) plan.remaining -= closed;
      retired += closed;
      used += purchase.opened - closed;
      purchase.opened = 0;
    }
    x.revocation = {
      reason: body.reason,
      revokedAt: now.toISOString(),
      retiredLessons: retired,
      usedLessons: used,
    };
    return receiptView(call, x);
  },
  'POST /director/purchases/:id/half': (call) => {
    const { world, params, body, now } = call;
    const x = byId(office(world).purchases, params.id!) ?? notFound();
    if (x.half) refuse(409, 'HALF_ALREADY_APPROVED');
    if (x.lessons < 16) refuse(409, 'HALF_NOT_POSSIBLE');
    if (paidFor(office(world), x) * 2 < priceOf(x)) refuse(409, 'HALF_NOT_PAID');
    if (body.restDueOn < dayOf(now.toISOString())) refuse(422, 'REST_DATE_INVALID');
    x.half = { restDueOn: body.restDueOn, reason: body.reason, approvedAt: now.toISOString() };
    openLessons(world, office(world), x, now);
    return purchaseView(call, x);
  },

  'GET /director/sale-conditions': ({ world, now }) => ({
    items: own(world).sale.map((x) => saleView(now, x)),
    next: null,
  }),
  'POST /director/sale-conditions/publish': (call) => {
    const { world, body, now } = call;
    const history = own(world).sale.filter((x) => x.code === body.code);
    const last = history.at(-1);
    if (body.lessonCount < 8) refuse(422, 'SALE_LESSON_COUNT_TOO_LOW');
    const price = bani(body.priceBeforeDiscount) - bani(body.discount);
    if (price <= 0) refuse(422, 'INVALID_SALE_CONDITION_PRICE');
    if (price % body.lessonCount) refuse(422, 'SALE_PRICE_ALLOCATION_REQUIRES_REVIEW');
    if (body.expectedVersion !== (last?.version ?? 0)) refuse(409, 'SALE_VERSION_CHANGED');
    const validFrom = startOf(call);
    if (last && !last.validTo) last.validTo = validFrom;
    const made: SaleConditionVersionDto = {
      id: nextId(world),
      code: body.code,
      version: (last?.version ?? 0) + 1,
      category: body.category,
      lessonMinutes: body.category === 'FUTURE_SKILLS' ? 90 : 60,
      lessonCount: body.lessonCount,
      durationDays: body.durationDays,
      priceBeforeDiscount: money(bani(body.priceBeforeDiscount)),
      discount: money(bani(body.discount)),
      price: money(price),
      unitPrice: money(price / body.lessonCount),
      currency: CURRENCY,
      validFrom,
      validTo: null,
      status: 'ACTIVE',
      publishedById: world.me.director,
      publicationBasis: body.basis,
      retiredById: null,
      retirementBasis: null,
    };
    own(world).sale.push(made);
    syncSale(world, now);
    return saleView(now, made);
  },
  'POST /director/sale-conditions/:id/retire': ({ world, params, body, now }) => {
    const x = byId(own(world).sale, params.id!) ?? notFound();
    if (x.validTo) refuse(409, 'SALE_CONDITION_NOT_RETIRABLE');
    // A price that has not started is withdrawn by an empty period.
    x.validTo = iso(Math.max(now.getTime(), Date.parse(x.validFrom) + 1));
    x.retiredById = world.me.director;
    x.retirementBasis = body.basis;
    syncSale(world, now);
    return saleView(now, x);
  },

  'POST /subjects': ({ world, body }) => {
    if (world.subjects.some((x) => x.code === body.code)) refuse(409, 'CONFLICT');
    const x = { id: nextId(world), code: body.code, name: body.name };
    world.subjects.push(x);
    office(world).subjectInfo[x.id] = { closedAt: null, category: body.category };
    return { ...x, category: body.category };
  },
  'POST /director/subjects/:id/state': ({ world, params, body, now }) => {
    const x = byId(world.subjects, params.id!) ?? notFound();
    const info = (office(world).subjectInfo[x.id] ??= {
      closedAt: null,
      category: x.code === 'PYTHON' ? 'FUTURE_SKILLS' : 'SCHOOL_EDUCATION',
    });
    if (body.open === !info.closedAt) refuse(409, 'SUBJECT_STATE_UNCHANGED');
    info.closedAt = body.open ? null : now.toISOString();
    return {
      ...x,
      ...info,
      pupils: world.enrollments.filter((e) => e.subjectId === x.id).length,
    };
  },

  'GET /director/academy-hours': (call) => ({ items: hoursView(call) }),
  'POST /director/academy-hours': (call) => {
    const { world, body } = call;
    if (body.days.some((x: { opens: string; closes: string }) => x.opens >= x.closes))
      refuse(422, 'WORKING_HOURS_INVALID');
    const id = nextId(world);
    own(world).hours.push({ id, days: body.days, validFrom: startOf(call), basis: body.basis });
    return hoursView(call).find((x) => x.id === id);
  },
  'GET /director/operator-versions': ({ world, now }) => ({
    items: own(world).operators.map((x) => ({ ...x, status: versionState(now, x) })),
  }),
  'POST /director/operator-versions': ({ world, body, now }) => {
    const last = own(world).operators.at(-1);
    if (last) last.validTo = body.validFrom;
    const x = {
      id: nextId(world),
      legalName: body.legalName,
      legalForm: body.legalForm,
      registrationNumber: body.registrationNumber ?? null,
      validFrom: body.validFrom,
      validTo: null,
    };
    own(world).operators.push(x);
    return { ...x, status: versionState(now, x) };
  },
  'POST /director/contract-revisions': ({ world, body }) => {
    const { revisions } = office(world);
    for (const x of revisions)
      if (x.kind === body.kind && x.locale === body.locale) x.current = false;
    const made = {
      id: nextId(world),
      kind: body.kind,
      revision: body.revision,
      locale: body.locale,
      publishedAt: body.publishedAt,
      textSha256: null,
      marks: body.marks ?? [],
      requiredMarks: body.requiredMarks ?? [],
    };
    revisions.push({ ...made, current: true });
    return made;
  },
  'GET /director/document-templates': ({ world }) => ({ items: own(world).templates }),
  'POST /director/document-templates': (call) => {
    const { world, body, now } = call;
    const x = own(world).templates.find((t) => t.kind === body.kind) ?? notFound();
    if (x.version !== body.expectedVersion) refuse(409, 'VERSION_CONFLICT');
    return Object.assign(x, {
      version: x.version + 1,
      ro: body.ro,
      ru: body.ru,
      validDays: body.validDays ?? null,
      retentionYears: body.retentionYears ?? null,
      publishedAt: now.toISOString(),
      publishedBy: world.directorName,
    });
  },

  'GET /qa/queues': ({ world, now }) => {
    const { deadJob } = own(world);
    return {
      checkedAt: now.toISOString(),
      outbox: {
        pending: 2,
        ready: 1,
        waitingRetry: 1,
        inFlight: 0,
        expiredLeases: 0,
        dead: deadJob.repeated ? 0 : 1,
        oldestReadySeconds: 25,
      },
      jobs: {
        waiting: 0,
        ready: 0,
        oldestReadySeconds: null,
        running: 0,
        expiredLeases: 0,
        failed: 0,
        reconciliationRequired: 0,
      },
      recovery: { waiting: 0, needsManual: 0 },
      latestDead: deadJob.repeated
        ? []
        : [
            {
              id: deadJob.id,
              topic: 'document.issue.v1',
              attempts: 5,
              lastErrorCode: 'LEASE_EXPIRED',
              failedAt: iso(Date.parse(world.createdAt) - 3 * HOUR),
              replayStatus: null,
              repeatable: true,
            },
          ],
    };
  },
  'GET /qa/components': ({ now }) => ({
    api: 'ok',
    db: 'ok',
    worker: 'ok',
    workerLastSeenAt: iso(now.getTime() - 20_000),
    migrationVersion: null,
    checkedAt: now.toISOString(),
  }),
  'POST /qa/outbox/:id/repeat': ({ world, params }) => {
    own(world).deadJob.repeated = true;
    return { eventId: params.id, status: 'QUEUED' };
  },
};
