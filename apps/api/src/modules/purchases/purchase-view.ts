import { Prisma } from '@online-school/db';
import type {
  FamilyReceiptDto,
  PURCHASE_STATES,
  PurchaseDto,
  RECEIPT_STATES,
} from './purchases.dto.js';

export const receiptInclude = {
  student_contact: { select: { id: true, full_name: true } },
  executor_teacher: { select: { id: true, full_name: true } },
  payer: { select: { id: true, full_name: true } },
  requisites: { select: { beneficiary_name: true, account_number: true } },
  registered_by_manager_ref: { select: { full_name: true } },
  verified_by: { select: { full_name: true } },
  t03_paymentdistribution_payment_id: {
    include: {
      subscription_ref: { select: { sale_condition_ref: { select: { code: true } } } },
    },
    orderBy: { created_at: 'asc' },
  },
  receipt_case_receipt: {
    include: { opened_by: { select: { full_name: true } } },
    orderBy: { opened_at: 'desc' },
  },
  payment_revocation_receipt: true,
} satisfies Prisma.PaymentReceiptInclude;
export type ReceiptRow = Prisma.PaymentReceiptGetPayload<{ include: typeof receiptInclude }>;

export const purchaseInclude = {
  enrollment_ref: {
    select: {
      id: true,
      student_ref: { select: { id: true, full_name: true } },
      subject_ref: { select: { id: true, name: true } },
    },
  },
  executor_teacher: {
    select: {
      id: true,
      full_name: true,
    },
  },
  sale_condition_ref: { select: { code: true } },
  half_payment_approval_subscription: true,
  paid_right_subscription: {
    select: {
      expires_at: true,
      retired_by_adjustment_id: true,
      entitlement_consumption_paid_right: {
        where: { cancelled_at: null },
        select: { id: true },
      },
    },
  },
  t03_paymentdistribution_subscription_id: {
    include: { payment_ref: { include: receiptInclude } },
    orderBy: { created_at: 'desc' },
  },
} satisfies Prisma.SubscriptionInclude;
export type PurchaseRow = Prisma.SubscriptionGetPayload<{ include: typeof purchaseInclude }>;
type Requisites = { beneficiary_name: string; account_number: string; bank_name: string };

const zero = new Prisma.Decimal(0);
const iso = (value: Date | null | undefined) => value?.toISOString() ?? null;
const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Chisinau' });
export const schoolDay = (value: Date) => day.format(value);
const named = (row: { id: string; full_name: string } | null) => ({
  id: row?.id ?? '',
  name: row?.full_name ?? '',
});

export function receiptState(row: ReceiptRow): (typeof RECEIPT_STATES)[number] {
  if (row.payment_revocation_receipt) return 'REVOKED';
  if (row.verified_at) return 'VERIFIED';
  if (row.rejected_at) return 'REJECTED';
  return row.receipt_case_receipt.some((c) => !c.resolved_at) ? 'QUESTION' : 'CHECKING';
}
export function receiptView(row: ReceiptRow, similar: number): FamilyReceiptDto {
  const state = receiptState(row);
  const counted = state === 'VERIFIED';
  const used = row.t03_paymentdistribution_payment_id
    .filter((d) => d.approved_at)
    .reduce((sum, d) => sum.add(d.amount), zero);
  return {
    id: row.id,
    state,
    student: named(row.student_contact),
    teacher: named(row.executor_teacher),
    payer: named(row.payer),
    amount: row.amount.toFixed(2),
    currency: row.currency,
    paidOn: schoolDay(row.received_at!),
    bankOperationRef: row.bank_operation_ref,
    beneficiaryName: row.requisites?.beneficiary_name ?? '',
    accountEnd: row.requisites?.account_number.slice(-4) ?? '',
    registeredBy: row.registered_by_manager_ref.full_name,
    registeredAt: row.registered_at.toISOString(),
    verifiedBy: row.verified_by?.full_name ?? null,
    verifiedAt: iso(row.verified_at),
    rejectionReason: row.rejection_reason,
    allocations: row.t03_paymentdistribution_payment_id.map((d) => ({
      purchaseId: d.subscription_id,
      planCode: d.subscription_ref.sale_condition_ref.code,
      amount: d.amount.toFixed(2),
      counted: counted && !!d.approved_at,
    })),
    unallocated: (counted ? row.amount.sub(used) : zero).toFixed(2),
    questions: row.receipt_case_receipt.map((c) => ({
      id: c.id,
      kind: c.kind as FamilyReceiptDto['questions'][number]['kind'],
      note: c.note,
      openedBy: c.opened_by.full_name,
      openedAt: c.opened_at.toISOString(),
      directorRequired: c.director_required,
      resolvedAt: iso(c.resolved_at),
      resolution: c.resolution,
    })),
    revocation: row.payment_revocation_receipt
      ? {
          reason: row.payment_revocation_receipt.reason,
          revokedAt: row.payment_revocation_receipt.revoked_at.toISOString(),
          retiredLessons: row.payment_revocation_receipt.retired_rights,
          usedLessons: row.payment_revocation_receipt.used_rights,
        }
      : null,
    similar,
  };
}

export function purchaseView(
  row: PurchaseRow,
  requisites: Requisites | null,
  similar: ReadonlyMap<string, number>,
  now: Date,
): PurchaseDto {
  const receipts = row.t03_paymentdistribution_subscription_id;
  const paid = receipts
    .filter((d) => d.approved_at && receiptState(d.payment_ref) === 'VERIFIED')
    .reduce((sum, d) => sum.add(d.amount), zero);
  const rights = row.paid_right_subscription.filter((r) => !r.retired_by_adjustment_id);
  const unused = rights.filter(
    (r) => !r.entitlement_consumption_paid_right.length && r.expires_at > now,
  );
  const half = row.half_payment_approval_subscription;
  const restDueOn = half?.rest_due_on.toISOString().slice(0, 10);
  const due = Prisma.Decimal.max(row.full_price.sub(paid), 0);
  const state: (typeof PURCHASE_STATES)[number] = due.isZero()
    ? 'PAID'
    : row.valid_to && row.valid_to <= now && !rights.length
      ? 'CLOSED'
      : rights.length && half
        ? 'HALF_OPEN'
        : receipts.some((d) => ['CHECKING', 'QUESTION'].includes(receiptState(d.payment_ref)))
          ? 'CHECKING'
          : paid.gt(0)
            ? 'PARTLY_PAID'
            : 'AWAITING_PAYMENT';
  return {
    id: row.id,
    state,
    student: named(row.enrollment_ref.student_ref),
    subject: { id: row.enrollment_ref.subject_ref.id, name: row.enrollment_ref.subject_ref.name },
    teacher: named(row.executor_teacher),
    enrollmentId: row.enrollment_ref.id,
    contractId: row.contract_id!,
    planCode: row.sale_condition_ref.code,
    lessons: row.lesson_count,
    listLessonPrice: row.list_unit_price!.toFixed(2),
    lessonPrice: row.original_paid_unit_price.toFixed(2),
    price: row.full_price.toFixed(2),
    currency: row.currency,
    createdAt: row.created_at.toISOString(),
    paid: paid.toFixed(2),
    due: due.toFixed(2),
    opened: rights.length,
    remaining: unused.length,
    expiresAt: iso(
      unused.reduce<Date | null>(
        (first, r) => (!first || r.expires_at < first ? r.expires_at : first),
        null,
      ),
    ),
    requisites: requisites && {
      beneficiaryName: requisites.beneficiary_name,
      accountNumber: requisites.account_number,
      bankName: requisites.bank_name,
    },
    half: half
      ? {
          restDueOn: restDueOn!,
          reason: half.reason,
          approvedAt: half.approved_at.toISOString(),
          overdue: due.gt(0) && restDueOn! < schoolDay(now),
        }
      : null,
    receipts: receipts.map((d) => receiptView(d.payment_ref, similar.get(d.payment_id) ?? 0)),
  };
}
