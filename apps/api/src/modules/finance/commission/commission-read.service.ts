import { Injectable } from '@nestjs/common';
import type { Prisma, TeacherMonthPoints } from '@online-school/db';
import { ok } from '@online-school/shared';
import { domainError, fail, unwrap } from '../../../core/errors/domain-error.js';
import { TransactionService } from '../../../core/transaction/transaction.service.js';
import { schoolMonth } from '../school-month.js';
import { shareOf } from '../teacher-rate.service.js';
import type { CommissionLineDto, CommissionMonthDto, MonthPointsDto } from './commission.dto.js';

const LINES = 500;
export const pointsView = (row: TeacherMonthPoints): MonthPointsDto => ({
  version: row.version,
  eligibleMonths: row.eligible_months,
  activeStudents: row.active_students,
  tenurePoints: row.tenure_points,
  studentPoints: row.student_points,
  points: row.tenure_points + row.student_points,
  share: shareOf(row.tenure_points + row.student_points).toFixed(2),
  reason: row.reason,
  calculatedAt: row.calculated_at.toISOString(),
});
const include = {
  paid_right: { select: { number: true } },
  lesson_occurrence: {
    select: {
      scheduled_at: true,
      enrollment_ref: {
        select: {
          student_ref: { select: { full_name: true } },
          subject_ref: { select: { name: true } },
        },
      },
    },
  },
  commission_adjustment_charge: { orderBy: { effective_at: 'asc' } },
} satisfies Prisma.CommissionChargeInclude;
type Row = Prisma.CommissionChargeGetPayload<{ include: typeof include }>;

const line = (row: Row): CommissionLineDto => ({
  id: row.id,
  chargedAt: row.charged_at.toISOString(),
  lessonAt: row.lesson_occurrence.scheduled_at.toISOString(),
  studentName: row.lesson_occurrence.enrollment_ref.student_ref.full_name,
  subjectName: row.lesson_occurrence.enrollment_ref.subject_ref.name,
  reason: row.reason as CommissionLineDto['reason'],
  rightNumber: row.paid_right.number,
  price: row.price.toFixed(2),
  points: row.points,
  shareBasis: row.share_basis,
  share: row.share.toFixed(2),
  charged: row.amount.toFixed(2),
  amount: row.commission_adjustment_charge
    .reduce((sum, a) => sum.add(a.delta), row.amount)
    .toFixed(2),
  currency: row.currency,
  reversed: row.reversed_by_id !== null,
  corrections: row.commission_adjustment_charge.map((a) => ({
    delta: a.delta.toFixed(2),
    reason: a.reason,
    at: a.effective_at.toISOString(),
  })),
});

@Injectable()
export class CommissionReadService {
  constructor(private readonly transactions: TransactionService) {}

  /** What one teacher owes for a month: every line can be traced to a lesson and a paid right. */
  month(teacherId: string, key?: string): Promise<CommissionMonthDto> {
    return this.transactions
      .runReadOnly(async (tx) => ok(await this.view(tx, teacherId, key)))
      .then(unwrap);
  }
  async view(
    tx: Prisma.TransactionClient,
    teacherId: string,
    key?: string,
  ): Promise<CommissionMonthDto> {
    const month = schoolMonth(key ? new Date(`${key}-15T12:00:00Z`) : new Date());
    const teacher = await tx.teacherAccount.findUnique({
      where: { id: teacherId },
      select: { full_name: true },
    });
    if (!teacher) return fail(domainError('NOT_FOUND', 404));
    const range = { gte: month.from, lt: month.to };
    const where = { teacher_id: teacherId, charged_at: range };
    const rows = await tx.commissionCharge.findMany({
      where,
      include,
      orderBy: [{ charged_at: 'desc' }, { id: 'asc' }],
      take: LINES + 1,
    });
    const sums = await tx.commissionCharge.aggregate({
      where,
      _sum: { amount: true, price: true },
    });
    const changed = await tx.commissionAdjustment.aggregate({
      where: { effective_at: range, charge: { teacher_id: teacherId } },
      _sum: { delta: true },
    });
    const points = await tx.teacherMonthPoints.findFirst({
      where: { teacher_id: teacherId, month: new Date(`${month.key}-01`) },
      orderBy: { version: 'desc' },
    });
    const charged = sums._sum.amount,
      corrected = changed._sum.delta;
    const total = charged ? charged.add(corrected ?? 0) : corrected;
    return {
      month: month.key,
      teacherName: teacher.full_name,
      points: points && pointsView(points),
      price: sums._sum.price?.toFixed(2) ?? '0.00',
      charged: charged?.toFixed(2) ?? '0.00',
      corrected: corrected?.toFixed(2) ?? '0.00',
      total: total?.toFixed(2) ?? '0.00',
      lines: rows.slice(0, LINES).map(line),
      truncated: rows.length > LINES,
    };
  }
}
