import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { qaPasswordOnlyLogin } from '../../core/session/qa-password-policy.js';
import type { Prisma, TeacherEngagement } from '@online-school/db';
import { domainError, fail } from '../../core/errors/domain-error.js';
import type { CriticalContext } from '../../core/http.js';
import { at, Decimal } from './finance-common.js';
import { schoolMonth } from './school-month.js';
import { FinanceAccess } from './finance-access.service.js';

export function addCalendarMonths(value: Date, months: number): Date {
  const date = new Date(value);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, last));
  return date;
}
export function restoredEngagements(periods: TeacherEngagement[], time: Date): TeacherEngagement[] {
  const ordered = periods
    .filter((p) => p.starts_at <= time)
    .sort((a, b) => +a.starts_at - +b.starts_at);
  const active = ordered.findLastIndex((p) => !p.ends_at || p.ends_at > time);
  if (active < 0) return [];
  const result = [ordered[active]!];
  for (let i = active - 1; i >= 0; i--) {
    const previous = ordered[i]!,
      next = result[0]!;
    if (!previous.ends_at || next.starts_at > addCalendarMonths(previous.ends_at, 6)) break;
    result.unshift(previous);
  }
  return result;
}
export function ordinaryRate(months: number, students: number) {
  if (
    !Number.isSafeInteger(months) ||
    !Number.isSafeInteger(students) ||
    months < 0 ||
    students < 0
  )
    return fail(domainError('INVALID_RATE_INPUT', 422));
  const tenurePoints = Math.min(6, Math.floor(months / 2)),
    studentPoints = Math.min(4, Math.floor(students / 2));
  const points = tenurePoints + studentPoints;
  return { points, tenurePoints, studentPoints, rate: shareOf(points) };
}
/** Calculated share of the teacher: 200 MDL and 5 MDL for every point, up to 250 MDL. */
export const shareOf = (points: number) => new Decimal(200 + 5 * points);
/** Full months of cooperation, counted from each start day; a break between them adds nothing. */
export function fullMonths(
  periods: Pick<TeacherEngagement, 'starts_at' | 'ends_at'>[],
  time: Date,
): number {
  return periods.reduce((total, period) => {
    const until = period.ends_at && period.ends_at < time ? period.ends_at : time;
    let months = 0;
    while (addCalendarMonths(period.starts_at, months + 1) <= until) months++;
    return total + months;
  }, 0);
}
const MAX_SHARE = 250;
@Injectable()
export class TeacherRateService {
  constructor(private readonly access: FinanceAccess) {}
  /** What the points of a month are made of, as of its first midnight. */
  private async facts(tx: Prisma.TransactionClient, teacherId: string, time: Date) {
    const engagements = restoredEngagements(
      await tx.teacherEngagement.findMany({
        where: { teacher_id: teacherId },
        orderBy: { starts_at: 'asc' },
      }),
      time,
    );
    const students = await tx.$queryRaw<{ total: bigint }[]>`
      SELECT count(DISTINCT en.student_id) AS total FROM teaching_assignments a JOIN student_subject_enrollments en ON en.id=a.enrollment_id
      WHERE a.teacher_id=${teacherId}::uuid AND a.valid_from<=${time} AND (a.valid_to IS NULL OR a.valid_to>${time}) AND en.valid_from<=${time} AND (en.valid_to IS NULL OR en.valid_to>${time})
      AND EXISTS(SELECT 1 FROM subscriptions s JOIN entitlement_grants g ON g.subscription_id=s.id WHERE s.enrollment_id=en.id AND s.valid_from<=${time} AND (s.valid_to IS NULL OR s.valid_to>${time}) AND g.granted_at<=${time}
        AND (s.executor_teacher_id IS NULL OR s.executor_teacher_id=a.teacher_id)
        AND (en.status='ACTIVE' OR (en.status='PAUSED' AND s.frozen_from<=${time} AND s.frozen_until>${time}))
        AND rights_open(s.id,${time})
        AND g.quantity+coalesce((SELECT sum(delta_quantity) FROM entitlement_adjustments WHERE grant_id=g.id AND effective_at<=${time}),0)-coalesce((SELECT sum(quantity) FROM entitlement_consumptions WHERE grant_id=g.id AND consumed_at<=${time} AND (cancelled_at IS NULL OR cancelled_at>${time})),0)>0)`;
    return {
      eligibleMonths: fullMonths(engagements, time),
      activeStudents: Number(students[0]!.total),
    };
  }
  /** Points of the month that contains the time. They are counted once and then only corrected. */
  async monthPoints(tx: Prisma.TransactionClient, teacherId: string, time: Date) {
    const month = schoolMonth(time);
    const where = { teacher_id: teacherId, month: new Date(`${month.key}-01`) };
    const latest = () => tx.teacherMonthPoints.findFirst({ where, orderBy: { version: 'desc' } });
    const known = await latest();
    if (known) return known;
    const facts = await this.facts(tx, teacherId, month.from);
    const { tenurePoints, studentPoints } = ordinaryRate(
      facts.eligibleMonths,
      facts.activeStudents,
    );
    await tx.teacherMonthPoints.createMany({
      skipDuplicates: true,
      data: {
        ...where,
        version: 1,
        eligible_months: facts.eligibleMonths,
        active_students: facts.activeStudents,
        tenure_points: tenurePoints,
        student_points: studentPoints,
        calculated_at: await at(tx),
        source_operation_id: randomUUID(),
      },
    });
    return (await latest())!;
  }
  async quote(tx: Prisma.TransactionClient, teacherId: string, time: Date) {
    const engagements = restoredEngagements(
      await tx.teacherEngagement.findMany({
        where: { teacher_id: teacherId },
        orderBy: { starts_at: 'asc' },
      }),
      time,
    );
    if (!engagements.length) return fail(domainError('TEACHER_SERVICE_HISTORY_REQUIRED', 422));
    const counted = await this.monthPoints(tx, teacherId, time);
    const points = counted.tenure_points + counted.student_points;
    const promise = await tx.teacherRatePromise.findFirst({
      where: {
        teacher_id: teacherId,
        valid_from: { lte: time },
        OR: [{ valid_to: null }, { valid_to: { gt: time } }],
      },
    });
    const linear = shareOf(points);
    return {
      points,
      tenurePoints: counted.tenure_points,
      studentPoints: counted.student_points,
      // Personal terms never lift the share above the common ceiling.
      rate: promise
        ? Decimal.min(
            MAX_SHARE,
            Decimal.max(linear, promise.minimum_rate).add(promise.additive_rate),
          )
        : linear,
      basis: promise ? ('INDIVIDUAL_PROMISE' as const) : ('POINTS_LINEAR' as const),
      currency: 'MDL',
      context: {
        eligibleMonths: counted.eligible_months,
        activeStudents: counted.active_students,
        monthPointsId: counted.id,
        engagementIds: engagements.map((e) => e.id),
        promiseId: promise?.id ?? null,
        asOf: time.toISOString(),
      },
    };
  }
  // Called by the Schedule actual-start command, never by a client supplying arbitrary KPI counts.
  async snapshotAtStart(
    ctx: CriticalContext,
    lessonId: string,
    actualTeacherId: string,
    time: Date,
  ) {
    await ctx.tx.$queryRaw`SELECT id FROM lesson_occurrences WHERE id=${lessonId}::uuid FOR UPDATE`;
    const lesson = await ctx.tx.lessonOccurrence.findUniqueOrThrow({ where: { id: lessonId } });
    const enrollment = await ctx.tx.studentSubjectEnrollment.findUniqueOrThrow({
      where: { id: lesson.enrollment_id },
    });
    if (
      ctx.actor.roles.includes('TEACHER') &&
      !ctx.actor.roles.some((r) => ['DIRECTOR', 'MANAGER'].includes(r))
    ) {
      const teacher = await ctx.tx.teacherAccount.findUnique({ where: { id: actualTeacherId } });
      if (
        (!ctx.actor.mfaCompleted && !qaPasswordOnlyLogin(ctx.actor)) ||
        ctx.actor.recoveryOnly ||
        !teacher ||
        teacher.deactivated_at ||
        teacher.account_id !== ctx.actor.accountId ||
        lesson.scheduled_teacher_id !== teacher.id
      )
        return fail(domainError('FORBIDDEN', 403));
    } else await this.access.student(ctx, enrollment.student_id);
    if (lesson.actual_start_at) return lesson;
    if (!['SCHEDULED', 'STAR_PENDING'].includes(lesson.status))
      return fail(domainError('LESSON_CANNOT_START', 422));
    const assignment = await ctx.tx.teachingAssignment.findFirst({
      where: {
        teacher_id: actualTeacherId,
        enrollment_id: lesson.enrollment_id,
        valid_from: { lte: time },
        OR: [{ valid_to: null }, { valid_to: { gt: time } }],
      },
    });
    if (!assignment) return fail(domainError('ACTUAL_TEACHER_NOT_ASSIGNED', 422));
    const rate = await this.quote(ctx.tx, actualTeacherId, time);
    return ctx.tx.lessonOccurrence.update({
      where: { id: lessonId },
      data: {
        actual_start_at: time,
        actual_teacher_at_start_id: actualTeacherId,
        rate_at_start_snapshot: rate.rate,
        points_at_start_snapshot: rate.points,
        rate_basis_at_start: rate.basis,
        rate_currency_at_start: rate.currency,
        rate_context_snapshot: rate.context,
      },
    });
  }
}
