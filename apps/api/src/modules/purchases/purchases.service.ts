import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@online-school/db';
import type { PaymentReceipt, Subscription } from '@online-school/db';
import { ok } from '@online-school/shared';
import { domainError, fail, unwrap } from '../../core/errors/domain-error.js';
import type { AccountContext, CriticalContext } from '../../core/http.js';
import { TransactionService } from '../../core/transaction/transaction.service.js';
import { ContractsService } from '../contracts/contracts.service.js';
import { EntitlementsService } from '../finance/entitlements.service.js';
import { FinanceAccess } from '../finance/finance-access.service.js';
import { at, Decimal, money, operation } from '../finance/finance-common.js';
import { FinanceEvents } from '../finance/finance-events.service.js';
import { ManagerSubscriptionLifecycle } from '../finance/manager-subscriptions/lifecycle.service.js';
import { PaymentsService } from '../finance/payments.service.js';
import { uuid } from '../identity/input.js';
import { NotificationOutboxPublisher } from '../notifications/notification-outbox.publisher.js';
import { ExecutorsService } from '../onboarding/executors.service.js';
import {
  purchaseInclude,
  purchaseView,
  receiptInclude,
  receiptView,
  schoolDay,
} from './purchase-view.js';
import type { PurchaseRow } from './purchase-view.js';
import type {
  AllocateReceiptDto,
  ApproveHalfDto,
  CreatePurchaseDto,
  OpenQuestionDto,
  PlanListDto,
  PurchaseDto,
  PurchasesQueryDto,
  ReceiptsQueryDto,
  RegisterReceiptDto,
  ResolveQuestionDto,
} from './purchases.dto.js';

type Tx = Prisma.TransactionClient;
const PAGE = 25;
const NEAR = 3 * 86400000;

/**
 * The family buys lessons from a teacher and pays to the teacher's account. The manager compares the receipt
 * with the purchase and opens the lessons in the same step; nobody else has to confirm a clear receipt.
 */
@Injectable()
export class PurchasesService {
  constructor(
    private readonly transactions: TransactionService,
    private readonly access: FinanceAccess,
    private readonly contracts: ContractsService,
    private readonly executors: ExecutorsService,
    private readonly payments: PaymentsService,
    private readonly entitlements: EntitlementsService,
    private readonly subscriptions: ManagerSubscriptionLifecycle,
    private readonly events: FinanceEvents,
    private readonly notifications: NotificationOutboxPublisher,
  ) {}

  // ---- reading ----

  private read<T>(actor: AccountContext, work: (ctx: CriticalContext) => Promise<T>): Promise<T> {
    return this.transactions
      .runReadOnly(async (tx) => ok(await work({ tx, actor, requestId: '', operationId: '' })))
      .then(unwrap);
  }
  /** A manager sees the pupils entrusted to them, the director sees everybody. */
  async portfolio(ctx: CriticalContext): Promise<Prisma.StudentWhereInput> {
    const staff = await this.access.staff(ctx);
    return ctx.actor.roles.includes('DIRECTOR')
      ? {}
      : { manager_assignments: { some: { manager_id: staff, ended_at: null } } };
  }
  private async similar(tx: Tx, rows: Pick<PaymentReceipt, 'id'>[]) {
    if (!rows.length) return new Map<string, number>();
    const found = await tx.$queryRaw<{ id: string; total: number }[]>`
      SELECT r.id,count(o.id)::int AS total FROM payment_receipts r JOIN payment_receipts o ON o.id<>r.id
        AND o.executor_teacher_id=r.executor_teacher_id AND o.amount=r.amount AND o.rejected_at IS NULL
        AND o.received_at BETWEEN r.received_at-${NEAR}*interval '1 millisecond' AND r.received_at+${NEAR}*interval '1 millisecond'
      WHERE r.id=ANY(${rows.map((r) => r.id)}::uuid[]) GROUP BY r.id`;
    return new Map(found.map((r) => [r.id, r.total]));
  }
  private async views(tx: Tx, rows: PurchaseRow[]): Promise<PurchaseDto[]> {
    const now = await at(tx);
    const similar = await this.similar(
      tx,
      rows.flatMap((r) => r.t03_paymentdistribution_subscription_id.map((d) => d.payment_ref)),
    );
    const requisites = new Map(
      await Promise.all(
        [...new Set(rows.map((r) => r.executor_teacher_id!))].map(
          async (id) => [id, await this.executors.payable(tx, id, now)] as const,
        ),
      ),
    );
    return rows.map((r) =>
      purchaseView(r, requisites.get(r.executor_teacher_id!) ?? null, similar, now),
    );
  }
  list(actor: AccountContext, query: PurchasesQueryDto) {
    return this.read(actor, async (ctx) => {
      const page = query.page ?? 1;
      const where: Prisma.SubscriptionWhereInput = {
        executor_teacher_id: { not: null },
        enrollment_ref: {
          ...(query.studentId ? { student_id: query.studentId } : {}),
          student_ref: await this.portfolio(ctx),
        },
        ...(query.scope === 'OPEN' ? { id: { in: await this.unpaid(ctx.tx) } } : {}),
      };
      const total = await ctx.tx.subscription.count({ where });
      const rows = await ctx.tx.subscription.findMany({
        where,
        include: purchaseInclude,
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        take: PAGE,
        skip: (page - 1) * PAGE,
      });
      return { items: await this.views(ctx.tx, rows), total, page, pageSize: PAGE };
    });
  }
  private async unpaid(tx: Tx): Promise<string[]> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT s.id FROM subscriptions s WHERE s.executor_teacher_id IS NOT NULL
        AND t03_paid_at(s.id,clock_timestamp())<s.full_price
        AND (s.valid_to IS NULL OR s.valid_to>clock_timestamp())`;
    return rows.map((r) => r.id);
  }
  get(actor: AccountContext, id: string) {
    return this.read(actor, async (ctx) => {
      await this.purchase(ctx, id);
      return this.one(ctx.tx, id);
    });
  }
  /** The same picture inside a command of another module; the caller has checked the access. */
  async view(ctx: CriticalContext, id: string): Promise<PurchaseDto> {
    return this.one(ctx.tx, (await this.purchase(ctx, id)).id);
  }
  private async one(tx: Tx, id: string): Promise<PurchaseDto> {
    const row = await tx.subscription.findUniqueOrThrow({
      where: { id },
      include: purchaseInclude,
    });
    return (await this.views(tx, [row]))[0]!;
  }
  receipts(actor: AccountContext, query: ReceiptsQueryDto) {
    return this.read(actor, async (ctx) => {
      const page = query.page ?? 1;
      const open = { some: { resolved_at: null } };
      const states: Record<string, Prisma.PaymentReceiptWhereInput> = {
        CHECKING: { verified_at: null, rejected_at: null, NOT: { receipt_case_receipt: open } },
        QUESTION: { verified_at: null, rejected_at: null, receipt_case_receipt: open },
        VERIFIED: { verified_at: { not: null }, payment_revocation_receipt: null },
        REJECTED: { rejected_at: { not: null } },
        REVOKED: { payment_revocation_receipt: { isNot: null } },
      };
      const where: Prisma.PaymentReceiptWhereInput = {
        executor_teacher_id: { not: null },
        student_contact: await this.portfolio(ctx),
        ...(query.studentId ? { student_id: query.studentId } : {}),
        ...(query.state ? states[query.state] : {}),
      };
      const total = await ctx.tx.paymentReceipt.count({ where });
      const rows = await ctx.tx.paymentReceipt.findMany({
        where,
        include: receiptInclude,
        orderBy: [{ registered_at: query.state === 'CHECKING' ? 'asc' : 'desc' }, { id: 'asc' }],
        take: PAGE,
        skip: (page - 1) * PAGE,
      });
      const similar = await this.similar(ctx.tx, rows);
      return {
        items: rows.map((r) => receiptView(r, similar.get(r.id) ?? 0)),
        total,
        page,
        pageSize: PAGE,
      };
    });
  }
  private async receiptOne(tx: Tx, id: string) {
    const row = await tx.paymentReceipt.findUniqueOrThrow({
      where: { id },
      include: receiptInclude,
    });
    return receiptView(row, (await this.similar(tx, [row])).get(id) ?? 0);
  }
  documentUrl(actor: AccountContext, requestId: string, id: string) {
    return this.transactions
      .runCritical(async (tx) => {
        const row = await this.receipt({ tx, actor, requestId, operationId: '' }, id, false);
        return this.contracts.fileUrl(tx, actor, requestId, row.receipt_document_id!);
      })
      .then(unwrap);
  }

  // ---- purchase ----

  private async purchase(ctx: CriticalContext, rawId: string, lock = false): Promise<Subscription> {
    const id = uuid(rawId);
    const { sub } = await this.access.subscription(ctx, id);
    if (!sub.executor_teacher_id) return fail(domainError('NOT_FOUND', 404));
    if (lock) await ctx.tx.$queryRaw`SELECT id FROM subscriptions WHERE id=${id}::uuid FOR UPDATE`;
    return sub;
  }

  plans(actor: AccountContext, enrollmentId: string): Promise<PlanListDto> {
    return this.read(actor, async (ctx) => {
      const { tx } = ctx;
      const enrollment = await tx.studentSubjectEnrollment.findUnique({
        where: { id: uuid(enrollmentId) },
        select: { student_id: true, subject_ref: { select: { category: true } } },
      });
      if (!enrollment) return fail(domainError('NOT_FOUND', 404));
      await this.access.student(ctx, enrollment.student_id);
      const now = await at(tx);
      const rows = await tx.saleCondition.findMany({
        where: {
          category: enrollment.subject_ref.category,
          valid_from: { lte: now },
          OR: [{ valid_to: null }, { valid_to: { gt: now } }],
        },
        orderBy: [{ price: 'asc' }, { id: 'asc' }],
      });
      return {
        items: rows.map((row) => ({
          id: row.id,
          code: row.code,
          lessons: row.lesson_count,
          lessonMinutes: row.lesson_duration_min,
          durationDays: row.duration_days,
          lessonPrice: row.lesson_unit_price.toFixed(2),
          price: row.price.toFixed(2),
          currency: row.currency,
        })),
      };
    });
  }

  async create(ctx: CriticalContext, dto: CreatePurchaseDto) {
    const { tx } = ctx;
    const now = await at(tx);
    const teacherId = dto.teacherId.toLowerCase();
    await tx.$queryRaw`SELECT id FROM student_subject_enrollments WHERE id=${dto.enrollmentId}::uuid FOR UPDATE`;
    const enrollment = await tx.studentSubjectEnrollment.findUnique({
      where: { id: dto.enrollmentId },
    });
    if (!enrollment) return fail(domainError('NOT_FOUND', 404));
    await this.access.student(ctx, enrollment.student_id);
    const assigned = await tx.teachingAssignment.findFirst({
      where: {
        enrollment_id: enrollment.id,
        teacher_id: teacherId,
        valid_from: { lte: now },
        OR: [{ valid_to: null }, { valid_to: { gt: now } }],
      },
      select: { id: true },
    });
    if (!assigned) return fail(domainError('TEACHER_NOT_ASSIGNED', 409));
    await this.executors.verified(tx, teacherId, now);
    const contract = await tx.contract.findFirst({
      where: {
        kind: 'TEACHER_FAMILY',
        teacher_id: teacherId,
        student_id: enrollment.student_id,
        valid_from: { lte: now },
        ended_at: null,
      },
      select: { id: true },
    });
    if (!contract) return fail(domainError('FAMILY_CONTRACT_REQUIRED', 409));
    const open = await tx.$queryRaw<{ id: string }[]>`
      SELECT s.id FROM subscriptions s WHERE s.enrollment_id=${enrollment.id}::uuid AND s.executor_teacher_id IS NOT NULL
        AND (s.valid_to IS NULL OR s.valid_to>${now}) AND t03_paid_at(s.id,${now})<s.full_price
        AND NOT EXISTS(SELECT 1 FROM payment_distributions d JOIN payment_revocations v ON v.receipt_id=d.payment_id WHERE d.subscription_id=s.id) LIMIT 1`;
    if (open.length) return fail(domainError('PURCHASE_ALREADY_OPEN', 409));
    const sub = await this.payments.subscription(
      ctx,
      { enrollmentId: enrollment.id, saleConditionId: dto.planId },
      undefined,
      { teacherId, contractId: contract.id },
    );
    await this.events.record(ctx, 'purchase.created', 'Subscription', sub.id);
    return this.one(tx, sub.id);
  }

  /** The family changed its mind before paying: the row stays, a new purchase becomes possible. */
  async close(ctx: CriticalContext, rawId: string) {
    const sub = await this.purchase(ctx, rawId, true);
    const now = await at(ctx.tx);
    const money = await ctx.tx.paymentDistribution.findFirst({
      where: { subscription_id: sub.id, payment_ref: { rejected_at: null } },
      select: { id: true },
    });
    if (money) return fail(domainError('PURCHASE_HAS_MONEY', 409));
    if (sub.valid_to && sub.valid_to <= now) return fail(domainError('PURCHASE_CLOSED', 409));
    await ctx.tx.subscription.update({ where: { id: sub.id }, data: { valid_to: now } });
    await this.events.record(ctx, 'purchase.closed', 'Subscription', sub.id);
    return this.one(ctx.tx, sub.id);
  }

  // ---- receipt ----

  private async receipt(ctx: CriticalContext, rawId: string, lock = true): Promise<PaymentReceipt> {
    const id = uuid(rawId);
    if (lock)
      await ctx.tx.$queryRaw`SELECT id FROM payment_receipts WHERE id=${id}::uuid FOR UPDATE`;
    const row = await this.access.payment(ctx, id);
    return row.executor_teacher_id ? row : fail(domainError('NOT_FOUND', 404));
  }
  private async due(tx: Tx, sub: Subscription) {
    const [row] = await tx.$queryRaw<
      { paid: string }[]
    >`SELECT t03_paid_at(${sub.id}::uuid,clock_timestamp())::text AS paid`;
    return new Decimal(sub.full_price).sub(row!.paid);
  }

  async register(ctx: CriticalContext, purchaseId: string, dto: RegisterReceiptDto) {
    const { tx } = ctx;
    const sub = await this.purchase(ctx, purchaseId, true);
    const teacherId = sub.executor_teacher_id!;
    const now = await at(tx);
    if (sub.valid_to && sub.valid_to <= now) return fail(domainError('PURCHASE_CLOSED', 409));
    const due = await this.due(tx, sub);
    if (due.lte(0)) return fail(domainError('PURCHASE_ALREADY_PAID', 409));
    const amount = money(dto.amount);
    if (dto.paidOn > schoolDay(now)) return fail(domainError('INVALID_RECEIVED_AT', 422));
    const noon = new Date(`${dto.paidOn}T12:00:00Z`);
    const enrollment = await tx.studentSubjectEnrollment.findUniqueOrThrow({
      where: { id: sub.enrollment_id },
      select: { student_id: true },
    });
    const payer = await tx.studentRepresentativeLink.findFirst({
      where: {
        student_id: enrollment.student_id,
        representative_id: dto.payerId,
        verification_status: 'VERIFIED',
        valid_from: { lte: now },
        OR: [{ valid_to: null }, { valid_to: { gt: now } }],
      },
      select: { representative_id: true },
    });
    if (!payer) return fail(domainError('PAYER_NOT_VERIFIED', 422));
    const { requisites } = await this.executors.verified(tx, teacherId, now);
    const documentId = await this.contracts.checkedFile(ctx, dto.documentId, 'RECEIPT');
    const reference = dto.bankOperationRef?.trim();
    if (reference !== undefined && reference.length < 3)
      return fail(domainError('INVALID_INPUT', 422));
    if (
      reference &&
      (await tx.paymentReceipt.findFirst({
        where: {
          executor_teacher_id: teacherId,
          bank_operation_ref: reference,
          rejected_at: null,
        },
        select: { id: true },
      }))
    )
      return fail(domainError('RECEIPT_DUPLICATE', 409));
    const earlier = await tx.paymentReceipt.findFirst({
      where: { student_id: enrollment.student_id, rejected_at: null },
      select: { id: true },
    });
    const row = await tx.paymentReceipt.create({
      data: {
        student_id: enrollment.student_id,
        amount,
        currency: sub.currency,
        registered_by_manager_id: await this.access.staff(ctx),
        registered_at: now,
        method: 'BANK_TRANSFER',
        purpose: earlier ? 'RENEWAL' : 'FIRST_PAYMENT',
        received_at: noon > now ? now : noon,
        executor_teacher_id: teacherId,
        requisites_id: requisites.id,
        payer_id: payer.representative_id,
        receipt_document_id: documentId,
        bank_operation_ref: reference ?? null,
        ...operation(ctx.operationId),
      },
    });
    await tx.paymentDistribution.create({
      data: {
        payment_id: row.id,
        subscription_id: sub.id,
        amount: Decimal.min(amount, due),
        currency: sub.currency,
        manager_prepared: true,
        ...operation(randomUUID()),
      },
    });
    await this.events.record(ctx, 'purchase.receipt-registered', 'PaymentReceipt', row.id);
    return this.receiptOne(tx, row.id);
  }

  async verify(ctx: CriticalContext, rawId: string) {
    const { tx } = ctx;
    const row = await this.receipt(ctx, rawId);
    if (row.verified_at) return fail(domainError('RECEIPT_ALREADY_VERIFIED', 409));
    if (row.rejected_at) return fail(domainError('RECEIPT_REJECTED', 409));
    if (
      await tx.receiptCase.findFirst({
        where: { receipt_id: row.id, resolved_at: null },
        select: { id: true },
      })
    )
      return fail(domainError('RECEIPT_HAS_QUESTION', 409));
    const staff = await this.access.staff(ctx);
    const now = await at(tx);
    const verified = await tx.paymentReceipt.update({
      where: { id: row.id },
      data: {
        verified_by_id: staff,
        verified_at: now,
        verification_operation_id: ctx.operationId,
      },
    });
    const proposed = await tx.paymentDistribution.findMany({
      where: { payment_id: row.id, approved_at: null },
      orderBy: { created_at: 'asc' },
    });
    for (const distribution of proposed) {
      const sub = await this.purchase(ctx, distribution.subscription_id, true);
      const due = await this.due(tx, sub);
      // Another transfer has paid for it meanwhile: the money stays on the receipt for the next purchase.
      if (due.lte(0)) continue;
      await this.count(ctx, verified, sub, Decimal.min(due, distribution.amount), distribution.id);
    }
    await this.events.record(ctx, 'purchase.receipt-verified', 'PaymentReceipt', row.id);
    unwrap(
      await this.notifications.enqueue(tx, {
        studentId: row.student_id!,
        templateCode: 'PAYMENT_CONFIRMED',
        variables: { paymentId: row.id, receiptOnly: 'true' },
        dedupeKey: `receipt-confirmed:${row.id}`,
        operationId: ctx.operationId,
        actorId: ctx.actor.accountId,
        requestId: ctx.requestId,
      }),
    );
    return this.receiptOne(tx, row.id);
  }

  /** What is left on a checked receipt goes only to lessons of the same teacher. */
  async allocate(ctx: CriticalContext, rawId: string, dto: AllocateReceiptDto) {
    const { tx } = ctx;
    const row = await this.receipt(ctx, rawId);
    if (!row.verified_at) return fail(domainError('RECEIPT_NOT_VERIFIED', 409));
    if (await tx.paymentRevocation.findUnique({ where: { receipt_id: row.id } }))
      return fail(domainError('RECEIPT_REVOKED', 409));
    const sub = await this.purchase(ctx, dto.purchaseId, true);
    if (sub.executor_teacher_id !== row.executor_teacher_id)
      return fail(domainError('RECEIPT_OTHER_TEACHER', 409));
    const amount = money(dto.amount);
    const used = await tx.paymentDistribution.aggregate({
      where: { payment_id: row.id, approved_at: { not: null } },
      _sum: { amount: true },
    });
    if (amount.gt(row.amount.sub(used._sum.amount ?? 0)))
      return fail(domainError('RECEIPT_REMAINDER_TOO_SMALL', 409));
    if (amount.gt(await this.due(tx, sub))) return fail(domainError('PURCHASE_ALREADY_PAID', 409));
    const known = await tx.paymentDistribution.findUnique({
      where: { payment_id_subscription_id: { payment_id: row.id, subscription_id: sub.id } },
    });
    if (known?.approved_at) return fail(domainError('RECEIPT_ALREADY_USED_HERE', 409));
    await this.count(ctx, row, sub, amount, known?.id);
    await this.events.record(ctx, 'purchase.receipt-allocated', 'PaymentReceipt', row.id);
    return this.receiptOne(tx, row.id);
  }

  private async count(
    ctx: CriticalContext,
    receipt: PaymentReceipt,
    sub: Subscription,
    amount: Prisma.Decimal,
    distributionId?: string,
  ) {
    const now = await at(ctx.tx);
    const approval = {
      amount,
      approved_by_staff_id: await this.access.staff(ctx),
      approved_at: now,
      approval_operation_id: randomUUID(),
    };
    const distribution = distributionId
      ? await ctx.tx.paymentDistribution.update({ where: { id: distributionId }, data: approval })
      : await ctx.tx.paymentDistribution.create({
          data: {
            payment_id: receipt.id,
            subscription_id: sub.id,
            currency: sub.currency,
            manager_prepared: true,
            ...approval,
            ...operation(randomUUID()),
          },
        });
    if (receipt.purpose === 'FIRST_PAYMENT')
      await this.events.record(
        ctx,
        'finance.lead-first-payment.allocated',
        'PaymentDistribution',
        distribution.id,
        { studentId: receipt.student_id!, purpose: 'FIRST_PAYMENT', paymentId: receipt.id },
      );
    await this.open(ctx, sub, distribution.id, receipt.received_at!);
  }

  /** Full price opens every lesson; half of it opens half of them, and only with the director's permission. */
  private async open(
    ctx: CriticalContext,
    sub: Subscription,
    distributionId: string,
    paidAt: Date,
  ) {
    const { tx } = ctx;
    const [facts] = await tx.$queryRaw<{ paid: string; opened: number; half: boolean }[]>`
      SELECT t03_paid_at(${sub.id}::uuid,clock_timestamp())::text AS paid,
        (coalesce((SELECT sum(quantity) FROM entitlement_grants WHERE subscription_id=${sub.id}::uuid),0)
          -(SELECT count(*) FROM paid_rights r JOIN entitlement_adjustments a ON a.id=r.retired_by_adjustment_id
            WHERE r.subscription_id=${sub.id}::uuid AND a.revocation_id IS NOT NULL))::int AS opened,
        EXISTS(SELECT 1 FROM half_payment_approvals WHERE subscription_id=${sub.id}::uuid) AS half`;
    const paid = new Decimal(facts!.paid);
    const allowed = paid.gte(sub.full_price)
      ? sub.lesson_count
      : facts!.half && paid.mul(2).gte(sub.full_price)
        ? Math.floor(sub.lesson_count / 2)
        : 0;
    const quantity = allowed - facts!.opened;
    if (quantity <= 0) return;
    const grant = await tx.entitlementGrant.create({
      data: {
        subscription_id: sub.id,
        payment_distribution_id: distributionId,
        quantity,
        basis: 'CONFIRMED_PAYMENT',
        granted_at: await at(tx),
        authorized_by_id: await this.access.staff(ctx),
        ...operation(randomUUID()),
      },
    });
    await this.events.record(ctx, 'finance.manager-rights.issued', 'EntitlementGrant', grant.id, {
      distributionId,
    });
    await this.subscriptions.attachPurchase(
      ctx,
      {
        accountId: ctx.actor.accountId,
        managerId: await this.access.staff(ctx),
        requestId: ctx.requestId,
      },
      { sub, distributionId, paidAt },
    );
  }

  // ---- half payment ----

  async approveHalf(ctx: CriticalContext, rawId: string, dto: ApproveHalfDto) {
    const { tx } = ctx;
    const sub = await this.purchase(ctx, rawId, true);
    const director = await this.access.staff(ctx, true);
    const now = await at(tx);
    if (await tx.halfPaymentApproval.findUnique({ where: { subscription_id: sub.id } }))
      return fail(domainError('HALF_ALREADY_APPROVED', 409));
    const due = await this.due(tx, sub);
    if (due.lte(0)) return fail(domainError('PURCHASE_ALREADY_PAID', 409));
    if (due.mul(2).gt(sub.full_price)) return fail(domainError('HALF_NOT_PAID', 409));
    if (sub.lesson_count < 2) return fail(domainError('HALF_NOT_POSSIBLE', 409));
    if (dto.restDueOn < schoolDay(now)) return fail(domainError('REST_DATE_INVALID', 422));
    await tx.halfPaymentApproval.create({
      data: {
        subscription_id: sub.id,
        rest_due_on: new Date(dto.restDueOn),
        reason: dto.reason.trim(),
        approved_by_id: director,
        approved_at: now,
        ...operation(ctx.operationId),
      },
    });
    const latest = await tx.paymentDistribution.findFirstOrThrow({
      where: {
        subscription_id: sub.id,
        approved_at: { not: null },
        payment_ref: { payment_revocation_receipt: null },
      },
      orderBy: { approved_at: 'desc' },
      include: { payment_ref: { select: { received_at: true } } },
    });
    await this.open(ctx, sub, latest.id, latest.payment_ref.received_at!);
    await this.events.record(ctx, 'purchase.half-approved', 'Subscription', sub.id);
    return this.one(tx, sub.id);
  }
  async moveRest(ctx: CriticalContext, rawId: string, restDueOn: string) {
    const sub = await this.purchase(ctx, rawId, true);
    const half = await ctx.tx.halfPaymentApproval.findUnique({
      where: { subscription_id: sub.id },
    });
    if (!half) return fail(domainError('NOT_FOUND', 404));
    if (restDueOn < schoolDay(await at(ctx.tx))) return fail(domainError('REST_DATE_INVALID', 422));
    const from = half.rest_due_on.toISOString().slice(0, 10);
    if (from === restDueOn) return fail(domainError('NO_CHANGES', 422));
    await ctx.tx.halfPaymentApproval.update({
      where: { subscription_id: sub.id },
      data: { rest_due_on: new Date(restDueOn) },
    });
    await this.events.record(ctx, 'purchase.rest-date-moved', 'Subscription', sub.id, {
      from,
      to: restDueOn,
    });
    return this.one(ctx.tx, sub.id);
  }

  // ---- questions and money that went back ----

  async ask(ctx: CriticalContext, rawId: string, dto: OpenQuestionDto) {
    const row = await this.receipt(ctx, rawId);
    if (row.rejected_at) return fail(domainError('RECEIPT_REJECTED', 409));
    if (
      await ctx.tx.receiptCase.findFirst({
        where: { receipt_id: row.id, resolved_at: null },
        select: { id: true },
      })
    )
      return fail(domainError('RECEIPT_HAS_QUESTION', 409));
    const created = await ctx.tx.receiptCase.create({
      data: {
        receipt_id: row.id,
        kind: dto.kind,
        note: dto.note.trim(),
        opened_by_id: await this.access.staff(ctx),
        opened_at: await at(ctx.tx),
        // Once the lessons are open only the director may take the money out of the count.
        director_required: dto.kind === 'FAKE' || dto.kind === 'DISPUTE' || !!row.verified_at,
        ...operation(ctx.operationId),
      },
    });
    await this.events.record(ctx, 'purchase.receipt-questioned', 'PaymentReceipt', row.id, {
      caseId: created.id,
    });
    return this.receiptOne(ctx.tx, row.id);
  }
  private async question(ctx: CriticalContext, receiptId: string) {
    return (
      (await ctx.tx.receiptCase.findFirst({
        where: { receipt_id: receiptId, resolved_at: null },
      })) ?? fail(domainError('RECEIPT_QUESTION_CLOSED', 409))
    );
  }
  async escalate(ctx: CriticalContext, rawId: string) {
    const row = await this.receipt(ctx, rawId);
    const open = await this.question(ctx, row.id);
    if (open.director_required) return fail(domainError('NO_CHANGES', 422));
    await ctx.tx.receiptCase.update({ where: { id: open.id }, data: { director_required: true } });
    await this.events.record(ctx, 'purchase.receipt-escalated', 'PaymentReceipt', row.id, {
      caseId: open.id,
    });
    return this.receiptOne(ctx.tx, row.id);
  }
  async answer(ctx: CriticalContext, rawId: string, dto: ResolveQuestionDto) {
    const row = await this.receipt(ctx, rawId);
    const open = await this.question(ctx, row.id);
    const staff = await this.access.staff(ctx);
    if (open.director_required && !ctx.actor.roles.includes('DIRECTOR'))
      return fail(domainError('DIRECTOR_DECISION_REQUIRED', 403));
    // Counted money leaves only through a revocation, which also closes the lessons.
    if (dto.result === 'REJECTED' && row.verified_at)
      return fail(domainError('RECEIPT_REVOCATION_REQUIRED', 409));
    const now = await at(ctx.tx);
    await ctx.tx.receiptCase.update({
      where: { id: open.id },
      data: { resolved_by_id: staff, resolved_at: now, resolution: dto.note.trim() },
    });
    if (dto.result === 'REJECTED')
      await ctx.tx.paymentReceipt.update({
        where: { id: row.id },
        data: {
          rejected_at: now,
          rejection_reason: dto.note.trim(),
          rejected_by_staff_id: staff,
        },
      });
    await this.events.record(ctx, 'purchase.receipt-answered', 'PaymentReceipt', row.id, {
      caseId: open.id,
      result: dto.result,
    });
    return this.receiptOne(ctx.tx, row.id);
  }

  /**
   * The money never came or went back. Lessons nobody used are closed, used ones keep their history and
   * commission. No fine, no debt and no freed slot appear by themselves: the manager gets a task.
   */
  async revoke(ctx: CriticalContext, rawId: string, reason: string) {
    const { tx } = ctx;
    const director = await this.access.staff(ctx, true);
    const row = await this.receipt(ctx, rawId);
    if (!row.verified_at) return fail(domainError('RECEIPT_NOT_VERIFIED', 409));
    if (await tx.paymentRevocation.findUnique({ where: { receipt_id: row.id } }))
      return fail(domainError('RECEIPT_REVOKED', 409));
    const now = await at(tx);
    const paidFor = await tx.paymentDistribution.findMany({
      where: { payment_id: row.id, approved_at: { not: null } },
      orderBy: { subscription_id: 'asc' },
    });
    const plan: { grantId: string; quantity: number }[] = [];
    let used = 0;
    for (const distribution of paidFor) {
      const sub = await this.purchase(ctx, distribution.subscription_id, true);
      const paid = new Decimal(sub.full_price)
        .sub(await this.due(tx, sub))
        .sub(distribution.amount);
      const half = await tx.halfPaymentApproval.findUnique({ where: { subscription_id: sub.id } });
      const allowed = paid.gte(sub.full_price)
        ? sub.lesson_count
        : half && paid.mul(2).gte(sub.full_price)
          ? Math.floor(sub.lesson_count / 2)
          : 0;
      const rights = await tx.paidRight.findMany({
        where: { subscription_id: sub.id, retired_by_adjustment_id: null },
        include: { entitlement_consumption_paid_right: { where: { cancelled_at: null } } },
        orderBy: { number: 'desc' },
      });
      const free = rights.filter((r) => !r.entitlement_consumption_paid_right.length);
      const spent = rights.length - free.length;
      used += Math.max(0, spent - allowed);
      for (const right of free.slice(0, Math.max(0, rights.length - Math.max(allowed, spent)))) {
        const line = plan.find((p) => p.grantId === right.grant_id);
        if (line) line.quantity++;
        else plan.push({ grantId: right.grant_id, quantity: 1 });
      }
    }
    const text = reason.trim();
    const revocation = await tx.paymentRevocation.create({
      data: {
        receipt_id: row.id,
        reason: text,
        retired_rights: plan.reduce((sum, p) => sum + p.quantity, 0),
        used_rights: used,
        decided_by_id: director,
        revoked_at: now,
        ...operation(ctx.operationId),
      },
    });
    for (const line of plan)
      await this.entitlements.retire(
        { ...ctx, operationId: randomUUID() },
        line.grantId,
        line.quantity,
        text,
        revocation.id,
      );
    const open = await tx.receiptCase.findFirst({
      where: { receipt_id: row.id, resolved_at: null },
    });
    if (open)
      await tx.receiptCase.update({
        where: { id: open.id },
        data: { resolved_by_id: director, resolved_at: now, resolution: text },
      });
    const event = await this.events.record(
      ctx,
      'purchase.receipt-revoked',
      'PaymentReceipt',
      row.id,
    );
    const manager = await tx.assignedManager.findFirst({
      where: { student_id: row.student_id, ended_at: null },
      select: { manager_id: true },
    });
    await tx.crmTask.create({
      data: {
        student_id: row.student_id,
        assigned_manager_id: manager?.manager_id ?? null,
        type: 'PAYMENT_FOLLOW_UP',
        title: 'Оплата отозвана: связаться с семьёй и проверить назначенные уроки',
        due_at: now,
        source_event_id: event.id,
        idempotency_key: `receipt-revoked:${row.id}`,
      },
    });
    return this.receiptOne(tx, row.id);
  }
}
