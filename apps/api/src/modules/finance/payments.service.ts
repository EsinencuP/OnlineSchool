import { randomUUID } from 'node:crypto';
import { NotificationOutboxPublisher } from '../notifications/notification-outbox.publisher.js';
import { unwrap } from '../../core/errors/domain-error.js';
import { Prisma } from '@online-school/db';
import { Injectable } from '@nestjs/common';
import type { CriticalContext } from '../../core/http.js';
import { AppException, domainError, fail } from '../../core/errors/domain-error.js';
import { databaseError } from '../../core/errors/database-error.js';
import { object, string, uuid } from '../identity/input.js';
import { at, count, date, Decimal, money, operation } from './finance-common.js';
import { subscriptionFacts } from '../../student/subscription/subscription.sql.js';
import { FinanceAccess } from './finance-access.service.js';
import { FinanceEvents } from './finance-events.service.js';
import { FinanceLedger } from './finance-ledger.service.js';
import { positiveReceiptAmount, receiptCurrency } from './receipt-policy.js';
import type { PaymentReceipt } from '@online-school/db';
import { actionEligibility } from '../../core/actor/action-eligibility.js';
import type { ReceiptMetadata } from './manager-payments/contracts.js';

@Injectable()
export class PaymentsService {
  constructor(
    private readonly access: FinanceAccess,
    private readonly ledger: FinanceLedger,
    private readonly events: FinanceEvents,
  ) {}
  async register(ctx: CriticalContext, body: unknown, metadata?: ReceiptMetadata) {
    const input = object(body, [
      'studentId',
      'amount',
      'currency',
      'provider',
      'externalReference',
    ]);
    if (!positiveReceiptAmount(input.amount)) return fail(domainError('INVALID_MONEY', 422));
    const studentId = uuid(input.studentId);
    await this.access.student(ctx, studentId);
    const staff = await this.access.staff(ctx);
    const now = await at(ctx.tx);
    if ((input.provider === undefined) !== (input.externalReference === undefined))
      return fail(domainError('INVALID_INPUT', 400));
    const receipt = await ctx.tx.paymentReceipt.create({
      data: {
        student_id: studentId,
        amount: money(input.amount),
        currency: receiptCurrency(input.currency),
        registered_by_manager_id: staff,
        registered_at: now,
        ...operation(ctx.operationId),
        ...metadata,
        ...(input.provider === undefined
          ? {}
          : {
              provider: string(input.provider, 1, 100),
              external_reference: string(input.externalReference, 1, 200),
            }),
      },
    });
    return { ...receipt, status: 'REGISTERED' as const };
  }
  async confirmationEligibility(ctx: CriticalContext, id: string) {
    const now = await at(ctx.tx);
    return actionEligibility(
      'payment.confirm',
      now,
      async () => {
        await this.access.staff(ctx, true);
        return this.access.payment(ctx, uuid(id));
      },
      (receipt) => this.confirmationPolicy(ctx, receipt, now, false),
    );
  }
  private async confirmationPolicy(
    ctx: CriticalContext,
    receipt: PaymentReceipt,
    now: Date,
    lock: boolean,
  ): Promise<void> {
    this.confirmationState(receipt);
    await this.ledger.period(ctx.tx, now, undefined, lock);
  }
  /** Money paid to a teacher is checked by its own command; the ledger of the operator never sees it. */
  private ownMoney(receipt: PaymentReceipt): void {
    if (receipt.executor_teacher_id) return fail(domainError('PAYMENT_GOES_TO_TEACHER', 409));
  }
  private confirmationState(receipt: PaymentReceipt): void {
    this.ownMoney(receipt);
    if (receipt.rejected_at) return fail(domainError('PAYMENT_NOT_PENDING', 409));
    if (receipt.confirmed_by_director_at)
      return fail(domainError('PAYMENT_ALREADY_CONFIRMED', 409));
  }
  async confirm(ctx: CriticalContext, id: string, body: unknown) {
    object(body ?? {}, []);
    const staff = await this.access.staff(ctx, true);
    id = uuid(id);
    await ctx.tx.$queryRaw`SELECT id FROM payment_receipts WHERE id=${id}::uuid FOR UPDATE`;
    const receipt = await this.access.payment(ctx, id);
    this.confirmationState(receipt);
    try {
      const now = await at(ctx.tx);
      await this.confirmationPolicy(ctx, receipt, now, true);
      const confirmed = await ctx.tx.paymentReceipt.update({
        where: { id },
        data: {
          confirmed_by_director_id: staff,
          confirmed_by_director_at: now,
          confirmation_operation_id: ctx.operationId,
        },
      });
      const entry = await this.ledger.event(ctx, {
        payment_id: id,
        basis: 'Director confirmed payment receipt',
        ...operation(randomUUID()),
      });
      const event = await this.events.record(
        ctx,
        'finance.payment.confirmed',
        'PaymentReceipt',
        id,
        receipt.student_id
          ? { studentId: receipt.student_id, purpose: receipt.purpose ?? 'OTHER' }
          : { purpose: receipt.purpose ?? 'OTHER' },
      );
      if (receipt.student_id) {
        unwrap(
          await new NotificationOutboxPublisher().enqueue(ctx.tx, {
            studentId: receipt.student_id,
            templateCode: 'PAYMENT_CONFIRMED',
            variables: { paymentId: id, receiptOnly: 'true' },
            dedupeKey: `receipt-confirmed:${id}`,
            operationId: ctx.operationId,
            actorId: ctx.actor.accountId,
            requestId: ctx.requestId,
          }),
        );
        const assignment = await ctx.tx.assignedManager.findFirst({
          where: {
            student_id: receipt.student_id,
            assigned_at: { lte: now },
            OR: [{ ended_at: null }, { ended_at: { gt: now } }],
          },
        });
        await ctx.tx.crmTask.create({
          data: {
            student_id: receipt.student_id,
            assigned_manager_id: assignment?.manager_id ?? null,
            type: 'PAYMENT_FOLLOW_UP',
            title: 'Поступление подтверждено: проверить распределение и доступ',
            due_at: now,
            source_event_id: event.id,
            idempotency_key: `payment-confirmed:${id}`,
          },
        });
      }
      return {
        ...confirmed,
        status: 'CONFIRMED' as const,
        confirmed_at: confirmed.confirmed_by_director_at,
        ledgerEntryId: entry.id,
      };
    } catch (error: unknown) {
      if (!receipt.method) return Promise.reject(error);
      const failure = error instanceof AppException ? error.domain : databaseError(error);
      if (failure.retryable || ['RETRYABLE', 'TRANSACTION_CONFLICT'].includes(failure.code))
        return fail({ ...failure, retryable: true });
      return fail(domainError('LEDGER_PUBLICATION_FAILED', 503));
    }
  }
  async propose(ctx: CriticalContext, id: string, body: unknown, managerPrepared = false) {
    const input = object(body, ['subscriptionId', 'amount']);
    id = uuid(id);
    const receipt = await this.access.payment(ctx, id);
    if (receipt.rejected_at) return fail(domainError('PAYMENT_NOT_PENDING', 409));
    const { sub } = await this.access.subscription(ctx, uuid(input.subscriptionId));
    const amount = money(input.amount);
    if (receipt.currency !== sub.currency || amount.gt(receipt.amount))
      return fail(domainError('DISTRIBUTION_AMOUNT_INVALID', 422));
    // A proposal may precede receipt confirmation; approval cannot.
    return ctx.tx.paymentDistribution.create({
      data: {
        payment_id: id,
        subscription_id: sub.id,
        amount,
        currency: sub.currency,
        manager_prepared: managerPrepared,
        ...operation(ctx.operationId),
      },
    });
  }
  async approve(ctx: CriticalContext, id: string, body: unknown) {
    object(body ?? {}, []);
    const staff = await this.access.staff(ctx, true);
    id = uuid(id);
    await ctx.tx.$queryRaw`SELECT id FROM payment_distributions WHERE id=${id}::uuid FOR UPDATE`;
    const distribution = await ctx.tx.paymentDistribution.findUnique({ where: { id } });
    if (!distribution) return fail(domainError('NOT_FOUND', 404));
    await ctx.tx
      .$queryRaw`SELECT id FROM payment_receipts WHERE id=${distribution.payment_id}::uuid FOR UPDATE`;
    await ctx.tx
      .$queryRaw`SELECT id FROM subscriptions WHERE id=${distribution.subscription_id}::uuid FOR UPDATE`;
    const payment = await this.access.payment(ctx, distribution.payment_id);
    this.ownMoney(payment);
    if (payment.rejected_at) return fail(domainError('PAYMENT_NOT_PENDING', 409));
    const { sub } = await this.access.subscription(ctx, distribution.subscription_id);
    if (distribution.approved_at) return fail(domainError('DISTRIBUTION_ALREADY_APPROVED', 409));
    if (!payment.confirmed_by_director_at) return fail(domainError('PAYMENT_NOT_CONFIRMED', 422));
    const allocated = await ctx.tx.paymentDistribution.aggregate({
      where: { payment_id: payment.id, approved_at: { not: null } },
      _sum: { amount: true },
    });
    if (new Decimal(allocated._sum.amount ?? 0).add(distribution.amount).gt(payment.amount))
      return fail(domainError('PAYMENT_OVER_ALLOCATED', 422));
    const paid = await ctx.tx.paymentDistribution.aggregate({
      where: { subscription_id: sub.id, approved_at: { not: null } },
      _sum: { amount: true },
    });
    if (new Decimal(paid._sum.amount ?? 0).add(distribution.amount).gt(sub.full_price))
      return fail(domainError('SUBSCRIPTION_OVER_ALLOCATED', 422));
    const now = await at(ctx.tx);
    const approved = await ctx.tx.paymentDistribution.update({
      where: { id },
      data: {
        approved_by_director_id: staff,
        approved_at: now,
        approval_operation_id: ctx.operationId,
      },
    });
    const entry = await this.ledger.event(ctx, {
      distribution_id: id,
      basis: 'Director approved payment allocation',
      ...operation(randomUUID()),
    });
    const { enrollment } = await this.access.subscription(ctx, sub.id);
    if (payment.purpose === 'FIRST_PAYMENT')
      await this.events.record(
        ctx,
        'finance.lead-first-payment.allocated',
        'PaymentDistribution',
        id,
        { studentId: enrollment.student_id, purpose: 'FIRST_PAYMENT', paymentId: payment.id },
      );
    // Each allocated payment supersedes earlier limited admissions, even at equal timestamps.
    const permissions = await ctx.tx.temporaryAccessPermission.findMany({
      where: { subscription_id: sub.id, revoked_at: null, valid_to: { gt: now } },
      select: { id: true },
    });
    for (const permission of permissions) {
      await ctx.tx.temporaryAccessPermission.update({
        where: { id: permission.id },
        data: { revoked_at: now },
      });
      await this.events.record(
        ctx,
        'finance.admission.superseded',
        'TemporaryAccessPermission',
        permission.id,
        { studentId: enrollment.student_id, distributionId: id },
      );
    }
    if (distribution.manager_prepared) {
      const [facts] = await ctx.tx.$queryRaw<{ paid: string }[]>(
        Prisma.sql`${subscriptionFacts(enrollment.student_id, { subscriptionId: sub.id }, now, { financialOnly: true })} SELECT coalesce(sum(amount),0)::text AS paid FROM allocations WHERE currency=${sub.currency}`,
      );
      const issued = await ctx.tx.entitlementGrant.aggregate({
        where: { subscription_id: sub.id },
        _sum: { quantity: true },
      });
      if (
        facts &&
        new Decimal(facts.paid).gte(sub.full_price) &&
        (issued._sum.quantity ?? 0) < sub.lesson_count
      ) {
        const grant = await this.grant(
          { ...ctx, operationId: randomUUID() },
          { subscriptionId: sub.id, distributionId: id },
        );
        await this.events.record(
          ctx,
          'finance.manager-rights.issued',
          'EntitlementGrant',
          grant.id,
          { studentId: enrollment.student_id, distributionId: id },
        );
      }
    }
    return { ...approved, ledgerEntryId: entry.id };
  }
  async subscription(
    ctx: CriticalContext,
    body: unknown,
    preparedStartsAt?: Date,
    executor?: { teacherId: string; contractId: string },
  ) {
    const input = object(body, ['enrollmentId', 'saleConditionId']);
    const enrollmentId = uuid(input.enrollmentId);
    const enrollment = await ctx.tx.studentSubjectEnrollment.findUnique({
      where: { id: enrollmentId },
      include: { subject_ref: { select: { category: true } } },
    });
    if (!enrollment) return fail(domainError('NOT_FOUND', 404));
    await this.access.student(ctx, enrollment.student_id);
    const now = await at(ctx.tx);
    if (preparedStartsAt && (!Number.isFinite(+preparedStartsAt) || preparedStartsAt < now))
      return fail(domainError('INVALID_STARTS_AT', 422));
    if (
      enrollment.status !== 'ACTIVE' ||
      enrollment.valid_from > now ||
      (enrollment.valid_to && enrollment.valid_to <= now)
    )
      return fail(domainError('ENROLLMENT_INACTIVE', 422));
    const sale = await ctx.tx.saleCondition.findUnique({
      where: { id: uuid(input.saleConditionId) },
    });
    if (!sale || sale.valid_from > now || (sale.valid_to && sale.valid_to <= now))
      return fail(domainError('SALE_CONDITION_INACTIVE', 422));
    if (sale.category !== enrollment.subject_ref.category)
      return fail(domainError('SALE_CATEGORY_MISMATCH', 422));
    if (!new Decimal(sale.lesson_unit_price).mul(sale.lesson_count).eq(sale.price))
      return fail(domainError('SALE_PRICE_ALLOCATION_REQUIRES_REVIEW', 422));
    return ctx.tx.subscription.create({
      data: {
        enrollment_id: enrollmentId,
        sale_condition_id: sale.id,
        lesson_count: sale.lesson_count,
        full_price: sale.price,
        initial_discount_amount: sale.discount_amount,
        original_paid_unit_price: sale.lesson_unit_price,
        currency: sale.currency,
        valid_from: preparedStartsAt ?? now,
        ...(executor
          ? {
              executor_teacher_id: executor.teacherId,
              contract_id: executor.contractId,
              list_unit_price: sale.lesson_unit_price,
            }
          : {}),
        ...operation(ctx.operationId),
      },
    });
  }
  async grant(ctx: CriticalContext, body: unknown) {
    const input = object(body, ['subscriptionId', 'distributionId', 'quantity']);
    const staff = await this.access.staff(ctx);
    const { sub } = await this.access.subscription(ctx, uuid(input.subscriptionId));
    await ctx.tx.$queryRaw`SELECT id FROM subscriptions WHERE id=${sub.id}::uuid FOR UPDATE`;
    const dist = await ctx.tx.paymentDistribution.findUnique({
      where: { id: uuid(input.distributionId) },
    });
    if (!dist || dist.subscription_id !== sub.id || !dist.approved_at)
      return fail(domainError('DISTRIBUTION_NOT_APPROVED', 422));
    const paid = await ctx.tx.paymentDistribution.aggregate({
      where: { subscription_id: sub.id, approved_at: { not: null } },
      _sum: { amount: true },
    });
    if (!new Decimal(paid._sum.amount ?? 0).gte(sub.full_price))
      return fail(domainError('FULL_CONFIRMED_PAYMENT_REQUIRED', 422));
    const grants = await ctx.tx.entitlementGrant.aggregate({
      where: { subscription_id: sub.id },
      _sum: { quantity: true },
    });
    const remaining = sub.lesson_count - (grants._sum.quantity ?? 0);
    if (remaining <= 0) return fail(domainError('RIGHTS_ALREADY_GRANTED', 409));
    const quantity = input.quantity === undefined ? remaining : count(input.quantity, 1, remaining);
    return ctx.tx.entitlementGrant.create({
      data: {
        subscription_id: sub.id,
        payment_distribution_id: dist.id,
        quantity,
        basis: 'CONFIRMED_PAYMENT',
        granted_at: await at(ctx.tx),
        authorized_by_id: staff,
        ...operation(ctx.operationId),
      },
    });
  }
  async temporary(ctx: CriticalContext, body: unknown) {
    const input = object(body, ['subscriptionId', 'grantedLessonsCount', 'expiresAt', 'basis']);
    const staff = await this.access.staff(ctx, true);
    const { sub, enrollment } = await this.access.subscription(ctx, uuid(input.subscriptionId));
    await ctx.tx.$queryRaw`SELECT id FROM subscriptions WHERE id=${sub.id}::uuid FOR UPDATE`;
    const now = await at(ctx.tx);
    const paid = await ctx.tx.paymentDistribution.aggregate({
      where: { subscription_id: sub.id, approved_at: { not: null } },
      _sum: { amount: true },
    });
    if (new Decimal(paid._sum.amount ?? 0).gte(sub.full_price))
      return fail(domainError('FULLY_PAID_USES_NORMAL_ACCESS', 422));
    const expires = date(input.expiresAt);
    if (expires <= now) return fail(domainError('INVALID_ACCESS_EXPIRY', 422));
    const permission = await ctx.tx.temporaryAccessPermission.create({
      data: {
        subscription_id: sub.id,
        approved_by_director_id: staff,
        approved_at: now,
        valid_from: now,
        valid_to: expires,
        max_lessons: count(input.grantedLessonsCount),
        reason: string(input.basis, 5, 500),
        ...operation(ctx.operationId),
      },
    });
    const event = await this.events.record(
      ctx,
      'finance.temporary-access.expiry-scheduled',
      'TemporaryAccessPermission',
      permission.id,
      { studentId: enrollment.student_id },
    );
    await ctx.tx.jobRecord.create({
      data: {
        type: 'finance.temporary-access.expire.v1',
        payload: { permissionId: permission.id },
        source_operation_id: ctx.operationId,
        source_outbox_event_id: event.id,
        deduplication_key: `temporary-access-expire:${permission.id}`,
        retry_policy: 'SAFE_RETRY',
        max_attempts: 3,
        next_run_at: expires,
      },
    });
    return {
      ...permission,
      expires_at: permission.valid_to,
      granted_lessons_count: permission.max_lessons,
      basis: permission.reason,
      director_id: permission.approved_by_director_id,
    };
  }
}
