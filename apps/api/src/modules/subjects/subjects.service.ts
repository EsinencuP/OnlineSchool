import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Prisma, StudentSubjectEnrollment } from '@online-school/db';
import type { AccountContext, CriticalContext } from '../../core/http.js';
import { DatabaseService } from '../../core/database/database.module.js';
import { domainError, fail, unwrap } from '../../core/errors/domain-error.js';
import { PolicyService } from '../../core/policy/policy.service.js';
import { at } from '../finance/finance-common.js';
import { localDay, schoolMidnight } from '../finance/manager-subscriptions/time.js';
import { string, uuid } from '../identity/input.js';
import { ManagerScheduleWorkflow } from '../schedule/manager/workflow.service.js';
import { ScheduleAccess } from '../schedule/schedule-access.service.js';
import { ScheduleEvents } from '../schedule/schedule-events.service.js';
import type {
  FinishSubjectDto,
  PauseSubjectDto,
  PupilSubjectDto,
  PupilSubjectListDto,
  ReturnSubjectDto,
} from './subjects.dto.js';

type Kind = 'PAUSED' | 'FINISHED' | 'RETURNED';
const ZONE = () => process.env.SCHOOL_TIMEZONE ?? 'Europe/Chisinau';

/** Pause, finish and return of one subject. The record itself stays, so skills, reports and paid lessons do too. */
@Injectable()
export class SubjectsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly policy: PolicyService,
    private readonly access: ScheduleAccess,
    private readonly events: ScheduleEvents,
    private readonly schedule: ManagerScheduleWorkflow,
  ) {}

  async list(actor: AccountContext, studentId: string): Promise<PupilSubjectListDto> {
    unwrap(await this.policy.canAccessStudent(actor, uuid(studentId), this.db.client));
    return { items: await this.views(this.db.client, { student_id: studentId }) };
  }

  async pause(
    ctx: CriticalContext,
    rawId: string,
    input: PauseSubjectDto,
  ): Promise<PupilSubjectDto> {
    const { subject, now, staff } = await this.open(ctx, rawId);
    const { id } = subject;
    if (subject.status !== 'ACTIVE') return fail(domainError('SUBJECT_NOT_ACTIVE', 409));
    if (input.returnOn && input.returnOn <= localDay(now, ZONE()))
      return fail(domainError('RETURN_DATE_INVALID', 422));
    const reason = string(input.reason, 5, 500);
    const cancelled = await this.clearLessons(ctx, subject, now, reason, input.cancelLessons);
    await ctx.tx.studentSubjectEnrollment.update({ where: { id }, data: { status: 'PAUSED' } });
    await this.record(ctx, subject, 'PAUSED', now, staff, reason, {
      return_on: input.returnOn ? new Date(input.returnOn) : null,
      cancelled_lessons: cancelled,
    });
    if (input.returnOn)
      await this.events.task(
        ctx,
        subject.student_id,
        id,
        `subject-return:${ctx.operationId}`,
        'Пауза предмета заканчивается: согласовать с семьёй возвращение',
        schoolMidnight(input.returnOn, ZONE()),
      );
    return this.view(ctx.tx, id);
  }

  async finish(
    ctx: CriticalContext,
    rawId: string,
    input: FinishSubjectDto,
  ): Promise<PupilSubjectDto> {
    const { subject, now, staff } = await this.open(ctx, rawId);
    const { id } = subject;
    if (subject.status === 'ENDED') return fail(domainError('SUBJECT_ALREADY_FINISHED', 409));
    if (await ctx.tx.groupMembership.findFirst({ where: { enrollment_id: id, left_at: null } }))
      return fail(domainError('SUBJECT_IN_GROUP', 409));
    const unpaid = await ctx.tx.subscription.findFirst({
      where: {
        enrollment_id: id,
        executor_teacher_id: { not: null },
        OR: [{ valid_to: null }, { valid_to: { gt: now } }],
        t03_paymentdistribution_subscription_id: { none: { approved_at: { not: null } } },
      },
      select: { id: true },
    });
    if (unpaid) return fail(domainError('SUBJECT_HAS_OPEN_PURCHASE', 409));
    const remaining = await this.remaining(ctx.tx, id, now);
    if (remaining && !input.remainder)
      return fail({
        ...domainError('SUBJECT_HAS_PAID_LESSONS', 409),
        details: { remainingLessons: remaining },
      });
    const reason = string(input.reason, 5, 500);
    const cancelled = await this.clearLessons(ctx, subject, now, reason, input.cancelLessons);
    await ctx.tx.teachingAssignment.updateMany({
      where: {
        enrollment_id: id,
        valid_from: { lt: now },
        OR: [{ valid_to: null }, { valid_to: { gt: now } }],
      },
      data: { valid_to: now },
    });
    // An assignment that has not begun must not come alive later; its period can only be made empty.
    await ctx.tx
      .$executeRaw`UPDATE teaching_assignments SET valid_to=valid_from+interval '1 millisecond',updated_at=${now}
      WHERE enrollment_id=${id}::uuid AND valid_from>=${now}`;
    await ctx.tx.studentSubjectEnrollment.update({
      where: { id },
      data: { status: 'ENDED', valid_to: now },
    });
    const remainder = remaining ? input.remainder! : null;
    await this.record(ctx, subject, 'FINISHED', now, staff, reason, {
      remainder,
      remaining_lessons: remaining,
      cancelled_lessons: cancelled,
    });
    if (remainder === 'REFUND')
      await this.events.task(
        ctx,
        subject.student_id,
        id,
        `subject-refund:${ctx.operationId}`,
        `Предмет завершён, осталось оплаченных занятий: ${remaining}. Подготовить возврат`,
      );
    return this.view(ctx.tx, id);
  }

  async comeBack(
    ctx: CriticalContext,
    rawId: string,
    input: ReturnSubjectDto,
  ): Promise<PupilSubjectDto> {
    const { subject, now, staff } = await this.open(ctx, rawId);
    const { id } = subject;
    if (subject.status === 'ACTIVE') return fail(domainError('SUBJECT_ALREADY_ACTIVE', 409));
    const pupil = await ctx.tx.student.findUnique({ where: { id: subject.student_id } });
    if (pupil?.archived_at) return fail(domainError('PUPIL_ARCHIVED', 409));
    const catalog = await ctx.tx.subject.findUniqueOrThrow({ where: { id: subject.subject_id } });
    if (catalog.archived_at) return fail(domainError('SUBJECT_INACTIVE', 422));
    const twin = await ctx.tx.studentSubjectEnrollment.findFirst({
      where: {
        id: { not: id },
        student_id: subject.student_id,
        subject_id: subject.subject_id,
        valid_to: null,
      },
      select: { id: true },
    });
    if (twin) return fail(domainError('SUBJECT_ALREADY_ACTIVE', 409));
    await ctx.tx.studentSubjectEnrollment.update({
      where: { id },
      data: { status: 'ACTIVE', valid_to: null },
    });
    await this.record(ctx, subject, 'RETURNED', now, staff, string(input.reason, 5, 500), {});
    // A finished subject has no teacher any more.
    const teacher = await ctx.tx.teachingAssignment.findFirst({
      where: {
        enrollment_id: id,
        valid_from: { lte: now },
        OR: [{ valid_to: null }, { valid_to: { gt: now } }],
      },
      select: { id: true },
    });
    if (!teacher)
      await this.events.task(
        ctx,
        subject.student_id,
        id,
        `subject-teacher:${ctx.operationId}`,
        'Предмет возобновлён: назначить преподавателя',
      );
    return this.view(ctx.tx, id);
  }

  private async open(ctx: CriticalContext, id: string) {
    const staff = await this.access.staff(ctx);
    await ctx.tx
      .$queryRaw`SELECT id FROM student_subject_enrollments WHERE id=${uuid(id)}::uuid FOR UPDATE`;
    const subject = await this.access.enrollment(ctx, id);
    return { subject, now: await at(ctx.tx), staff };
  }

  /** Booked lessons go only with an explicit consent, never charged; a lesson that is on right now blocks the change. */
  private async clearLessons(
    ctx: CriticalContext,
    subject: StudentSubjectEnrollment,
    now: Date,
    reason: string,
    agreed?: boolean,
  ): Promise<number> {
    const booked = await ctx.tx.lessonOccurrence.findMany({
      where: {
        enrollment_id: subject.id,
        status: { in: ['SCHEDULED', 'STAR_PENDING'] },
        scheduled_end_at: { gt: now },
      },
      orderBy: { id: 'asc' },
      select: { id: true, scheduled_at: true },
    });
    if (booked.some((lesson) => lesson.scheduled_at <= now))
      return fail(domainError('SUBJECT_LESSON_IN_PROGRESS', 409));
    if (booked.length && !agreed)
      return fail({
        ...domainError('SUBJECT_HAS_LESSONS', 409),
        details: { lessonIds: booked.map((lesson) => lesson.id) },
      });
    for (const lesson of booked)
      unwrap(
        await this.schedule.cancel(
          ctx,
          subject.student_id,
          lesson.id,
          { reason, chargeable: false, initiator: 'ACADEMY' },
          true,
        ),
      );
    return booked.length;
  }

  private async record(
    ctx: CriticalContext,
    subject: StudentSubjectEnrollment,
    kind: Kind,
    now: Date,
    staff: string,
    reason: string,
    extra: Partial<Prisma.SubjectEventUncheckedCreateInput>,
  ) {
    await ctx.tx.subjectEvent.create({
      data: {
        id: randomUUID(),
        enrollment_id: subject.id,
        kind,
        reason,
        remaining_lessons:
          extra.remaining_lessons ?? (await this.remaining(ctx.tx, subject.id, now)),
        cancelled_lessons: 0,
        author_id: staff,
        effective_at: now,
        source_operation_id: ctx.operationId,
        ...extra,
      },
    });
  }

  private async remaining(tx: Prisma.TransactionClient, id: string, now: Date): Promise<number> {
    return (await this.remainders(tx, [id], now)).get(id) ?? 0;
  }

  private async remainders(tx: Prisma.TransactionClient, ids: string[], now: Date) {
    const rows = await tx.$queryRaw<{ id: string; remaining: number }[]>`
      SELECT s.enrollment_id AS id,sum(g.quantity
        +coalesce((SELECT sum(a.delta_quantity) FROM entitlement_adjustments a WHERE a.grant_id=g.id AND a.effective_at<=${now}),0)
        -coalesce((SELECT sum(c.quantity) FROM entitlement_consumptions c WHERE c.grant_id=g.id AND c.cancelled_at IS NULL),0))::int AS remaining
      FROM subscriptions s JOIN entitlement_grants g ON g.subscription_id=s.id
      WHERE s.enrollment_id=ANY(${ids}::uuid[]) AND (s.valid_to IS NULL OR s.valid_to>${now}) AND rights_open(s.id,${now})
      GROUP BY s.enrollment_id`;
    return new Map(rows.map((row) => [row.id, Math.max(row.remaining, 0)]));
  }

  private async view(tx: Prisma.TransactionClient, id: string): Promise<PupilSubjectDto> {
    return (await this.views(tx, { id }))[0]!;
  }

  private async views(
    tx: Prisma.TransactionClient,
    where: Prisma.StudentSubjectEnrollmentWhereInput,
  ): Promise<PupilSubjectDto[]> {
    const now = await at(tx);
    const rows = await tx.studentSubjectEnrollment.findMany({
      where,
      orderBy: [{ status: 'asc' }, { valid_from: 'desc' }, { id: 'asc' }],
      include: {
        subject_ref: { select: { name: true } },
        t03_teachingassignment_enrollment_id: {
          where: { valid_from: { lte: now }, OR: [{ valid_to: null }, { valid_to: { gt: now } }] },
          orderBy: { valid_from: 'asc' },
          include: { teacher_ref: { select: { full_name: true } } },
        },
        subject_event_enrollment: {
          orderBy: [{ effective_at: 'desc' }, { id: 'asc' }],
          include: { author: { select: { full_name: true } } },
        },
        _count: {
          select: {
            t03_lessonoccurrence_enrollment_id: {
              where: { status: { in: ['SCHEDULED', 'STAR_PENDING'] }, scheduled_at: { gt: now } },
            },
          },
        },
      },
    });
    const left = await this.remainders(
      tx,
      rows.map((row) => row.id),
      now,
    );
    return rows.map((row) => ({
      enrollmentId: row.id,
      studentId: row.student_id,
      subjectId: row.subject_id,
      subject: row.subject_ref.name,
      state: row.valid_to && row.valid_to <= now ? 'ENDED' : row.status,
      since: row.valid_from.toISOString(),
      endedAt: row.valid_to?.toISOString() ?? null,
      remainingLessons: left.get(row.id) ?? 0,
      bookedLessons: row._count.t03_lessonoccurrence_enrollment_id,
      teachers: row.t03_teachingassignment_enrollment_id.map((a) => ({
        assignmentId: a.id,
        teacherId: a.teacher_id,
        fullName: a.teacher_ref.full_name,
        since: a.valid_from.toISOString(),
      })),
      history: row.subject_event_enrollment.map((e) => ({
        id: e.id,
        kind: e.kind as Kind,
        reason: e.reason,
        at: e.effective_at.toISOString(),
        author: e.author.full_name,
        returnOn: e.return_on?.toISOString().slice(0, 10) ?? null,
        remainingLessons: e.remaining_lessons,
        remainder: e.remainder as 'KEEP' | 'REFUND' | null,
        cancelledLessons: e.cancelled_lessons,
      })),
    }));
  }
}
