import type {
  ContactDto,
  ContractDto,
  ContractRevisionViewDto,
  EscalationDto,
  FamilyReceiptDto,
  IssuedDocumentDto,
  LeadDto,
  ManagerAvailabilityDto,
  ManagerTaskDto,
  PupilSubjectDto,
  RepresentativeLinkDto,
  SubjectItemDto,
} from '@online-school/api-contracts';
import {
  byId,
  DAY,
  HOUR,
  nextId,
  schoolTime,
  slice,
  uid,
  type Lesson,
  type Plan,
  type Pupil,
  type World,
} from './world';

/**
 * What the office keeps about families: leads, tasks, purchases, receipts, papers and talks.
 * The manager and the director look at the same records, so both cabinets read them from here.
 * Money is kept in bani, whole numbers, and leaves as a decimal string.
 */
export type LeadStage = LeadDto['stage'];
export type TaskType = ManagerTaskDto['type'];

export interface Lead {
  id: string;
  version: number;
  stage: LeadStage;
  audience: 'CHILD' | 'ADULT';
  name: string;
  guardian: string | null;
  phone: string | null;
  email: string | null;
  subjectId: string;
  grade: number | null;
  source: LeadDto['source'];
  comment: string | null;
  createdAt: string;
  stageChangedAt: string;
  managerId: string;
  /** The card made for the trial lesson or the purchase. */
  pupilId: string | null;
  trialLessonId: string | null;
  feedback: string | null;
  duplicate: boolean;
  lostReason: LeadDto['lostReason'];
  lostComment: string | null;
  history: LeadDto['history'];
}
export interface Escalation {
  id: string;
  at: string;
  state: EscalationDto['state'];
  reason: EscalationDto['reason'];
  acceptedAt: string | null;
}
export interface Task {
  id: string;
  type: TaskType;
  status: ManagerTaskDto['status'];
  version: number;
  title: string;
  managerId: string;
  pupilId: string | null;
  leadId: string | null;
  lessonId: string | null;
  planId: string | null;
  /** Words of the family or of the author of the task. */
  text: string;
  preferredDate: string | null;
  createdAt: string;
  dueAt: string;
  /** Nobody took the task in time: it went to the director. */
  escalation: Escalation | null;
  approval: ManagerTaskDto['approvalStatus'];
  resolution: Record<string, string> | null;
  resolvedAt: string | null;
}
export interface Purchase {
  id: string;
  enrollmentId: string;
  teacherId: string;
  contractId: string;
  planCode: string;
  lessons: number;
  listLessonPrice: number;
  lessonPrice: number;
  createdAt: string;
  closed: boolean;
  /** Lessons opened by checked money. */
  opened: number;
  half: { restDueOn: string; reason: string; approvedAt: string } | null;
}
export interface Receipt {
  id: string;
  pupilId: string;
  teacherId: string;
  payerId: string;
  amount: number;
  paidOn: string;
  bankOperationRef: string | null;
  registeredBy: string;
  registeredAt: string;
  verifiedBy: string | null;
  verifiedAt: string | null;
  rejectedReason: string | null;
  allocations: { purchaseId: string; amount: number; counted: boolean }[];
  questions: FamilyReceiptDto['questions'];
  revocation: FamilyReceiptDto['revocation'];
}
export interface Representative extends Omit<RepresentativeLinkDto, 'openContracts'> {
  pupilId: string;
}
export interface Assignment {
  id: string;
  enrollmentId: string;
  teacherId: string;
  since: string;
  until: string | null;
}
/** A late change of a lesson: the director agrees first, then the manager repeats it. */
export interface Change {
  id: string;
  lessonId: string;
  /** The lesson as it was when the director was asked: a later change makes the request stale. */
  lessonStartsAt: string;
  action: 'RESCHEDULE' | 'CANCEL';
  startsAt: string | null;
  teacherId: string | null;
  reason: string;
  requestedBy: string;
  requestedAt: string;
  taskId: string | null;
  approvedAt: string | null;
}
export interface SaleCondition {
  id: string;
  code: string;
  lessons: number;
  lessonPrice: number;
}
export interface Office {
  leads: Lead[];
  tasks: Task[];
  purchases: Purchase[];
  receipts: Receipt[];
  contacts: ContactDto[];
  representatives: Representative[];
  revisions: ContractRevisionViewDto[];
  contracts: ContractDto[];
  documents: IssuedDocumentDto[];
  assignments: Assignment[];
  /** Pauses and endings of subjects; a subject without a record is simply going on. */
  subjects: Record<string, Pick<PupilSubjectDto, 'state' | 'endedAt' | 'history'>>;
  archive: Record<
    string,
    { id: string; kind: 'ARCHIVED' | 'RESTORED'; reason: string; at: string; author: string }[]
  >;
  /** Pupils who can sign in, with the address of the account. */
  accounts: Record<string, string>;
  notes: Record<string, string>;
  versions: Record<string, number>;
  availability: Record<string, ManagerAvailabilityDto>;
  sale: SaleCondition[];
  changes: Change[];
  /** What the director changed about subjects; a subject without a record is open for new pupils. */
  subjectInfo: Record<string, { closedAt: string | null; category: SubjectItemDto['category'] }>;
  /** The undelivered letter was sent again. */
  mailRepeated: boolean;
}

export const CURRENCY = 'MDL';
/** The API reads a day of the calendar, the demo keeps the same form. */
export const dayOf = (iso: string) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Chisinau' }).format(new Date(iso));
export const money = (bani: number) => (bani / 100).toFixed(2);
export const bani = (amount: string) => Math.round(Number(amount) * 100);
export const LESSON_PRICE = 35_000;
const PERIOD_DAYS = 60;
const PDF_HASH = null;

export const without = <T extends object, K extends keyof T>(x: T, key: K): Omit<T, K> => {
  const rest: Partial<T> = { ...x };
  delete rest[key];
  return rest as Omit<T, K>;
};
export const isOpen = (x: Task) => x.status === 'OPEN' || x.status === 'IN_PROGRESS';
export const isOverdue = (x: Task, now: Date) => isOpen(x) && Date.parse(x.dueAt) < now.getTime();
export const managerName = (world: World, id: string) => byId(world.managers, id)?.name ?? '';
export const pupilOf = (world: World, enrollmentId: string) =>
  byId(world.pupils, byId(world.enrollments, enrollmentId)!.pupilId)!;
export const priceOf = (x: Purchase) => x.lessons * x.lessonPrice;

export const receiptState = (x: Receipt): FamilyReceiptDto['state'] =>
  x.revocation
    ? 'REVOKED'
    : x.verifiedAt
      ? 'VERIFIED'
      : x.rejectedReason
        ? 'REJECTED'
        : x.questions.some((q) => !q.resolvedAt)
          ? 'QUESTION'
          : 'CHECKING';
export const receiptsOf = (office: Office, purchaseId: string) =>
  office.receipts.filter((r) => r.allocations.some((a) => a.purchaseId === purchaseId));
export const paidFor = (office: Office, x: Purchase) =>
  office.receipts
    .filter((r) => receiptState(r) === 'VERIFIED')
    .flatMap((r) => r.allocations)
    .filter((a) => a.purchaseId === x.id && a.counted)
    .reduce((sum, a) => sum + a.amount, 0);

/** Every paid lesson moves the period of the subject; the first money makes the family a client. */
export function openLessons(world: World, office: Office, x: Purchase, now: Date) {
  const paid = paidFor(office, x);
  const allowed =
    paid >= priceOf(x) ? x.lessons : x.half && paid * 2 >= priceOf(x) ? x.lessons >> 1 : 0;
  const added = allowed - x.opened;
  if (added <= 0) return;
  x.opened = allowed;
  const until = new Date(now.getTime() + PERIOD_DAYS * DAY).toISOString();
  const plan = world.plans.find((p) => p.enrollmentId === x.enrollmentId);
  const fresh: Plan = {
    id: plan?.id ?? nextId(world),
    enrollmentId: x.enrollmentId,
    name: `${x.lessons} занятий по 60 минут`,
    total: added,
    remaining: added,
    validFrom: now.toISOString(),
    validUntil: until,
    frozenFrom: null,
    frozenUntil: null,
  };
  if (!plan) world.plans.push(fresh);
  else if (plan.remaining > 0) {
    plan.total += added;
    plan.remaining += added;
    plan.validUntil = until;
  } else Object.assign(plan, fresh);
  const pupil = pupilOf(world, x.enrollmentId);
  if (pupil.status !== 'FROZEN') pupil.status = 'ACTIVE';
  for (const task of office.tasks)
    if (task.planId === fresh.id && isOpen(task))
      closeTask(task, 'RESOLVED', now, { note: 'Занятия продлены.' });
  const lead = office.leads.find((l) => l.pupilId === pupil.id && l.stage === 'AWAITING_PAYMENT');
  if (lead) moveLead(office, lead, 'CONVERTED', now, false);
}

export function moveLead(office: Office, x: Lead, to: LeadStage, now: Date, byManager = true) {
  const at = now.toISOString();
  x.history.push({ from: x.stage, to, at, byManager });
  x.stage = to;
  x.stageChangedAt = at;
  x.version += 1;
  const closes: TaskType[] =
    to === 'IN_PROGRESS' ? ['LEAD_FOLLOWUP'] : ['LEAD_FOLLOWUP', 'ASSIGN_TEACHER'];
  for (const task of office.tasks)
    if (task.leadId === x.id && isOpen(task) && closes.includes(task.type))
      closeTask(task, 'RESOLVED', now);
}
export function closeTask(
  x: Task,
  status: 'RESOLVED' | 'REJECTED',
  now: Date,
  resolution: Record<string, string> | null = null,
) {
  x.status = status;
  x.version += 1;
  x.resolvedAt = now.toISOString();
  x.resolution = resolution;
  if (x.escalation) x.escalation.state = 'CLOSED';
}

type NewTask = Pick<Task, 'type' | 'title' | 'managerId' | 'dueAt'> & Partial<Task>;
export const newTask = (id: string, at: string, x: NewTask): Task => ({
  id,
  status: 'OPEN',
  version: 1,
  pupilId: null,
  leadId: null,
  lessonId: null,
  planId: null,
  text: '',
  preferredDate: null,
  createdAt: at,
  escalation: null,
  approval: 'NONE',
  resolution: null,
  resolvedAt: null,
  ...x,
});
/** A request of the pupil becomes a task of the family's manager. */
export function pupilRequest(
  world: World,
  lesson: Lesson,
  type: 'RESCHEDULE_REQUEST' | 'CHARGE_DISPUTE',
  text: string,
  preferredDate: string | null,
  now: Date,
) {
  const task = newTask(nextId(world), now.toISOString(), {
    type,
    title: type === 'CHARGE_DISPUTE' ? 'Спор по занятию' : 'Просьба о переносе урока',
    managerId: byId(world.pupils, lesson.pupilId)!.managerId,
    dueAt: new Date(now.getTime() + 2 * HOUR).toISOString(),
    pupilId: lesson.pupilId,
    lessonId: lesson.id,
    text,
    preferredDate,
  });
  office(world).tasks.push(task);
  return task.id;
}

export const office = (world: World): Office =>
  slice(world, 'office', () => createOffice(world, new Date(world.createdAt)));

/** Leads: name, class, parent, subject, source, stage, minutes since it came, next step in minutes. */
const LEADS: [
  string,
  number | null,
  string | null,
  string,
  Lead['source'],
  LeadStage,
  number,
  number | null,
  string | null,
][] = [
  [
    'Ева Лунгу',
    7,
    'Татьяна Лунгу',
    'MATH',
    'SITE',
    'NEW',
    40,
    80,
    'Отстаёт по алгебре, хотят два занятия в неделю.',
  ],
  [
    'Марк Олару',
    5,
    'Сергей Олару',
    'ENGLISH',
    'PHONE',
    'NEW',
    320,
    -200,
    'Просили перезвонить после обеда.',
  ],
  ['Виктория Пыслару', 10, 'Ольга Пыслару', 'PHYSICS', 'SITE', 'NEW', 20, 100, null],
  [
    'Давид Гылкэ',
    8,
    'Раиса Гылкэ',
    'IT',
    'MESSENGER',
    'IN_PROGRESS',
    2 * 1440,
    1300,
    'Интересуют основы программирования.',
  ],
  [
    'Арина Стратан',
    null,
    null,
    'ENGLISH',
    'REFERRAL',
    'IN_PROGRESS',
    4 * 1440,
    -900,
    'Для работы, удобно после 18:00.',
  ],
  [
    'Лев Ткачук',
    9,
    'Ирина Ткачук',
    'ROMANIAN',
    'SITE',
    'IN_PROGRESS',
    3 * 1440,
    2600,
    'Подготовка к экзамену.',
  ],
  [
    'Алиса Морарь',
    6,
    'Наталья Морарь',
    'MATH',
    'SITE',
    'TRIAL',
    3 * 1440,
    null,
    'Спокойный преподаватель, девочка стесняется.',
  ],
  ['Егор Цуркан', 9, 'Виорел Цуркан', 'PHYSICS', 'REFERRAL', 'TRIAL', 6 * 1440, 240, null],
  [
    'Ульяна Кожокару',
    8,
    'Алина Кожокару',
    'ENGLISH',
    'PHONE',
    'AWAITING_PAYMENT',
    9 * 1440,
    1500,
    null,
  ],
  ['Роман Попеску', 11, 'Михаил Попеску', 'MATH', 'SITE', 'LOST', 12 * 1440, null, null],
  ['Мирон Дабижа', 4, 'Елена Дабижа', 'ENGLISH', 'MESSENGER', 'LOST', 18 * 1440, null, null],
];

/** Requests of the other managers: manager, name, class, parent, subject, source, stage, minutes ago. */
const OTHER_LEADS: [number, string, number, string, string, Lead['source'], LeadStage, number][] = [
  [1, 'Матей Рошка', 6, 'Диана Рошка', 'MATH', 'SITE', 'IN_PROGRESS', 2900],
  [1, 'Злата Бырсан', 9, 'Олеся Бырсан', 'ROMANIAN', 'PHONE', 'NEW', 700],
  [2, 'Богдан Гросу', 8, 'Ирина Гросу', 'IT', 'SITE', 'IN_PROGRESS', 4300],
  [2, 'Эмилия Паскал', 5, 'Андрей Паскал', 'ENGLISH', 'REFERRAL', 'IN_PROGRESS', 5200],
];

function createOffice(world: World, now: Date): Office {
  const at = (days: number, hour: number, minute = 0) => schoolTime(now, days, hour, minute);
  const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();
  const day = (days: number) => dayOf(at(days, 12));
  const me = world.me.manager;
  const second = world.managers[1]!.id;
  const subject = (code: string) => world.subjects.find((x) => x.code === code)!.id;
  const teacher = (i: number) => world.teachers[i]!;
  const pupil = (i: number) => world.pupils[i]!;

  // The family that waits for the first payment already has a card and a teacher.
  const waiting: Pupil = {
    id: uid(4, 40),
    name: 'Ульяна Кожокару',
    grade: 8,
    parent: 'Алина Кожокару',
    phone: '+37369001140',
    email: 'family40@example.test',
    status: 'LEAD',
    managerId: me,
  };
  world.pupils.push(waiting);
  world.enrollments.push({
    id: uid(5, 40),
    pupilId: waiting.id,
    teacherId: teacher(2).id,
    subjectId: subject('ENGLISH'),
    since: at(-2, 10),
    slots: [],
  });
  const trialDone: Lesson = {
    id: uid(7, 9001),
    kind: 'TRIAL',
    enrollmentId: null,
    pupilId: uid(9, 8),
    pupilName: 'Егор Цуркан',
    teacherId: teacher(1).id,
    subjectId: subject('PHYSICS'),
    startsAt: at(-1, 17),
    endsAt: at(-1, 17, 50),
    status: 'CONDUCTED',
    noShow: false,
    meetLink: null,
    movedFrom: null,
    reports: [],
  };
  world.lessons.push(trialDone);
  world.lessons.sort((a, b) => a.startsAt.localeCompare(b.startsAt));

  const leads: Lead[] = LEADS.map(
    ([name, grade, guardian, code, source, stage, minutes, , comment], i) => {
      const createdAt = ago(minutes);
      const step = (from: LeadStage | null, to: LeadStage, share: number) => ({
        from,
        to,
        at: ago(minutes * (1 - share)),
        byManager: from !== null,
      });
      const way: Lead['history'] = [step(null, 'NEW', 0)];
      if (stage !== 'NEW') way.push(step('NEW', 'IN_PROGRESS', 0.1));
      if (stage === 'TRIAL' || stage === 'AWAITING_PAYMENT')
        way.push(step('IN_PROGRESS', 'TRIAL', 0.3));
      if (stage === 'AWAITING_PAYMENT') way.push(step('TRIAL', 'AWAITING_PAYMENT', 0.8));
      if (stage === 'LOST') way.push(step('IN_PROGRESS', 'LOST', 0.4));
      return {
        id: uid(9, i + 1),
        version: way.length,
        stage,
        audience: guardian ? 'CHILD' : 'ADULT',
        name,
        guardian,
        phone: `+3736800${2200 + i}`,
        email: i % 3 ? null : `lead${i + 1}@example.test`,
        subjectId: subject(code),
        grade,
        source,
        comment,
        createdAt,
        stageChangedAt: way.at(-1)!.at,
        managerId: me,
        pupilId: stage === 'AWAITING_PAYMENT' ? waiting.id : null,
        trialLessonId:
          i === 6
            ? (world.lessons.find((x) => x.pupilId === uid(9, 7))?.id ?? null)
            : i === 7
              ? trialDone.id
              : null,
        feedback:
          i === 7
            ? 'Хорошо понимает механику, нужны задачи посложнее. Готов вести дважды в неделю.'
            : null,
        duplicate: i === 1,
        lostReason: stage === 'LOST' ? (i === 9 ? 'PRICE' : 'SCHEDULE_MISMATCH') : null,
        lostComment: i === 9 ? 'Нашли занятия в школе.' : null,
        history: way,
      };
    },
  );
  // Two families of this month went the whole way.
  for (const [i, days] of [
    [11, 14],
    [5, 27],
  ] as const) {
    const p = pupil(i);
    leads.push({
      id: uid(9, 20 + i),
      version: 5,
      stage: 'CONVERTED',
      audience: 'CHILD',
      name: p.name,
      guardian: p.parent,
      phone: p.phone,
      email: p.email,
      subjectId: subject('MATH'),
      grade: p.grade,
      source: 'SITE',
      comment: null,
      createdAt: at(-days, 11),
      stageChangedAt: at(3 - days, 12),
      managerId: p.managerId,
      pupilId: p.id,
      trialLessonId: null,
      feedback: null,
      duplicate: false,
      lostReason: null,
      lostComment: null,
      history: [
        { from: null, to: 'NEW', at: at(-days, 11), byManager: false },
        { from: 'NEW', to: 'IN_PROGRESS', at: at(-days, 12), byManager: true },
        { from: 'IN_PROGRESS', to: 'TRIAL', at: at(-days, 13), byManager: true },
        { from: 'TRIAL', to: 'AWAITING_PAYMENT', at: at(2 - days, 15), byManager: true },
        { from: 'AWAITING_PAYMENT', to: 'CONVERTED', at: at(3 - days, 12), byManager: false },
      ],
    });
  }

  OTHER_LEADS.forEach(([manager, name, grade, guardian, code, source, stage, minutes], i) =>
    leads.push({
      id: uid(9, 60 + i),
      version: 1,
      stage,
      audience: 'CHILD',
      name,
      guardian,
      phone: `+3736800${2300 + i}`,
      email: null,
      subjectId: subject(code),
      grade,
      source,
      comment: null,
      createdAt: ago(minutes),
      stageChangedAt: ago(minutes / 2),
      managerId: world.managers[manager]!.id,
      pupilId: null,
      trialLessonId: null,
      feedback: null,
      duplicate: false,
      lostReason: null,
      lostComment: null,
      history: [{ from: null, to: 'NEW', at: ago(minutes), byManager: false }],
    }),
  );

  const tasks: Task[] = [];
  const add = (x: NewTask, createdMinutesAgo = 180) => {
    tasks.push(newTask(uid(18, tasks.length + 1), ago(createdMinutesAgo), x));
    return tasks.at(-1)!;
  };
  LEADS.forEach(([name, , , , , , minutes, next], i) => {
    if (next === null) return;
    add(
      {
        type: i === 3 || i === 5 ? 'ASSIGN_TEACHER' : 'LEAD_FOLLOWUP',
        title: `Связаться: ${name}`,
        managerId: me,
        leadId: leads[i]!.id,
        dueAt: ago(-next),
      },
      minutes,
    );
  });
  const lessonOf = (enrollment: number, past: boolean) => {
    const own = world.lessons.filter(
      (x) =>
        x.enrollmentId === world.enrollments[enrollment]!.id &&
        (past
          ? x.status === 'CONDUCTED'
          : x.status === 'SCHEDULED' && Date.parse(x.startsAt) > now.getTime() + DAY),
    );
    return (past ? own.at(-1) : own[0])?.id ?? null;
  };
  const planId = (enrollment: number) => world.plans[enrollment]!.id;
  add({
    type: 'RESCHEDULE_REQUEST',
    title: 'Просьба о переносе урока',
    managerId: me,
    pupilId: pupil(4).id,
    lessonId: lessonOf(5, false),
    text: 'В это время школьный концерт.',
    preferredDate: day(4),
    dueAt: ago(-95),
  });
  add(
    {
      type: 'CHARGE_DISPUTE',
      title: 'Спор по занятию',
      managerId: me,
      pupilId: pupil(5).id,
      lessonId: lessonOf(4, true),
      text: 'Половину урока у преподавателя не работал микрофон.',
      dueAt: ago(70),
    },
    260,
  );
  add(
    {
      type: 'GENERAL',
      title: 'Спросить, вернётся ли семья',
      managerId: me,
      pupilId: pupil(7).id,
      text: 'Период закончился шесть дней назад. Спросить, вернётся ли семья к занятиям.',
      dueAt: at(-1, 15),
      status: 'IN_PROGRESS',
      version: 2,
    },
    4 * 1440,
  );
  add({
    type: 'SUBSCRIPTION_EXPIRING',
    title: 'Период заканчивается',
    managerId: me,
    pupilId: pupil(1).id,
    planId: planId(8),
    dueAt: at(1, 12),
  });
  add({
    type: 'SUBSCRIPTION_EXPIRING',
    title: 'Период заканчивается',
    managerId: me,
    pupilId: pupil(4).id,
    planId: planId(5),
    dueAt: at(2, 12),
  });
  add({
    type: 'GENERAL',
    title: 'Заморозка скоро закончится',
    managerId: me,
    pupilId: pupil(3).id,
    text: 'Позвонить семье: заморозка заканчивается, согласовать первый урок.',
    dueAt: at(5, 12),
  });
  add(
    {
      type: 'RESCHEDULE_REQUEST',
      title: 'Просьба о переносе урока',
      managerId: me,
      pupilId: pupil(8).id,
      lessonId: lessonOf(3, false),
      text: 'Уезжаем к бабушке, можно в другой день?',
      preferredDate: day(5),
      dueAt: ago(150),
      escalation: {
        id: uid(19, 1),
        at: ago(120),
        state: 'OPEN',
        reason: 'ACCEPT_TIMEOUT',
        acceptedAt: null,
      },
    },
    330,
  );
  add(
    {
      type: 'GENERAL',
      title: 'Семья просит другого преподавателя',
      managerId: second,
      pupilId: pupil(9).id,
      text: 'Семья просит другого преподавателя математики, удобнее утром.',
      dueAt: ago(400),
      escalation: {
        id: uid(19, 2),
        at: ago(380),
        state: 'OPEN',
        reason: 'MANAGER_UNAVAILABLE',
        acceptedAt: null,
      },
    },
    900,
  );
  // The family of the second manager argues about one lesson, the teacher about the next one.
  const argued = world.lessons.filter(
    (x) => x.pupilId === pupil(9).id && x.status === 'CONDUCTED' && !x.noShow,
  );
  const disputed = argued.at(-1);
  if (disputed) {
    disputed.status = 'DISPUTED';
    Object.assign(disputed.reports.at(-1)!, {
      result: 'DISPUTED',
      note: 'Связь оборвалась на двадцатой минуте. Семья считает, что урока не было.',
    });
  }
  add(
    {
      type: 'CHARGE_DISPUTE',
      title: 'Спор по занятию',
      managerId: second,
      pupilId: pupil(9).id,
      lessonId: argued.at(-2)?.id ?? null,
      text: 'Преподаватель опоздал, занимались меньше получаса.',
      dueAt: ago(-600),
      status: 'IN_PROGRESS',
      version: 3,
      approval: 'AWAITING_DIRECTOR',
      resolution: {
        reason: 'Время входа в Meet подтверждает опоздание, предлагаю вернуть занятие.',
      },
    },
    1500,
  );
  for (const [i, days, type, title, text, note] of [
    [
      0,
      1,
      'RESCHEDULE_REQUEST',
      'Просьба о переносе урока',
      'Урок совпал с олимпиадой.',
      'Перенесли на сегодня, семья согласна.',
    ],
    [
      6,
      3,
      'GENERAL',
      'Прислать расписание',
      'Прислать расписание на январь.',
      'Расписание отправлено в Telegram.',
    ],
    [
      2,
      5,
      'GENERAL',
      'Вопрос о пробнике',
      'Семья спросила о пробном экзамене.',
      'Рассказали, как готовимся. Вопросов нет.',
    ],
  ] as const)
    add(
      {
        type,
        title,
        managerId: me,
        pupilId: pupil(i).id,
        lessonId: type === 'RESCHEDULE_REQUEST' ? lessonOf(0, true) : null,
        text,
        dueAt: at(-days, 14),
        status: 'RESOLVED',
        version: 3,
        resolution: { note },
        resolvedAt: at(-days, 13),
      },
      (days + 1) * 1440,
    );

  // The nearest lesson of another family: too late to move it without the director.
  const near = world.lessons.find(
    (x) =>
      x.kind === 'REGULAR' &&
      x.status === 'SCHEDULED' &&
      x.pupilId !== pupil(0).id &&
      Date.parse(x.startsAt) > now.getTime() + 2 * HOUR,
  );
  const changes: Change[] = near
    ? [
        {
          id: uid(41, 1),
          lessonId: near.id,
          lessonStartsAt: near.startsAt,
          action: 'RESCHEDULE',
          startsAt: at(3, 12),
          teacherId: null,
          reason: 'Ребёнок заболел сегодня утром, мама прислала справку.',
          requestedBy: managerName(world, byId(world.pupils, near.pupilId)!.managerId),
          requestedAt: ago(50),
          taskId: null,
          approvedAt: null,
        },
      ]
    : [];

  const representatives: Representative[] = world.pupils.map((p, i) => ({
    id: uid(20, i + 1),
    pupilId: p.id,
    representativeId: uid(21, i + 1),
    fullName: p.parent,
    phone: p.phone,
    email: p.email,
    role: 'PARENT',
    verification: 'VERIFIED',
    canSign: true,
    basis: 'Проверен документ родителя и свидетельство о рождении',
    verifiedAt: at(p === waiting ? -1 : -100, 12),
    verifiedBy: managerName(world, p.managerId),
    validFrom: at(p === waiting ? -1 : -100, 12),
    validTo: null,
  }));
  const parentOf = (pupilId: string) => representatives.find((x) => x.pupilId === pupilId)!;

  const revisions: ContractRevisionViewDto[] = (
    [
      'TEACHER_OPERATOR',
      'TEACHER_FAMILY',
      'PLATFORM_TERMS',
      'DATA_CONSENT',
      'TEACHER_RULES',
    ] as const
  ).flatMap((kind, i) =>
    (['ru', 'ro'] as const).map((locale, k) => ({
      id: uid(22, i * 2 + k + 1),
      kind,
      revision: '1.0',
      locale,
      publishedAt: at(-120, 10),
      textSha256: PDF_HASH,
      marks: kind === 'DATA_CONSENT' ? ['Обработка данных ученика', 'Новости и акции'] : [],
      requiredMarks: kind === 'DATA_CONSENT' ? ['Обработка данных ученика'] : [],
      current: true,
    })),
  );
  const revision = (kind: ContractDto['kind']) => {
    return without(
      revisions.find((r) => r.kind === kind && r.locale === 'ru')!,
      'current',
    );
  };
  const contracts: ContractDto[] = [];
  const sign = (
    kind: ContractDto['kind'],
    pupilId: string,
    teacherId: string | null,
    days: number,
  ) => {
    const p = byId(world.pupils, pupilId)!;
    const parent = parentOf(pupilId);
    const t = teacherId && byId(world.teachers, teacherId);
    contracts.push({
      id: uid(23, contracts.length + 1),
      kind,
      status: 'ACTIVE',
      revision: revision(kind),
      operator: null,
      teacher: t ? { id: t.id, fullName: t.name } : null,
      student: { id: p.id, fullName: p.name },
      representative: { id: parent.representativeId, fullName: parent.fullName },
      signedOn: day(days),
      validFrom: at(days, 9),
      endedAt: null,
      endReason: null,
      endCheckedAt: null,
      acceptedMarks: kind === 'DATA_CONSENT' ? ['Обработка данных ученика'] : [],
      outdated: false,
    });
    return contracts.at(-1)!.id;
  };
  for (const p of world.pupils) {
    if (p === waiting) continue;
    sign('PLATFORM_TERMS', p.id, null, -90);
    sign('DATA_CONSENT', p.id, null, -90);
  }

  const purchases: Purchase[] = [];
  const receipts: Receipt[] = [];
  const contractOf: Record<string, string> = {};
  const buy = (enrollment: number, lessons: number, days: number, opened = 0) => {
    const x = world.enrollments[enrollment]!;
    contractOf[x.id] ??= sign('TEACHER_FAMILY', x.pupilId, x.teacherId, Math.min(days, -1));
    purchases.push({
      id: uid(24, purchases.length + 1),
      enrollmentId: x.id,
      teacherId: x.teacherId,
      contractId: contractOf[x.id]!,
      planCode: `SCHOOL-${lessons}`,
      lessons,
      listLessonPrice: LESSON_PRICE,
      lessonPrice: LESSON_PRICE,
      createdAt: at(days, 11),
      closed: false,
      opened,
      half: null,
    });
    return purchases.at(-1)!;
  };
  const pay = (
    x: Purchase,
    amount: number,
    days: number,
    verified: boolean,
    questions: Receipt['questions'] = [],
  ) => {
    const p = pupilOf(world, x.enrollmentId);
    const by = managerName(world, p.managerId);
    receipts.push({
      id: uid(25, receipts.length + 1),
      pupilId: p.id,
      teacherId: x.teacherId,
      payerId: parentOf(p.id).representativeId,
      amount,
      paidOn: day(days),
      bankOperationRef: `DEMO-${7100 + receipts.length}`,
      registeredBy: by,
      registeredAt: verified ? at(days, 13) : ago(60 + 45 * receipts.length),
      verifiedBy: verified ? by : null,
      verifiedAt: verified ? at(days, 14) : null,
      rejectedReason: null,
      allocations: [{ purchaseId: x.id, amount, counted: verified }],
      questions,
      revocation: null,
    });
  };
  world.plans.forEach((plan, i) => {
    const days = Math.round((Date.parse(plan.validFrom) - now.getTime()) / DAY);
    // One family pays in two parts with the director's permission: half of the lessons is open.
    if (i === 4) {
      const x = buy(i, 16, days, 8);
      x.half = {
        restDueOn: day(3),
        reason: 'Семья переезжает, вторая часть после зарплаты.',
        approvedAt: at(days, 16),
      };
      return pay(x, priceOf(x) / 2, days, true);
    }
    const x = buy(i, plan.total, days, plan.total);
    return pay(x, priceOf(x), days, true);
  });
  const full = 8 * LESSON_PRICE;
  // Another sum of the same teacher, so it does not look like a repeat of a receipt nearby.
  pay(buy(5, 12, -1), 12 * LESSON_PRICE, 0, false);
  pay(buy(1, 8, -2), full, -1, false);
  pay(buy(8, 8, -1), full, -1, false);
  const question = (
    kind: Receipt['questions'][number]['kind'],
    note: string,
    openedBy: string,
    directorRequired: boolean,
    n: number,
  ): Receipt['questions'][number] => ({
    id: uid(26, n),
    kind,
    note,
    openedBy,
    openedAt: ago(100 * n),
    directorRequired,
    resolvedAt: null,
    resolution: null,
  });
  pay(buy(10, 12, -3), 12 * LESSON_PRICE, -2, false, [
    question(
      'UNCLEAR',
      'На снимке не видно дату перевода, попросили PDF из банка.',
      managerName(world, me),
      false,
      1,
    ),
  ]);
  pay(buy(11, 8, -4), full, -3, false, [
    question(
      'DISPUTE',
      'Преподаватель говорит, что перевод не пришёл.',
      managerName(world, second),
      true,
      2,
    ),
  ]);
  pay(buy(3, 8, -5), full / 2, -4, true);
  buy(world.enrollments.length - 1, 8, -1);
  buy(13, 8, -1);

  const contacts: ContactDto[] = (
    [
      [
        leads[1]!.id,
        'LEAD',
        90,
        'CALL',
        'NO_ANSWER',
        'Телефон не ответил, напишем в WhatsApp.',
        'Перезвонить вечером',
      ],
      [
        leads[3]!.id,
        'LEAD',
        1500,
        'TELEGRAM',
        'REACHED',
        'Хотят Python, свободны по субботам.',
        'Подобрать преподавателя',
      ],
      [
        leads[4]!.id,
        'LEAD',
        2900,
        'CALL',
        'CALLBACK_REQUESTED',
        'На работе, просит набрать после 18:00.',
        'Перезвонить',
      ],
      [
        leads[8]!.id,
        'LEAD',
        1300,
        'CALL',
        'REACHED',
        'Согласны на 8 занятий, попросили реквизиты.',
        'Дождаться квитанции',
      ],
      [
        pupil(7).id,
        'STUDENT',
        1600,
        'WHATSAPP',
        'REACHED',
        'Думают до конца недели, волнует время занятий.',
        'Предложить вечер',
      ],
      [pupil(0).id, 'STUDENT', 1700, 'CALL', 'REACHED', 'Перенесли математику на сегодня.', null],
      [
        pupil(4).id,
        'STUDENT',
        4400,
        'MESSAGE',
        'REACHED',
        'Напомнили о конце периода.',
        'Ждём квитанцию',
      ],
    ] as const
  ).map(([subjectId, subjectKind, minutes, channel, result, summary, nextAction], i) => ({
    contactId: uid(27, i + 1),
    subjectKind,
    subjectId,
    representativeId: null,
    taskId: null,
    correctsId: null,
    supersededById: null,
    channel,
    result,
    summary,
    nextAction,
    occurredAt: ago(minutes),
    recordedAt: ago(minutes - 2),
    managerId: me,
    managerName: managerName(world, me),
  }));

  return {
    leads,
    tasks,
    purchases,
    receipts,
    contacts,
    representatives,
    revisions,
    contracts,
    documents: [],
    assignments: world.enrollments.map((x, i) => ({
      id: uid(28, i + 1),
      enrollmentId: x.id,
      teacherId: x.teacherId,
      since: x.since,
      until: null,
    })),
    subjects: {},
    archive: {},
    accounts: Object.fromEntries(
      world.pupils.filter((p) => p !== waiting).map((p) => [p.id, p.email]),
    ),
    notes: { [pupil(4).id]: 'Мама просит писать в мессенджер, днём не отвечает.' },
    versions: {},
    availability: {
      [me]: { status: 'AVAILABLE', changedAt: at(0, 9) },
      [second]: { status: 'UNAVAILABLE', changedAt: ago(700) },
      [world.managers[2]!.id]: { status: 'OFF_SHIFT', changedAt: at(-1, 18) },
    },
    sale: [8, 12, 16].map((lessons, i) => ({
      id: uid(29, i + 1),
      code: `SCHOOL-${lessons}`,
      lessons,
      lessonPrice: LESSON_PRICE,
    })),
    changes,
    subjectInfo: {},
    mailRepeated: false,
  };
}
