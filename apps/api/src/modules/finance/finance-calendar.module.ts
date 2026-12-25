import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Module } from '@nestjs/common';
import type { Prisma } from '@online-school/db';
import { ok } from '@online-school/shared';
import type { Result } from '@online-school/shared';
import type { DomainError } from '../../core/errors/domain-error.js';
import {
  TransactionModule,
  TransactionService,
} from '../../core/transaction/transaction.service.js';
import { FinanceInfrastructureModule } from './finance-infrastructure.module.js';
import { at } from './finance-common.js';
import { openSchoolMonth, schoolMonth } from './school-month.js';
import { TeacherRateService } from './teacher-rate.service.js';

/** Only what the job needs; the worker compiles without the types of the finance services. */
interface MonthPoints {
  monthPoints(tx: Prisma.TransactionClient, teacherId: string, time: Date): Promise<unknown>;
}

/** The month opens before it starts, points are counted on the 1st, forgotten second halves are recalled. */
@Injectable()
export class FinanceCalendar {
  constructor(
    private readonly transactions: TransactionService,
    @Inject(TeacherRateService) private readonly rates: MonthPoints,
  ) {}
  async processDue(): Promise<Result<number, DomainError>> {
    const months = await this.transactions.runCritical(async (tx) => {
      const now = await at(tx);
      const opened = [
        await openSchoolMonth(tx, now),
        await openSchoolMonth(tx, schoolMonth(now, 1).from),
      ];
      return opened.filter(Boolean).length;
    });
    if (!months.ok) return months;
    let done = months.value;
    for (let i = 0; i < 20; i++) {
      const counted = await this.transactions.runCritical(async (tx) => {
        const now = await at(tx),
          month = schoolMonth(now);
        const [teacher] = await tx.$queryRaw<{ id: string }[]>`
          SELECT t.id FROM teacher_accounts t WHERE t.deactivated_at IS NULL
            AND EXISTS(SELECT 1 FROM teacher_engagements e WHERE e.teacher_id=t.id AND e.starts_at<=${now} AND (e.ends_at IS NULL OR e.ends_at>${now}))
            AND NOT EXISTS(SELECT 1 FROM teacher_month_points p WHERE p.teacher_id=t.id AND p.month=${month.key + '-01'}::date)
          ORDER BY t.id LIMIT 1`;
        if (!teacher) return false;
        await this.rates.monthPoints(tx, teacher.id, now);
        return true;
      });
      if (!counted.ok) return counted;
      if (!counted.value) break;
      done++;
    }
    const recalled = await this.transactions.runCritical(async (tx) => {
      const rows = await tx.$queryRaw<
        { id: string; due: string; student_id: string; manager_id: string | null }[]
      >`
        SELECT h.subscription_id AS id,h.rest_due_on::text AS due,e.student_id,
          (SELECT m.manager_id FROM assigned_managers m WHERE m.student_id=e.student_id AND m.ended_at IS NULL LIMIT 1) AS manager_id
        FROM half_payment_approvals h JOIN subscriptions s ON s.id=h.subscription_id JOIN student_subject_enrollments e ON e.id=s.enrollment_id
        WHERE h.rest_due_on<=(clock_timestamp() AT TIME ZONE 'Europe/Chisinau')::date AND t03_paid_at(s.id,clock_timestamp())<s.full_price
          AND NOT EXISTS(SELECT 1 FROM crm_tasks t WHERE t.idempotency_key='half-rest:'||h.subscription_id||':'||h.rest_due_on)
        ORDER BY h.rest_due_on LIMIT 50`;
      if (rows.length)
        await tx.crmTask.createMany({
          skipDuplicates: true,
          data: rows.map((r) => ({
            id: randomUUID(),
            student_id: r.student_id,
            assigned_manager_id: r.manager_id,
            type: 'PAYMENT_FOLLOW_UP' as const,
            title: 'Подошёл срок второй половины оплаты: связаться с семьёй',
            due_at: new Date(),
            idempotency_key: `half-rest:${r.id}:${r.due}`,
          })),
        });
      return rows.length;
    });
    return recalled.ok ? ok(done + recalled.value) : recalled;
  }
  async enabled(): Promise<Result<number, DomainError>> {
    return process.env.DATABASE_URL ? this.processDue() : ok(0);
  }
}
@Module({
  imports: [TransactionModule, FinanceInfrastructureModule],
  providers: [FinanceCalendar],
  exports: [FinanceCalendar],
})
export class FinanceCalendarModule {}
