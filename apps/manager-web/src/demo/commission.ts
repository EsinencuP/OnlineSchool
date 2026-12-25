import type { CommissionMonthDto, MonthPointsDto } from '@online-school/api-contracts';
import { bani, CURRENCY, dayOf, LESSON_PRICE, money } from './office';
import { notFound, refuse } from './server';
import { byId, slice, type Lesson, type World } from './world';

/** The commission of the demo: the teacher sees own months, the director sees and corrects all of them. */
interface PointsVersion {
  eligibleMonths: number;
  activeStudents: number;
  reason: string;
  at: string;
}
interface CommissionSlice {
  /** Versions made by the director, by `teacher/month`. */
  points: Record<string, PointsVersion[]>;
  /** Differences in bani by lesson. */
  corrections: Record<string, { delta: number; reason: string; at: string }[]>;
  /** Lessons given back to the family: nothing is owed for them. */
  reversed: Record<string, true>;
}
const state = (world: World) =>
  slice<CommissionSlice>(world, 'commission', () => ({
    points: {},
    corrections: {},
    reversed: {},
  }));

/** Full months of work with the academy in the month of the demo, by teacher. */
const MONTHS = [9, 14, 11, 6, 7, 4];
const KNOWN_MONTHS = 3;
const FIXED_SHARE = 20_000;
/** One point for two months of work, up to 6, and one for two pupils, up to 4. */
const pointsOf = (eligibleMonths: number, activeStudents: number) => {
  const tenurePoints = Math.min(6, Math.floor(eligibleMonths / 2));
  const studentPoints = Math.min(4, Math.floor(activeStudents / 2));
  const points = tenurePoints + studentPoints;
  return { tenurePoints, studentPoints, points, share: FIXED_SHARE + 500 * points };
};
const index = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7));
export const monthOf = (now: Date) => dayOf(now.toISOString()).slice(0, 7);

/** Points are fixed on the first day of a month and change only by a decision with a reason. */
function monthPoints(world: World, teacherId: string, month: string, now: Date, seen?: string) {
  const back = index(monthOf(now)) - index(month);
  const from = `${month}-01`;
  const versions = (state(world).points[`${teacherId}/${month}`] ?? []).filter(
    (x) => !seen || x.at <= seen,
  );
  const last = versions.at(-1);
  const own = MONTHS[world.teachers.findIndex((x) => x.id === teacherId)] ?? 0;
  const counted = last ?? {
    eligibleMonths: Math.max(0, own - back),
    activeStudents: new Set(
      world.enrollments
        .filter((x) => x.teacherId === teacherId && dayOf(x.since) <= from)
        .map((x) => x.pupilId),
    ).size,
  };
  const { share, ...points } = pointsOf(counted.eligibleMonths, counted.activeStudents);
  const view: MonthPointsDto = {
    version: versions.length + 1,
    eligibleMonths: counted.eligibleMonths,
    activeStudents: counted.activeStudents,
    ...points,
    share: money(share),
    reason: last?.reason ?? null,
    calculatedAt: last?.at ?? `${from}T04:00:00.000Z`,
  };
  return { view, share, known: back >= 0 && back <= KNOWN_MONTHS };
}

const lineId = (lessonId: string) => `0000000c${lessonId.slice(8)}`;
const chargedAt = (x: Lesson) => x.reports.at(-1)?.reportedAt ?? x.endsAt;

export function commissionMonth(
  world: World,
  teacherId: string,
  month: string,
  now: Date,
  /** A teacher who joined during the demo has no lessons and is not in the base world. */
  name = byId(world.teachers, teacherId)?.name ?? notFound(),
): CommissionMonthDto {
  const { corrections, reversed } = state(world);
  const conducted = world.lessons.filter(
    (x) => x.teacherId === teacherId && x.enrollmentId && x.status === 'CONDUCTED',
  );
  const numbers: Record<string, number> = {};
  const lines = conducted
    .map((x) => {
      const number = (numbers[x.enrollmentId!] = (numbers[x.enrollmentId!] ?? 0) + 1);
      // A lesson keeps the points of its own month as they were when the commission was counted.
      const month = dayOf(x.startsAt).slice(0, 7);
      const own = monthPoints(world, teacherId, month, now, chargedAt(x));
      const share = x.noShow ? FIXED_SHARE : own.share;
      const charged = LESSON_PRICE - share;
      const changes = corrections[x.id] ?? [];
      return {
        id: lineId(x.id),
        chargedAt: chargedAt(x),
        lessonAt: x.startsAt,
        studentName: x.pupilName,
        subjectName: byId(world.subjects, x.subjectId)!.name,
        reason: x.noShow ? ('NO_SHOW' as const) : ('LESSON' as const),
        rightNumber: number,
        price: money(LESSON_PRICE),
        points: x.noShow ? 0 : own.view.points,
        shareBasis: x.noShow ? ('FIXED_LATE_CANCELLATION' as const) : ('POINTS_LINEAR' as const),
        share: money(share),
        charged: money(charged),
        amount: money(changes.reduce((sum, c) => sum + c.delta, charged)),
        currency: CURRENCY,
        reversed: Boolean(reversed[x.id]),
        corrections: changes.map((c) => ({ delta: money(c.delta), reason: c.reason, at: c.at })),
      };
    })
    .filter((x) => dayOf(x.chargedAt).startsWith(month))
    .sort((a, b) => b.chargedAt.localeCompare(a.chargedAt));
  const charged = lines.reduce((sum, x) => sum + bani(x.charged), 0);
  // A correction belongs to the month it was made in, not to the month of the lesson.
  const corrected = conducted
    .flatMap((x) => corrections[x.id] ?? [])
    .filter((c) => dayOf(c.at).startsWith(month))
    .reduce((sum, c) => sum + c.delta, 0);
  const points = monthPoints(world, teacherId, month, now);
  return {
    month,
    teacherName: name,
    points: points.known ? points.view : null,
    price: money(lines.reduce((sum, x) => sum + bani(x.price), 0)),
    charged: money(charged),
    corrected: money(corrected),
    total: money(charged + corrected),
    lines,
    truncated: false,
  };
}

const correct = (world: World, lessonId: string, delta: number, reason: string, now: Date) =>
  (state(world).corrections[lessonId] ??= []).push({ delta, reason, at: now.toISOString() });
const lineOf = (world: World, lesson: Lesson, now: Date) =>
  commissionMonth(world, lesson.teacherId, dayOf(chargedAt(lesson)).slice(0, 7), now).lines.find(
    (x) => x.id === lineId(lesson.id),
  );

/** The director sets another sum for one lesson; the first sum stays in the history. */
export function correctCommission(
  world: World,
  id: string,
  body: { amount: string; reason: string },
  now: Date,
) {
  const lesson = world.lessons.find((x) => lineId(x.id) === id && x.status === 'CONDUCTED');
  const line = lesson && lineOf(world, lesson, now);
  if (!line) return notFound();
  if (line.reversed) refuse(409, 'COMMISSION_ALREADY_CORRECTED');
  const amount = bani(body.amount);
  if (amount < 0 || amount >= bani(line.price)) refuse(422, 'COMMISSION_NOT_POSITIVE');
  const delta = amount - bani(line.amount);
  if (!delta) refuse(422, 'NO_CHANGES');
  correct(world, lesson!.id, delta, body.reason, now);
  return commissionMonth(world, lesson!.teacherId, monthOf(now), now);
}

/** The lesson was given back to the family, so the teacher owes nothing for it. */
export function reverseCommission(world: World, lesson: Lesson, reason: string, now: Date) {
  const line = lineOf(world, lesson, now);
  if (!line || line.reversed) return;
  correct(world, lesson.id, -bani(line.amount), reason, now);
  state(world).reversed[lesson.id] = true;
}

export function correctPoints(
  world: World,
  teacherId: string,
  body: { month: string; eligibleMonths: number; activeStudents: number; reason: string },
  now: Date,
) {
  if (!byId(world.teachers, teacherId)) return notFound();
  if (index(body.month) > index(monthOf(now))) refuse(422, 'MONTH_NOT_STARTED');
  const { view } = monthPoints(world, teacherId, body.month, now);
  if (view.eligibleMonths === body.eligibleMonths && view.activeStudents === body.activeStudents)
    refuse(422, 'NO_CHANGES');
  const { month, ...version } = body;
  (state(world).points[`${teacherId}/${month}`] ??= []).push({ ...version, at: now.toISOString() });
  const { share } = monthPoints(world, teacherId, month, now);
  // Lessons that are already counted keep the first sum and get the difference as a correction.
  for (const x of world.lessons) {
    if (x.teacherId !== teacherId || !x.enrollmentId || x.status !== 'CONDUCTED' || x.noShow)
      continue;
    if (!dayOf(x.startsAt).startsWith(month)) continue;
    const line = lineOf(world, x, now);
    if (!line || line.reversed) continue;
    const delta = LESSON_PRICE - share - bani(line.amount);
    if (delta) correct(world, x.id, delta, `Баллы исправлены: ${body.reason}`, now);
  }
  return monthPoints(world, teacherId, month, now).view;
}
