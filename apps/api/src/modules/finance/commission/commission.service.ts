import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { CommissionCharge, LessonOccurrence, Prisma } from '@online-school/db';
import { domainError, fail } from '../../../core/errors/domain-error.js';
import type { CriticalContext } from '../../../core/http.js';
import { FinanceAccess } from '../finance-access.service.js';
import { at, Decimal, operation } from '../finance-common.js';
import { FinanceEvents } from '../finance-events.service.js';
import { FinanceLedger } from '../finance-ledger.service.js';
import { schoolMonth } from '../school-month.js';
import { ordinaryRate, shareOf, TeacherRateService } from '../teacher-rate.service.js';

type Tx = Prisma.TransactionClient;
export type CommissionReason = 'LESSON' | 'LATE_CANCELLATION' | 'NO_SHOW' | 'TEACHER_FAULT';
export type LiveRight = {
  id: string;
  grant_id: string;
  subscription_id: string;
  paid_price: Prisma.Decimal;
};
type Lesson = Pick<
  LessonOccurrence,
  | 'id'
  | 'enrollment_id'
  | 'scheduled_teacher_id'
  | 'scheduled_at'
  | 'actual_start_at'
  | 'rate_at_start_snapshot'
  | 'points_at_start_snapshot'
  | 'rate_basis_at_start'
>;
/** A late cancellation and a missed lesson leave the teacher the same sum whatever the points. */
export const FIXED_SHARE = 200;

/** The operator earns only here: price of the used right minus the calculated share of the teacher. */
@Injectable()
export class CommissionService {
  constructor(
    private readonly access: FinanceAccess,
    private readonly ledger: FinanceLedger,
    private readonly rates: TeacherRateService,
    private readonly events: FinanceEvents,
  ) {}

  /** Rights are used in the order of their numbers, the oldest purchase first. */
  async nextRight(
    tx: Tx,
    lesson: Pick<Lesson, 'enrollment_id' | 'scheduled_teacher_id' | 'scheduled_at'>,
    options: { grantId?: string; uncharged?: boolean } = {},
  ): Promise<LiveRight | null> {
    const rows = await tx.$queryRaw<LiveRight[]>`
      SELECT r.id,r.grant_id,r.subscription_id,r.paid_price FROM paid_rights r
      JOIN subscriptions s ON s.id=r.subscription_id
      WHERE s.enrollment_id=${lesson.enrollment_id}::uuid AND s.executor_teacher_id=${lesson.scheduled_teacher_id}::uuid
        AND (${options.grantId ?? null}::uuid IS NULL OR r.grant_id=${options.grantId ?? null}::uuid)
        AND r.retired_by_adjustment_id IS NULL AND r.expires_at>${lesson.scheduled_at}
        AND NOT EXISTS(SELECT 1 FROM entitlement_consumptions c WHERE c.paid_right_id=r.id AND c.cancelled_at IS NULL)
        AND (NOT ${options.uncharged ?? false} OR NOT EXISTS(
          SELECT 1 FROM commission_charges c WHERE c.paid_right_id=r.id AND c.reversed_by_id IS NULL))
      ORDER BY s.valid_from,s.id,r.number LIMIT 1 FOR UPDATE OF r`;
    return rows[0] ?? null;
  }

  private async share(tx: Tx, lesson: Lesson, reason: CommissionReason) {
    if (reason === 'LATE_CANCELLATION' || reason === 'NO_SHOW')
      return {
        points: 0,
        share: new Decimal(FIXED_SHARE),
        basis: 'FIXED_LATE_CANCELLATION' as const,
      };
    if (reason === 'LESSON') {
      const points = lesson.points_at_start_snapshot,
        fixed = lesson.rate_at_start_snapshot;
      if (points === null || fixed === null)
        return fail(domainError('ACTUAL_START_SNAPSHOT_REQUIRED', 422));
      return lesson.rate_basis_at_start === 'INDIVIDUAL_PROMISE'
        ? { points, share: new Decimal(fixed), basis: 'INDIVIDUAL_PROMISE' as const }
        : { points, share: shareOf(points), basis: 'POINTS_LINEAR' as const };
    }
    const quote = await this.rates.quote(tx, lesson.scheduled_teacher_id, lesson.scheduled_at);
    return { points: quote.points, share: quote.rate, basis: quote.basis };
  }

  private async terms(tx: Tx, teacherId: string, time: Date): Promise<string> {
    const where = { kind: 'TEACHER_OPERATOR' as const, teacher_id: teacherId };
    const row =
      (await tx.contract.findFirst({
        where: { ...where, valid_from: { lte: time } },
        orderBy: { valid_from: 'desc' },
        select: { id: true },
      })) ??
      (await tx.contract.findFirst({
        where,
        orderBy: { valid_from: 'asc' },
        select: { id: true },
      }));
    return row?.id ?? fail(domainError('OPERATOR_CONTRACT_REQUIRED', 409));
  }

  /** One right owes one commission: null means it has already been charged earlier. */
  async charge(
    ctx: CriticalContext,
    input: { right: LiveRight; lesson: Lesson; reason: CommissionReason; consumptionId?: string },
  ): Promise<{ charge: CommissionCharge; entryId: string } | null> {
    const { right, lesson, reason } = input;
    const live = await ctx.tx.commissionCharge.findFirst({
      where: { paid_right_id: right.id, reversed_by_id: null },
      select: { id: true },
    });
    if (live) return null;
    const price = new Decimal(right.paid_price);
    const agreed = await this.share(ctx.tx, lesson, reason);
    // A guaranteed minimum is not paid by the operator: it never eats the whole price.
    const { points, share, basis } =
      price.lte(agreed.share) && agreed.basis === 'INDIVIDUAL_PROMISE'
        ? {
            points: agreed.points,
            share: shareOf(agreed.points),
            basis: 'POINTS_LINEAR' as const,
          }
        : agreed;
    if (price.lte(share)) return fail(domainError('COMMISSION_NOT_POSITIVE', 422));
    const now = await at(ctx.tx);
    const charge = await ctx.tx.commissionCharge.create({
      data: {
        teacher_id: lesson.scheduled_teacher_id,
        paid_right_id: right.id,
        lesson_occurrence_id: lesson.id,
        consumption_id: input.consumptionId ?? null,
        reason,
        price,
        points,
        share_basis: basis,
        share,
        amount: price.sub(share),
        terms_contract_id: await this.terms(
          ctx.tx,
          lesson.scheduled_teacher_id,
          lesson.scheduled_at,
        ),
        financial_period_id: await this.ledger.period(ctx.tx, now),
        charged_at: now,
        ...operation(randomUUID()),
      },
    });
    const entry = await this.ledger.event(ctx, {
      commission_charge_id: charge.id,
      basis: `Commission: ${reason}`,
      ...operation(randomUUID()),
    });
    await this.events.record(ctx, 'commission.charged', 'CommissionCharge', charge.id, {
      lessonId: lesson.id,
    });
    await this.followCorrection(ctx, charge, lesson);
    return { charge, entryId: entry.id };
  }

  async balance(tx: Tx, charge: Pick<CommissionCharge, 'id' | 'amount'>) {
    const changed = await tx.commissionAdjustment.aggregate({
      where: { charge_id: charge.id },
      _sum: { delta: true },
    });
    return new Decimal(charge.amount).add(changed._sum.delta ?? 0);
  }

  /** The first record stays as it was; the difference is a new record of the current month. */
  private async adjust(
    ctx: CriticalContext,
    chargeId: string,
    delta: Prisma.Decimal,
    reason: string,
  ) {
    const now = await at(ctx.tx);
    const adjustment = await ctx.tx.commissionAdjustment.create({
      data: {
        charge_id: chargeId,
        delta,
        reason,
        author_id: await this.access.staff(ctx),
        financial_period_id: await this.ledger.period(ctx.tx, now),
        effective_at: now,
        ...operation(randomUUID()),
      },
    });
    const entry = await this.ledger.event(ctx, {
      commission_adjustment_id: adjustment.id,
      basis: reason,
      ...operation(randomUUID()),
    });
    await this.events.record(ctx, 'commission.adjusted', 'CommissionCharge', chargeId, {
      adjustmentId: adjustment.id,
    });
    return { adjustment, entryId: entry.id };
  }

  /** The use of a right was cancelled, so nothing is owed for it any more. */
  async reverse(ctx: CriticalContext, consumptionId: string, reason: string) {
    const charge = await ctx.tx.commissionCharge.findFirst({
      where: { consumption_id: consumptionId, reversed_by_id: null },
    });
    if (!charge) return null;
    const left = await this.balance(ctx.tx, charge);
    if (left.isZero()) return fail(domainError('COMMISSION_ALREADY_CORRECTED', 409));
    const result = await this.adjust(ctx, charge.id, left.negated(), reason);
    await ctx.tx.commissionCharge.update({
      where: { id: charge.id },
      data: { reversed_by_id: result.adjustment.id },
    });
    return result;
  }

  async correct(ctx: CriticalContext, chargeId: string, amount: Prisma.Decimal, reason: string) {
    await this.access.staff(ctx, true);
    await ctx.tx.$queryRaw`SELECT id FROM commission_charges WHERE id=${chargeId}::uuid FOR UPDATE`;
    const charge = await ctx.tx.commissionCharge.findUnique({ where: { id: chargeId } });
    if (!charge) return fail(domainError('NOT_FOUND', 404));
    if (charge.reversed_by_id) return fail(domainError('COMMISSION_ALREADY_CORRECTED', 409));
    if (amount.gte(charge.price) || amount.lt(0))
      return fail(domainError('COMMISSION_NOT_POSITIVE', 422));
    const delta = amount.sub(await this.balance(ctx.tx, charge));
    if (delta.isZero()) return fail(domainError('NO_CHANGES', 422));
    await this.adjust(ctx, charge.id, delta, reason);
    return charge;
  }

  private async followCorrection(
    ctx: CriticalContext,
    charge: CommissionCharge,
    lesson: Pick<Lesson, 'actual_start_at' | 'scheduled_at'>,
  ): Promise<boolean> {
    if (charge.share_basis !== 'POINTS_LINEAR') return false;
    const month = schoolMonth(lesson.actual_start_at ?? lesson.scheduled_at);
    const latest = await ctx.tx.teacherMonthPoints.findFirst({
      where: { teacher_id: charge.teacher_id, month: new Date(`${month.key}-01`) },
      orderBy: { version: 'desc' },
    });
    if (!latest || latest.version === 1) return false;
    const points = latest.tenure_points + latest.student_points;
    const delta = new Decimal(charge.price)
      .sub(shareOf(points))
      .sub(await this.balance(ctx.tx, charge));
    if (delta.isZero()) return false;
    await this.adjust(ctx, charge.id, delta, `Points of ${month.key} corrected: ${latest.reason}`);
    return true;
  }

  /** The director corrects what the points were counted from; charges already made get a difference. */
  async correctPoints(
    ctx: CriticalContext,
    teacherId: string,
    monthKey: string,
    input: { eligibleMonths: number; activeStudents: number; reason: string },
  ) {
    const staff = await this.access.staff(ctx, true);
    const month = schoolMonth(new Date(`${monthKey}-15T12:00:00Z`));
    const now = await at(ctx.tx);
    if (month.from > now) return fail(domainError('MONTH_NOT_STARTED', 422));
    if (
      !(await ctx.tx.teacherAccount.findUnique({ where: { id: teacherId }, select: { id: true } }))
    )
      return fail(domainError('NOT_FOUND', 404));
    const current = await this.rates.monthPoints(ctx.tx, teacherId, month.from);
    if (
      current.eligible_months === input.eligibleMonths &&
      current.active_students === input.activeStudents
    )
      return fail(domainError('NO_CHANGES', 422));
    const { tenurePoints, studentPoints } = ordinaryRate(
      input.eligibleMonths,
      input.activeStudents,
    );
    const row = await ctx.tx.teacherMonthPoints.create({
      data: {
        teacher_id: teacherId,
        month: current.month,
        version: current.version + 1,
        eligible_months: input.eligibleMonths,
        active_students: input.activeStudents,
        tenure_points: tenurePoints,
        student_points: studentPoints,
        reason: input.reason,
        author_id: staff,
        calculated_at: now,
        ...operation(ctx.operationId),
      },
    });
    const charges = await ctx.tx.commissionCharge.findMany({
      where: {
        teacher_id: teacherId,
        reversed_by_id: null,
        share_basis: 'POINTS_LINEAR',
        lesson_occurrence: {
          OR: [
            { actual_start_at: { gte: month.from, lt: month.to } },
            { actual_start_at: null, scheduled_at: { gte: month.from, lt: month.to } },
          ],
        },
      },
      include: { lesson_occurrence: { select: { actual_start_at: true, scheduled_at: true } } },
      orderBy: { id: 'asc' },
    });
    let corrected = 0;
    for (const charge of charges)
      if (await this.followCorrection(ctx, charge, charge.lesson_occurrence)) corrected++;
    return { row, corrected };
  }
}
