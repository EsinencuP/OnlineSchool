import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@online-school/db';
import { domainError, fail } from '../../core/errors/domain-error.js';
import type { CriticalContext } from '../../core/http.js';
import { object, string, uuid } from '../identity/input.js';
import { at, count, operation } from './finance-common.js';
import { FinanceAccess } from './finance-access.service.js';
import { FinanceLedger } from './finance-ledger.service.js';
import { CommissionService } from './commission/commission.service.js';

/** The last two exist only for rights paid to a teacher: the commission needs to know the reason. */
export type ConsumptionReason =
  'CONFIRMED_LESSON' | 'APPROVED_CANCELLATION' | 'LATE_CANCELLATION' | 'NO_SHOW';

@Injectable()
export class EntitlementsService {
  constructor(
    private readonly access: FinanceAccess,
    private readonly ledger: FinanceLedger,
    private readonly commission: CommissionService,
  ) {}
  async remaining(ctx: CriticalContext, id: string): Promise<number> {
    const rows = await ctx.tx.$queryRaw<
      { remaining: number }[]
    >`SELECT (g.quantity+coalesce((SELECT sum(delta_quantity) FROM entitlement_adjustments WHERE grant_id=g.id),0)-coalesce((SELECT sum(quantity) FROM entitlement_consumptions WHERE grant_id=g.id AND cancelled_at IS NULL),0))::int AS remaining FROM entitlement_grants g WHERE g.id=${id}::uuid`;
    return rows[0]!.remaining;
  }
  async consume(
    ctx: CriticalContext,
    body: unknown,
    basis: ConsumptionReason = 'CONFIRMED_LESSON',
  ) {
    const input = object(body, ['grantId', 'studentId', 'lessonId', 'reason']);
    const grantId = uuid(input.grantId),
      studentId = uuid(input.studentId),
      lessonId = uuid(input.lessonId);
    const staff = await this.access.staff(ctx);
    await this.access.student(ctx, studentId);
    await ctx.tx.$queryRaw`SELECT id FROM entitlement_grants WHERE id=${grantId}::uuid FOR UPDATE`;
    const grant = await ctx.tx.entitlementGrant.findUnique({ where: { id: grantId } });
    if (!grant) return fail(domainError('NOT_FOUND', 404));
    const { sub, enrollment } = await this.access.subscription(ctx, grant.subscription_id);
    if (enrollment.student_id !== studentId) return fail(domainError('FORBIDDEN', 403));
    await ctx.tx.$queryRaw`SELECT id FROM lesson_occurrences WHERE id=${lessonId}::uuid FOR UPDATE`;
    const lesson = await ctx.tx.lessonOccurrence.findUnique({ where: { id: lessonId } });
    const outcome = await ctx.tx.lessonActualOutcome.findUnique({
      where: { lesson_occurrence_id: lessonId },
    });
    const now = await at(ctx.tx);
    if (!lesson || lesson.enrollment_id !== sub.enrollment_id)
      return fail(domainError('LESSON_SUBSCRIPTION_MISMATCH', 422));
    if (basis === 'CONFIRMED_LESSON') {
      if (lesson.status !== 'CONDUCTED' || !outcome || outcome.confirmed_at > now)
        return fail(domainError('CONFIRMED_LESSON_REQUIRED', 422));
    } else if (
      lesson.status !== 'CANCELLED' ||
      (basis === 'NO_SHOW' ? lesson.scheduled_at > now : lesson.scheduled_at <= now) ||
      outcome ||
      lesson.actual_start_at
    ) {
      return fail(domainError('LESSON_IMMUTABLE_STATE', 409));
    }
    await this.ledger.period(ctx.tx, lesson.scheduled_at);
    if ((await this.remaining(ctx, grantId)) < 1)
      return fail(domainError('INSUFFICIENT_PAID_RIGHTS', 422));
    if (sub.executor_teacher_id) {
      const right = await this.commission.nextRight(ctx.tx, lesson, { grantId });
      if (!right) return fail(domainError('INSUFFICIENT_PAID_RIGHTS', 422));
      const consumed = await ctx.tx.entitlementConsumption.create({
        data: {
          grant_id: grantId,
          subscription_id: sub.id,
          paid_right_id: right.id,
          lesson_occurrence_id: lessonId,
          quantity: 1,
          basis: basis === 'APPROVED_CANCELLATION' ? 'LATE_CANCELLATION' : basis,
          reason:
            input.reason === undefined
              ? 'Confirmed conducted lesson'
              : string(input.reason, 5, 500),
          authorized_by_id: staff,
          consumed_at: now,
          ...operation(randomUUID()),
        },
      });
      // The family paid the teacher, so no revenue appears here: only what the teacher owes.
      const charged = await this.commission.charge(ctx, {
        right,
        lesson,
        reason:
          basis === 'CONFIRMED_LESSON'
            ? 'LESSON'
            : basis === 'NO_SHOW'
              ? 'NO_SHOW'
              : 'LATE_CANCELLATION',
        consumptionId: consumed.id,
      });
      return {
        ...consumed,
        remaining_count: await this.remaining(ctx, grantId),
        ledgerEntryId: charged?.entryId ?? null,
      };
    }
    if (basis === 'LATE_CANCELLATION' || basis === 'NO_SHOW')
      return fail(domainError('INVALID_CONSUMPTION_BASIS', 422));
    const [balance] = await ctx.tx.$queryRaw<{ balance: string }[]>`
      SELECT coalesce(sum(g.quantity
        +coalesce((SELECT sum(a.delta_quantity) FROM entitlement_adjustments a WHERE a.grant_id=g.id AND a.effective_at<=${now}),0)
        -coalesce((SELECT sum(c.quantity) FROM entitlement_consumptions c WHERE c.grant_id=g.id AND c.consumed_at<=${now}
          AND (c.cancelled_at IS NULL OR c.cancelled_at>${now})),0)),0)::numeric::text AS balance
      FROM entitlement_grants g WHERE g.subscription_id=${sub.id}::uuid AND g.granted_at<=${now}`;
    if (!balance) return fail(domainError('ENTITLEMENT_BALANCE_UNAVAILABLE', 503));
    const before = new Prisma.Decimal(balance.balance),
      after = before.minus(1);
    if (after.lt(0)) return fail(domainError('INSUFFICIENT_PAID_RIGHTS', 422));
    let consumed;
    try {
      consumed = await ctx.tx.entitlementConsumption.create({
        data: {
          grant_id: grantId,
          subscription_id: sub.id,
          lesson_occurrence_id: lessonId,
          quantity: 1,
          basis,
          reason:
            input.reason === undefined
              ? 'Confirmed conducted lesson'
              : string(input.reason, 5, 500),
          authorized_by_id: staff,
          consumed_at: now,
          ...operation(ctx.operationId),
        },
      });
    } catch (error: unknown) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        const cause = (
          error.meta as
            | {
                driverAdapterError?: {
                  cause?: { originalCode?: string; originalMessage?: string };
                };
              }
            | undefined
        )?.driverAdapterError?.cause;
        // Prisma's pg adapter omits the constraint name for PL/pgSQL RAISE.
        if (
          JSON.stringify(error.meta).includes('ck_entitlement_nonnegative') ||
          (cause?.originalCode === '23514' && cause.originalMessage === 'Insufficient paid rights')
        )
          return fail(domainError('INSUFFICIENT_PAID_RIGHTS', 422));
      }
      return Promise.reject(error);
    }
    const entry = await this.ledger.event(
      ctx,
      {
        consumption_id: consumed.id,
        basis:
          basis === 'APPROVED_CANCELLATION'
            ? 'Approved chargeable cancellation'
            : 'Revenue recognized for confirmed paid lesson',
        ...operation(randomUUID()),
      },
      { before, after },
    );
    return {
      ...consumed,
      remaining_count: await this.remaining(ctx, grantId),
      ledgerEntryId: entry.id,
    };
  }
  async adjust(ctx: CriticalContext, body: unknown) {
    return (await this.applyAdjustment(ctx, body)).adjustment;
  }

  async reverseDisputeCharge(
    ctx: CriticalContext,
    source: { grantId: string; consumptionId: string; entryId: string },
    reason: string,
  ) {
    const result = await this.applyAdjustment(
      ctx,
      {
        grantId: source.grantId,
        originalConsumptionId: source.consumptionId,
        kind: 'CONSUMPTION_CANCELLATION',
        reason,
      },
      source.entryId,
    );
    if ((!result.reversal && !result.teacherSale) || !result.originPeriodId)
      return fail(domainError('PUBLISHED_SOURCE_REQUIRED', 422));
    return {
      entryId: result.reversal?.id ?? null,
      adjustmentId: result.adjustment.id,
      originPeriodId: result.originPeriodId,
    };
  }

  /** Unused rights of one grant close together with the money that went back. */
  retire(
    ctx: CriticalContext,
    grantId: string,
    quantity: number,
    reason: string,
    revocationId: string,
  ) {
    return this.applyAdjustment(
      ctx,
      { grantId, kind: 'GRANT_DELTA', deltaQuantity: -quantity, reason },
      undefined,
      revocationId,
    );
  }

  private async applyAdjustment(
    ctx: CriticalContext,
    body: unknown,
    disputeSourceEntry?: string,
    revocationId?: string,
  ) {
    const input = object(body, [
      'grantId',
      'originalConsumptionId',
      'kind',
      'deltaQuantity',
      'reason',
    ]);
    const staff = await this.access.staff(ctx, true);
    const grantId = uuid(input.grantId);
    await ctx.tx.$queryRaw`SELECT id FROM entitlement_grants WHERE id=${grantId}::uuid FOR UPDATE`;
    const grant = await ctx.tx.entitlementGrant.findUnique({ where: { id: grantId } });
    if (!grant) return fail(domainError('NOT_FOUND', 404));
    await this.access.subscription(ctx, grant.subscription_id);
    const reason = string(input.reason, 5, 500);
    const now = await at(ctx.tx);
    const periodId = await this.ledger.period(ctx.tx, now);
    const originalId =
      input.originalConsumptionId === undefined ? null : uuid(input.originalConsumptionId);
    const original = originalId
      ? await ctx.tx.entitlementConsumption.findUnique({ where: { id: originalId } })
      : null;
    if (originalId && (!original || original.grant_id !== grantId))
      return fail(domainError('ADJUSTMENT_SOURCE_MISMATCH', 422));
    if (!['GRANT_DELTA', 'CONSUMPTION_CANCELLATION'].includes(input.kind as string))
      return fail(domainError('INVALID_ADJUSTMENT_KIND', 422));
    let kind = input.kind as 'GRANT_DELTA' | 'CONSUMPTION_CANCELLATION';
    let originPeriodId: string | null = null;
    let delta = 0;
    if (kind === 'GRANT_DELTA') {
      delta = count(input.deltaQuantity, -10000, 10000);
      if (!delta || (delta > 0 && !original))
        return fail(domainError('ADJUSTMENT_SOURCE_REQUIRED', 422));
      if ((await this.remaining(ctx, grantId)) + delta < 0)
        return fail(domainError('INSUFFICIENT_PAID_RIGHTS', 422));
    } else {
      if (
        !original ||
        original.cancelled_at ||
        (input.deltaQuantity !== undefined && input.deltaQuantity !== 0)
      )
        return fail(domainError('ACTIVE_CONSUMPTION_REQUIRED', 422));
      const lesson = await ctx.tx.lessonOccurrence.findUniqueOrThrow({
        where: { id: original.lesson_occurrence_id },
      });
      if (disputeSourceEntry) {
        // The grant is already locked. A concurrent resolution or correction cannot
        // restore these rights twice, even when it used a different CRM task.
        if (
          (await ctx.tx.entitlementAdjustment.findFirst({
            where: { original_consumption_id: original.id },
            select: { id: true },
          })) ||
          (await ctx.tx.ledgerEntry.findFirst({
            where: { reverses_entry_id: disputeSourceEntry },
            select: { id: true },
          }))
        )
          return fail(domainError('CHARGE_ALREADY_REVERSED', 409));
        const period = await this.ledger.periodState(ctx.tx, lesson.scheduled_at);
        if (!period) return fail(domainError('CLOSED_PERIOD', 422));
        originPeriodId = period.id;
        if (period.closed_at) {
          // Keep the closed-period consumption intact. The new grant delta and
          // monetary reversal take effect together in the current open period.
          kind = 'GRANT_DELTA';
          delta = original.quantity;
        }
      } else await this.ledger.period(ctx.tx, lesson.scheduled_at);
    }
    const adjustment = await ctx.tx.entitlementAdjustment.create({
      data: {
        grant_id: grantId,
        original_consumption_id: originalId,
        revocation_id: revocationId ?? null,
        kind,
        delta_quantity: delta,
        author_id: staff,
        reason,
        effective_at: now,
        financial_period_id: periodId,
        ...operation(ctx.operationId),
      },
    });
    const teacherSale = await ctx.tx.paidRight.findFirst({
      where: { grant_id: grantId },
      select: { id: true },
    });
    if (teacherSale && delta) await this.moveRights(ctx.tx, grant, delta, adjustment.id);
    if (kind === 'CONSUMPTION_CANCELLATION' && original) {
      await ctx.tx.entitlementConsumption.update({
        where: { id: original.id },
        data: { cancelled_at: now, cancellation_adjustment_id: adjustment.id },
      });
    }
    const reversal =
      teacherSale && original && (delta > 0 || input.kind === 'CONSUMPTION_CANCELLATION')
        ? await this.reverseCommission(ctx, original.id, reason, disputeSourceEntry)
        : input.kind === 'CONSUMPTION_CANCELLATION' && original
          ? await this.ledger.reverseConsumption(ctx, original.id, reason, disputeSourceEntry)
          : undefined;
    return {
      adjustment: { ...adjustment, remaining_count: await this.remaining(ctx, grantId) },
      reversal,
      teacherSale: !!teacherSale,
      originPeriodId,
    };
  }

  private async reverseCommission(
    ctx: CriticalContext,
    consumptionId: string,
    reason: string,
    expectedEntryId?: string,
  ) {
    // A right the teacher had already owed for has no commission of this lesson to give back.
    if (
      expectedEntryId &&
      expectedEntryId !== consumptionId &&
      !(await ctx.tx.ledgerEntry.findFirst({
        where: {
          id: expectedEntryId,
          document_ref: {
            commission_charge: { consumption_id: consumptionId, reversed_by_id: null },
          },
        },
        select: { id: true },
      }))
    )
      return fail(domainError('DISPUTE_SOURCE_UNAVAILABLE', 409));
    const result = await this.commission.reverse(ctx, consumptionId, reason);
    return result ? { id: result.entryId } : undefined;
  }

  /** Every paid lesson has its own number, so a changed quantity retires or adds numbered rights. */
  private async moveRights(
    tx: Prisma.TransactionClient,
    grant: { id: string; subscription_id: string },
    delta: number,
    adjustmentId: string,
  ) {
    if (delta < 0) {
      const spare = await tx.paidRight.findMany({
        where: {
          grant_id: grant.id,
          retired_by_adjustment_id: null,
          entitlement_consumption_paid_right: { none: { cancelled_at: null } },
        },
        orderBy: { number: 'desc' },
        take: -delta,
      });
      if (spare.length !== -delta) return fail(domainError('INSUFFICIENT_PAID_RIGHTS', 422));
      for (const right of spare)
        await tx.paidRight.update({
          where: { id: right.id },
          data: { retired_by_adjustment_id: adjustmentId },
        });
      return;
    }
    const last = await tx.paidRight.findFirstOrThrow({
      where: { subscription_id: grant.subscription_id },
      orderBy: { number: 'desc' },
    });
    const sample = await tx.paidRight.findFirstOrThrow({ where: { grant_id: grant.id } });
    await tx.paidRight.createMany({
      data: Array.from({ length: delta }, (_, i) => ({
        id: randomUUID(),
        grant_id: grant.id,
        subscription_id: grant.subscription_id,
        number: last.number + i + 1,
        list_price: sample.list_price,
        paid_price: sample.paid_price,
        expires_at: sample.expires_at,
      })),
    });
  }
}
