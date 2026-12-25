/**
 * One synthetic academy shared by the four demo cabinets: what a teacher does is seen by the pupil
 * and the manager. Every person here is invented. Plain JSON only: the world is kept in the session.
 */
const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;
export const TRIAL_MIN = 50;
const ZONE = 'Europe/Chisinau';

export const uid = (kind: number, n: number) =>
  `00000000-0000-4000-9${kind.toString(16).padStart(3, '0')}-${n.toString(16).padStart(12, '0')}`;

export type SkillStatus = 'NOT_STUDIED' | 'FAMILIARIZING' | 'PRACTICING' | 'APPLYING';
export const SKILL_LADDER: SkillStatus[] = [
  'NOT_STUDIED',
  'FAMILIARIZING',
  'PRACTICING',
  'APPLYING',
];

export interface Subject {
  id: string;
  code: string;
  name: string;
}
export interface Teacher {
  id: string;
  name: string;
  subjects: string[];
}
export interface Pupil {
  id: string;
  name: string;
  grade: number;
  parent: string;
  phone: string;
  email: string;
  /** `LEAD` has a card but no paid lessons yet. */
  status: 'LEAD' | 'ACTIVE' | 'FROZEN' | 'EXPIRED' | 'ARCHIVED';
  managerId: string;
}
export interface Enrollment {
  id: string;
  pupilId: string;
  teacherId: string;
  subjectId: string;
  since: string;
  /** Weekly lessons: weekday (0 is Monday) and hour. */
  slots: [number, number][];
}
export interface LessonReport {
  id: string;
  version: number;
  result: 'CONDUCTED' | 'NOT_CONDUCTED' | 'DISPUTED';
  studentNoShow: boolean;
  actualStartedAt: string | null;
  durationMin: number | null;
  note: string;
  reportedAt: string;
}
export interface Lesson {
  id: string;
  kind: 'REGULAR' | 'TRIAL';
  /** A trial lesson belongs to a lead and has no enrollment. */
  enrollmentId: string | null;
  pupilId: string;
  pupilName: string;
  teacherId: string;
  subjectId: string;
  startsAt: string;
  endsAt: string;
  status: 'SCHEDULED' | 'CONDUCTED' | 'CANCELLED' | 'DISPUTED';
  noShow: boolean;
  meetLink: string | null;
  movedFrom: string | null;
  reports: LessonReport[];
}
export interface Skill {
  id: string;
  enrollmentId: string;
  name: string;
  category: string;
  personal: boolean;
  history: {
    id: string;
    status: SkillStatus;
    at: string;
    by: string;
    publicComment: string | null;
    internalComment: string | null;
  }[];
}
export interface Goal {
  id: string;
  enrollmentId: string;
  text: string;
  targetDate: string | null;
  status: 'ACTIVE' | 'ACHIEVED' | 'PAUSED' | 'ARCHIVED';
  skillId: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface HomeworkVersion {
  number: number;
  content: string;
  submittedAt: string;
  review: 'REVIEWED' | 'NEEDS_REVISION' | null;
  comment: string | null;
  files: FileRef[];
}
export interface FileRef {
  id: string;
  name: string;
  size: number;
  mime: string;
}
export interface Homework {
  id: string;
  enrollmentId: string;
  title: string;
  description: string;
  issuedAt: string;
  dueAt: string | null;
  cancelled: boolean;
  draft: string | null;
  files: FileRef[];
  versions: HomeworkVersion[];
}
export interface Material extends FileRef {
  teacherId: string;
  subjectId: string;
  uploadedAt: string;
  shares: { enrollmentId: string; at: string; lessonTitle: string | null }[];
}
/** Every 4 confirmed lessons the skills are reviewed, every 8 a report is written. */
export interface Checkpoint {
  id: string;
  enrollmentId: string;
  type: 'LESSON_4' | 'LESSON_8';
  lessons: number;
  triggeredAt: string;
  completedAt: string | null;
  summary: string | null;
  /** Skills as they were at the review. */
  snapshot: { name: string; status: SkillStatus; comment: string | null }[];
  report: {
    id: string;
    status: 'DRAFT' | 'PUBLISHED';
    achievements: string;
    growthAreas: string;
    recommendations: string;
    signature: string;
    periodStart: string;
    periodEnd: string;
    publishedAt: string | null;
    readAt: string | null;
  } | null;
}
/** Paid lessons of one enrollment for one period. */
export interface Plan {
  id: string;
  enrollmentId: string;
  name: string;
  total: number;
  remaining: number;
  validFrom: string;
  validUntil: string;
  frozenFrom: string | null;
  frozenUntil: string | null;
}

export interface World {
  /** The day of creation: times are relative to it. */
  day: string;
  createdAt: string;
  sequence: number;
  me: { director: string; manager: string; teacher: string; student: string };
  directorName: string;
  managers: { id: string; name: string; phone: string }[];
  subjects: Subject[];
  teachers: Teacher[];
  pupils: Pupil[];
  enrollments: Enrollment[];
  lessons: Lesson[];
  skills: Skill[];
  goals: Goal[];
  homework: Homework[];
  materials: Material[];
  checkpoints: Checkpoint[];
  plans: Plan[];
  /** State that only one cabinet needs lives in its own file and is created on first use. */
  extra: Record<string, unknown>;
}

/** A new id for a record made by a command. */
export const nextId = (world: World) => uid(0xfff, ++world.sequence);
/** State of one cabinet, created once and kept with the world. */
export function slice<T>(world: World, name: string, create: () => T): T {
  world.extra[name] ??= create();
  return world.extra[name] as T;
}
export const byId = <T extends { id: string }>(all: T[], id: string) =>
  all.find((x) => x.id === id);

const wall = new Intl.DateTimeFormat('en-GB', {
  timeZone: ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
});
const wallParts = (t: number) => {
  const part = Object.fromEntries(wall.formatToParts(t).map((x) => [x.type, Number(x.value)]));
  return part as Record<'year' | 'month' | 'day' | 'hour' | 'minute', number>;
};
/** The moment of a school clock time `days` after the day of `now`, whatever zone the viewer is in. */
export function schoolTime(now: Date, days: number, hour: number, minute = 0): string {
  const p = wallParts(now.getTime());
  const guess = Date.UTC(p.year, p.month - 1, p.day + days, hour, minute);
  const q = wallParts(guess);
  const shift = Date.UTC(q.year, q.month - 1, q.day, q.hour, q.minute) - guess;
  return new Date(guess - shift).toISOString();
}
/** Weekday of `now` on the school calendar, 0 is Monday. */
export const schoolWeekday = (now: Date) => {
  const p = wallParts(now.getTime());
  return (new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay() + 6) % 7;
};

const SUBJECTS: [string, string][] = [
  ['MATH', 'Математика'],
  ['ENGLISH', 'Английский язык'],
  ['PHYSICS', 'Физика'],
  ['HISTORY', 'История'],
  ['IT', 'Информатика'],
  ['PYTHON', 'Python for Beginners'],
  ['BIOLOGY', 'Биология'],
  ['ROMANIAN', 'Румынский язык и литература'],
];
const TEACHERS: [string, string[]][] = [
  ['Елена Морозан', ['MATH']],
  ['Андрей Чобану', ['PHYSICS']],
  ['Мария Русу', ['ENGLISH']],
  ['Игорь Лупу', ['IT', 'PYTHON']],
  ['Ольга Попа', ['HISTORY', 'ROMANIAN']],
  ['Наталья Гуцу', ['MATH', 'BIOLOGY']],
];
const PUPILS: [string, number, string, Pupil['status']][] = [
  ['Даниэла Ботнару', 9, 'Инна Ботнару', 'ACTIVE'],
  ['Максим Чебан', 6, 'Олег Чебан', 'ACTIVE'],
  ['Александра Ротару', 11, 'Виктория Ротару', 'ACTIVE'],
  ['Тимур Казаку', 10, 'Рената Казаку', 'FROZEN'],
  ['Вероника Гуцан', 8, 'Людмила Гуцан', 'ACTIVE'],
  ['Никита Урсу', 7, 'Сергей Урсу', 'ACTIVE'],
  ['Анастасия Мунтян', 10, 'Диана Мунтян', 'ACTIVE'],
  ['Артём Сырбу', 5, 'Павел Сырбу', 'EXPIRED'],
  ['София Бужор', 8, 'Наталия Бужор', 'ACTIVE'],
  ['Илья Константинов', 9, 'Ирина Константинова', 'ACTIVE'],
  ['Полина Ника', 7, 'Елена Ника', 'FROZEN'],
  ['Кирилл Балан', 4, 'Анна Балан', 'ACTIVE'],
];
/** pupil, teacher, subject, slots, started days ago, plan total, remaining, valid for days, frozen until days. */
const ENROLLMENTS: [
  number,
  number,
  string,
  [number, number][],
  number,
  number,
  number,
  number,
  number?,
][] = [
  [
    0,
    0,
    'MATH',
    [
      [1, 15],
      [3, 15],
    ],
    74,
    12,
    6,
    19,
  ],
  [0, 2, 'ENGLISH', [[2, 17]], 82, 8, 2, 6],
  [0, 1, 'PHYSICS', [[4, 16]], 61, 8, 5, 40, 9],
  [
    8,
    0,
    'MATH',
    [
      [0, 16],
      [2, 16],
    ],
    52,
    8,
    5,
    14,
  ],
  [
    5,
    0,
    'MATH',
    [
      [1, 17],
      [4, 17],
    ],
    26,
    8,
    7,
    26,
  ],
  [
    4,
    0,
    'MATH',
    [
      [0, 18],
      [3, 18],
    ],
    38,
    8,
    2,
    5,
  ],
  [
    11,
    0,
    'MATH',
    [
      [2, 14],
      [4, 15],
    ],
    12,
    12,
    10,
    38,
  ],
  [3, 0, 'MATH', [[2, 19]], 92, 8, 4, 31, 12],
  [
    1,
    2,
    'ENGLISH',
    [
      [1, 11],
      [3, 16],
    ],
    60,
    8,
    1,
    3,
  ],
  [
    6,
    2,
    'ENGLISH',
    [
      [4, 13],
      [5, 11],
    ],
    45,
    12,
    9,
    33,
  ],
  [
    2,
    1,
    'PHYSICS',
    [
      [2, 14],
      [4, 19],
    ],
    70,
    12,
    11,
    40,
  ],
  [
    9,
    5,
    'MATH',
    [
      [1, 16],
      [4, 11],
    ],
    55,
    8,
    3,
    6,
  ],
  [10, 3, 'IT', [[0, 14]], 48, 8, 6, 45, 14],
  [7, 4, 'HISTORY', [[3, 14]], 100, 8, 0, -6],
];

const SKILLS: Record<string, [string, string][]> = {
  MATH: [
    ['Линейные уравнения', 'Алгебра'],
    ['Квадратные уравнения', 'Алгебра'],
    ['Теорема Виета', 'Алгебра'],
    ['Системы уравнений', 'Алгебра'],
    ['Неравенства', 'Алгебра'],
    ['Подобие треугольников', 'Геометрия'],
    ['Теорема Пифагора', 'Геометрия'],
    ['Окружность и углы', 'Геометрия'],
  ],
  ENGLISH: [
    ['Present Perfect', 'Грамматика'],
    ['Past Simple', 'Грамматика'],
    ['Условные предложения', 'Грамматика'],
    ['Рассказ о себе', 'Речь'],
    ['Диалог в поездке', 'Речь'],
    ['Эссе на 150 слов', 'Письмо'],
  ],
  PHYSICS: [
    ['Равномерное движение', 'Механика'],
    ['Законы Ньютона', 'Механика'],
    ['Работа и энергия', 'Механика'],
    ['Закон Ома', 'Электричество'],
    ['Цепи постоянного тока', 'Электричество'],
  ],
};
const COMMON_SKILLS: [string, string][] = [
  ['Основные понятия', 'Основы'],
  ['Работа с источником', 'Практика'],
  ['Самостоятельная задача', 'Практика'],
];
/** How far the shown pupil has come, by the order of the skills above. */
const LEVELS: Record<number, number[]> = {
  0: [3, 2, 2, 1, 0, 3, 3, 1],
  1: [2, 3, 1, 2, 0, 1],
  2: [2, 1, 1, 0, 0],
};
const REPORT_TEXT: Record<string, [string, string, string]> = {
  MATH: [
    'Уверенно решает линейные уравнения и задачи на подобие. Освоила теорему Пифагора на уровне применения.',
    'Квадратные уравнения: иногда теряет знак при вычислении дискриминанта. Системы уравнений только начали.',
    'Два-три уравнения из тренажёра каждый день, корни проверять подстановкой. Дальше системы и неравенства.',
  ],
  ENGLISH: [
    'Свободно рассказывает о прошедших событиях, запас слов по теме путешествий вырос.',
    'Артикли и порядок слов в вопросах. В эссе не хватает вывода.',
    'Читать один короткий текст в неделю и выписывать три новых оборота.',
  ],
  PHYSICS: [
    'Понимает разницу между массой и весом, правильно строит график движения.',
    'Второй закон Ньютона в задачах с несколькими силами.',
    'Повторить разложение сил и решить задачи 1–6 из сборника.',
  ],
};

export function createWorld(now: Date): World {
  const nowMs = now.getTime();
  const at = (days: number, hour: number, minute = 0) => schoolTime(now, days, hour, minute);
  const later = (iso: string, ms: number) => new Date(Date.parse(iso) + ms).toISOString();
  const weekday = schoolWeekday(now);

  const subjects = SUBJECTS.map(([code, name], i) => ({ id: uid(1, i + 1), code, name }));
  const subjectOf = (code: string) => subjects.find((x) => x.code === code)!;
  const teachers = TEACHERS.map(([name, codes], i) => ({
    id: uid(2, i + 1),
    name,
    subjects: codes.map((code) => subjectOf(code).id),
  }));
  const managers = [
    { id: uid(3, 1), name: 'Кристина Делеу', phone: '+37360000101' },
    { id: uid(3, 2), name: 'Ион Русу', phone: '+37360000102' },
    { id: uid(3, 3), name: 'Марина Ткачук', phone: '+37360000103' },
  ];
  const pupils: Pupil[] = PUPILS.map(([name, grade, parent, status], i) => ({
    id: uid(4, i + 1),
    name,
    grade,
    parent,
    phone: `+3736900${String(1100 + i)}`,
    email: `family${i + 1}@example.test`,
    status,
    managerId: managers[i === 9 || i === 10 ? 1 : 0]!.id,
  }));
  const enrollments: Enrollment[] = ENROLLMENTS.map(([pupil, teacher, code, slots, since], i) => ({
    id: uid(5, i + 1),
    pupilId: pupils[pupil]!.id,
    teacherId: teachers[teacher]!.id,
    subjectId: subjectOf(code).id,
    since: at(-since, 9),
    slots,
  }));
  const plans: Plan[] = ENROLLMENTS.map((x, i) => ({
    id: uid(6, i + 1),
    enrollmentId: enrollments[i]!.id,
    name: `${x[5]} занятий по 60 минут`,
    total: x[5],
    remaining: x[6],
    validFrom: at(x[7] - 60, 9),
    validUntil: at(x[7], 21),
    frozenFrom: x[8] ? at(-5, 9) : null,
    frozenUntil: x[8] ? at(x[8], 21) : null,
  }));

  // Lessons follow the weekly slots: nine weeks of history and three weeks ahead.
  const lessons: Lesson[] = [];
  let n = 0;
  const add = (lesson: Omit<Lesson, 'id' | 'endsAt' | 'reports' | 'noShow' | 'movedFrom'>) => {
    n += 1;
    const full: Lesson = {
      ...lesson,
      id: uid(7, n),
      endsAt: later(lesson.startsAt, lesson.kind === 'TRIAL' ? TRIAL_MIN * MIN : HOUR),
      noShow: false,
      movedFrom: null,
      reports: [],
    };
    lessons.push(full);
    return full;
  };
  const conduct = (lesson: Lesson, note: string) => {
    lesson.status = 'CONDUCTED';
    lesson.reports.push({
      id: uid(8, n),
      version: 1,
      result: 'CONDUCTED',
      studentNoShow: false,
      actualStartedAt: lesson.startsAt,
      durationMin: 60,
      note,
      reportedAt: later(lesson.endsAt, 40 * MIN),
    });
  };
  enrollments.forEach((x, i) => {
    const seed = ENROLLMENTS[i]!;
    const pupil = byId(pupils, x.pupilId)!;
    const frozen = Boolean(seed[8]);
    for (let week = -9; week <= 3; week++)
      for (const [slotDay, hour] of x.slots) {
        const days = week * 7 + slotDay - weekday;
        const startsAt = at(days, hour);
        if (startsAt < x.since) continue;
        const past = Date.parse(startsAt) + HOUR <= nowMs;
        if (!past && (frozen || pupil.status === 'EXPIRED' || days > seed[7])) continue;
        if (past && frozen && days >= -5) continue;
        const lesson = add({
          kind: 'REGULAR',
          enrollmentId: x.id,
          pupilId: x.pupilId,
          pupilName: pupil.name,
          teacherId: x.teacherId,
          subjectId: x.subjectId,
          startsAt,
          status: 'SCHEDULED',
          meetLink: i === 6 || i === 11 ? null : `https://meet.google.com/demo-2k-${i + 1}`,
        });
        if (!past) continue;
        // Two recent lessons of the shown teacher wait for the result: the 24-hour rule is visible.
        if ((i === 3 || i === 5) && nowMs - Date.parse(lesson.endsAt) < 3 * DAY) continue;
        if (n % 23 === 0) lesson.status = 'CANCELLED';
        else {
          const missed = n % 19 === 0;
          conduct(
            lesson,
            missed
              ? 'Ученик не подключился, ожидание 15 минут.'
              : 'Разобрали тему по плану, выдано задание.',
          );
          if (missed) lesson.noShow = lesson.reports[0]!.studentNoShow = true;
        }
      }
  });
  // The shown pupil always has a lesson soon, so joining can be seen at any hour of the day.
  const hour = Number(new Date(nowMs).getHours());
  const soon =
    hour >= 7 && hour < 21
      ? new Date(Math.ceil((nowMs + 6 * MIN) / (5 * MIN)) * 5 * MIN).toISOString()
      : at(1, 11);
  const meets = (x: Lesson) =>
    x.teacherId === teachers[0]!.id && x.startsAt < later(soon, HOUR) && x.endsAt > soon;
  lessons.splice(0, lessons.length, ...lessons.filter((x) => !meets(x)));
  add({
    kind: 'REGULAR',
    enrollmentId: enrollments[0]!.id,
    pupilId: pupils[0]!.id,
    pupilName: pupils[0]!.name,
    teacherId: teachers[0]!.id,
    subjectId: subjectOf('MATH').id,
    startsAt: soon,
    status: 'SCHEDULED',
    meetLink: 'https://meet.google.com/demo-2k-1',
  }).movedFrom = at(-1, 12);
  add({
    kind: 'TRIAL',
    enrollmentId: null,
    pupilId: uid(9, 7),
    pupilName: 'Алиса Морарь',
    teacherId: teachers[0]!.id,
    subjectId: subjectOf('MATH').id,
    startsAt: at(1, 12),
    status: 'SCHEDULED',
    meetLink: 'https://meet.google.com/demo-2k-trial',
  });
  lessons.sort((a, b) => a.startsAt.localeCompare(b.startsAt));

  const conducted = (enrollmentId: string) =>
    lessons.filter((x) => x.enrollmentId === enrollmentId && x.status === 'CONDUCTED');
  // A paid period starts right before its first charged lesson, so the balance adds up.
  for (const plan of plans) {
    const charged = conducted(plan.enrollmentId);
    const used = Math.min(plan.total - plan.remaining, charged.length);
    plan.remaining = plan.total - used;
    const first = charged.at(-used);
    if (used && first)
      plan.validFrom = at(Math.floor((Date.parse(first.startsAt) - nowMs) / DAY), 9);
  }

  const skills: Skill[] = [];
  enrollments.forEach((x, i) => {
    const code = byId(subjects, x.subjectId)!.code;
    const teacher = byId(teachers, x.teacherId)!.name;
    const done = conducted(x.id);
    (SKILLS[code] ?? COMMON_SKILLS).forEach(([name, category], k) => {
      const level =
        LEVELS[i]?.[k] ?? Math.max(0, Math.min(3, Math.round(done.length / 4 - k * 0.45)));
      const first = Math.min(done.length - 1, k * 2);
      skills.push({
        id: uid(10, i * 20 + k + 1),
        enrollmentId: x.id,
        name,
        category,
        personal: false,
        history: Array.from({ length: done.length ? level : 0 }, (_, step) => {
          const lesson = done[Math.min(done.length - 1, first + step * 3)]!;
          return {
            id: uid(11, i * 100 + k * 4 + step + 1),
            status: SKILL_LADDER[step + 1]!,
            at: later(lesson.endsAt, 30 * MIN),
            by: teacher,
            publicComment:
              step === 1
                ? 'Решает с подсказкой, пора пробовать без неё.'
                : step === 2
                  ? 'Справляется без помощи.'
                  : null,
            internalComment: null,
          };
        }),
      });
    });
  });
  const skillOf = (enrollment: number, name: string) =>
    skills.find((x) => x.enrollmentId === enrollments[enrollment]!.id && x.name === name)!;
  skills.push({
    id: uid(10, 900),
    enrollmentId: enrollments[0]!.id,
    name: 'Аккуратность в вычислениях',
    category: 'Личные',
    personal: true,
    history: [
      {
        id: uid(11, 9001),
        status: 'PRACTICING',
        at: at(-3, 16),
        by: teachers[0]!.name,
        publicComment: 'Реже теряет знак. Продолжаем проверять корни подстановкой.',
        internalComment: 'Спешит на контрольных, обсудить с семьёй через менеджера.',
      },
    ],
  });

  const goal = (
    k: number,
    enrollment: number,
    text: string,
    target: number | null,
    status: Goal['status'],
    skill: string | null,
    created: number,
  ): Goal => ({
    id: uid(12, k),
    enrollmentId: enrollments[enrollment]!.id,
    text,
    targetDate: target === null ? null : at(target, 12),
    status,
    skillId: skill && skillOf(enrollment, skill).id,
    createdAt: at(-created, 12),
    updatedAt: at(-Math.min(created, 4), 12),
  });
  const goals = [
    goal(
      1,
      0,
      'Решать квадратные уравнения без ошибок к контрольной',
      14,
      'ACTIVE',
      'Квадратные уравнения',
      20,
    ),
    goal(2, 0, 'Сдать экзамен по алгебре на 8 и выше', 120, 'ACTIVE', null, 40),
    goal(3, 0, 'Разобраться с теоремой Пифагора', -12, 'ACHIEVED', 'Теорема Пифагора', 60),
    goal(4, 1, 'Написать эссе на 180 слов за 30 минут', 30, 'ACTIVE', 'Эссе на 150 слов', 25),
    goal(5, 3, 'Уверенно решать задачи на подобие', 30, 'ACTIVE', 'Подобие треугольников', 25),
    goal(6, 4, 'Дроби и проценты без калькулятора', null, 'ACTIVE', null, 15),
  ];

  const pdf = (k: number, name: string, size: number): FileRef => ({
    id: uid(13, k),
    name,
    size,
    mime: 'application/pdf',
  });
  const homeworkOf = (
    k: number,
    enrollment: number,
    title: string,
    description: string,
    issued: number,
    due: number | null,
    versions: [string, number, HomeworkVersion['review'], string | null][] = [],
    draft: string | null = null,
  ): Homework => ({
    id: uid(14, k),
    enrollmentId: enrollments[enrollment]!.id,
    title,
    description,
    issuedAt: at(-issued, 16),
    dueAt: due === null ? null : at(due, 21),
    cancelled: false,
    draft,
    files: k === 1 ? [pdf(1, 'Квадратные уравнения, карточка.pdf', 482_000)] : [],
    versions: versions.map(([content, days, review, comment], i) => ({
      number: i + 1,
      content,
      submittedAt: at(-days, 19),
      review,
      comment,
      files: [],
    })),
  });
  const homework = [
    homeworkOf(
      1,
      0,
      'Квадратные уравнения через дискриминант',
      'Реши № 3–10 из карточки. Для каждого уравнения запиши дискриминант и проверь корни подстановкой.',
      2,
      2,
    ),
    homeworkOf(
      2,
      0,
      'Системы уравнений: способ подстановки',
      'Реши 5 систем из учебника, стр. 112. Покажи ход решения.',
      5,
      -1,
      [],
      'Система 1: из первого уравнения y = 3 − x…',
    ),
    homeworkOf(
      3,
      1,
      'Essay: A place I would like to visit',
      'Напиши эссе на 150–180 слов. Используй пять слов из урока 12.',
      6,
      1,
      [
        [
          'I would like to visit Japan because it is very beautiful country…',
          4,
          'NEEDS_REVISION',
          'Хорошая структура! Проверь артикли (a beautiful country) и добавь вывод в последнем абзаце.',
        ],
      ],
    ),
    homeworkOf(4, 1, 'Present Perfect и Past Simple', 'Упражнения 4–7 в рабочей тетради.', 3, 2, [
      ['Ex. 4: 1 have seen, 2 went, 3 has lived…', 1, null, null],
    ]),
    homeworkOf(
      5,
      0,
      'Теорема Виета',
      'Найди сумму и произведение корней, не решая уравнения. 8 заданий.',
      9,
      -6,
      [
        [
          'x1 + x2 = 7, x1·x2 = 12 …',
          7,
          'REVIEWED',
          'Всё верно. Задание 7 можно решить короче, разберём на уроке.',
        ],
      ],
    ),
    homeworkOf(
      6,
      2,
      'Законы Ньютона: задачи 1–6',
      'Реши задачи 1–6 и сверь ответы с концом сборника.',
      6,
      8,
    ),
    homeworkOf(
      7,
      3,
      'Подобие: задачи 14–20',
      'Задачи 14–20 из сборника, с рисунком к каждой.',
      5,
      1,
      [['Решение задач 14–20, рисунки в тетради.', 2, null, null]],
    ),
    homeworkOf(8, 5, 'Проценты и пропорции', 'Карточка 5, все задания.', 6, -1, [
      ['Ответы: 12 %, 48, 350…', 3, null, null],
    ]),
    homeworkOf(9, 4, 'Умножение дробей', 'Номера 201–210.', 4, 1),
    homeworkOf(10, 6, 'Таблица умножения: 7 и 8', 'Повтори и реши лист примеров.', 3, 3),
  ];

  const material = (
    k: number,
    teacher: number,
    code: string,
    name: string,
    mime: string,
    size: number,
    days: number,
    shares: [number, number, string | null][],
  ): Material => ({
    id: uid(13, 100 + k),
    name,
    mime,
    size,
    teacherId: teachers[teacher]!.id,
    subjectId: subjectOf(code).id,
    uploadedAt: at(-days, 12),
    shares: shares.map(([x, d, lessonTitle]) => ({
      enrollmentId: enrollments[x]!.id,
      at: at(-d, 16),
      lessonTitle,
    })),
  });
  const materials = [
    material(1, 0, 'MATH', 'Дискриминант: разбор и примеры.pdf', 'application/pdf', 1_240_000, 20, [
      [0, 3, 'Квадратные уравнения'],
      [3, 5, null],
    ]),
    material(2, 0, 'MATH', 'Подобие треугольников, чертежи.png', 'image/png', 860_000, 30, [
      [0, 10, 'Подобие треугольников'],
      [3, 9, null],
    ]),
    material(3, 0, 'MATH', 'Тренажёр: системы уравнений.pdf', 'application/pdf', 540_000, 8, [
      [0, 2, 'Системы уравнений'],
    ]),
    material(4, 0, 'MATH', 'Проценты в задачах.pdf', 'application/pdf', 700_000, 12, [
      [5, 6, null],
    ]),
    material(5, 2, 'ENGLISH', 'Travel vocabulary.pdf', 'application/pdf', 320_000, 15, [
      [0, 6, 'Travelling'],
      [9, 6, null],
    ]),
    material(6, 2, 'ENGLISH', 'Listening: At the airport.mp3', 'audio/mpeg', 4_800_000, 15, [
      [0, 6, 'Travelling'],
    ]),
    material(7, 1, 'PHYSICS', 'Силы и законы Ньютона.pdf', 'application/pdf', 1_900_000, 18, [
      [0, 12, 'Законы Ньютона'],
      [10, 12, null],
    ]),
  ];

  // Reviews and reports are derived from the conducted lessons, like the CRM does.
  const checkpoints: Checkpoint[] = [];
  enrollments.forEach((x, i) => {
    const code = byId(subjects, x.subjectId)!.code;
    const teacher = byId(teachers, x.teacherId)!;
    const done = conducted(x.id);
    for (let count = 4; count <= done.length; count += 4) {
      const eight = count % 8 === 0;
      const last = count + 4 > done.length;
      const reached = later(done[count - 1]!.endsAt, HOUR);
      const open = last && teacher.id === teachers[0]!.id && (i === 3 || i === 5);
      const [achievements, growthAreas, recommendations] = REPORT_TEXT[code] ?? REPORT_TEXT.MATH!;
      checkpoints.push({
        id: uid(15, i * 10 + count / 4),
        enrollmentId: x.id,
        type: eight ? 'LESSON_8' : 'LESSON_4',
        lessons: count,
        triggeredAt: reached,
        completedAt: open ? null : later(reached, 20 * HOUR),
        summary: open ? null : 'Темп хороший, двигаемся по плану.',
        snapshot: skills
          .filter((s) => s.enrollmentId === x.id)
          .map((s) => ({
            name: s.name,
            status: s.history.filter((h) => h.at <= reached).at(-1)?.status ?? 'NOT_STUDIED',
            comment: null,
          })),
        report:
          eight && !open
            ? {
                id: uid(16, i * 10 + count / 8),
                status: 'PUBLISHED',
                achievements,
                growthAreas,
                recommendations,
                signature: teacher.name,
                periodStart: done[count - 8]!.startsAt,
                periodEnd: done[count - 1]!.endsAt,
                publishedAt: later(reached, 20 * HOUR),
                readAt: last ? null : later(reached, 30 * HOUR),
              }
            : null,
      });
    }
  });

  return {
    day: now.toDateString(),
    createdAt: now.toISOString(),
    sequence: 0,
    me: {
      director: uid(17, 1),
      manager: managers[0]!.id,
      teacher: teachers[0]!.id,
      student: pupils[0]!.id,
    },
    directorName: 'Анна Бордя',
    managers,
    subjects,
    teachers,
    pupils,
    enrollments,
    lessons,
    skills,
    goals,
    homework,
    materials,
    checkpoints,
    plans,
    extra: {},
  };
}

export const skillStatus = (skill: Skill): SkillStatus =>
  skill.history.at(-1)?.status ?? 'NOT_STUDIED';
