import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@online-school/db';
import { domainError, fail, unwrap } from '../../core/errors/domain-error.js';
import type { AccountContext, CriticalContext } from '../../core/http.js';
import { PolicyService } from '../../core/policy/policy.service.js';
import { DatabaseService } from '../../core/database/database.module.js';
import { at } from '../finance/finance-common.js';
import { string, uuid } from '../identity/input.js';
import { ScheduleAccess } from '../schedule/schedule-access.service.js';
import type { ArchiveBlocker, PupilArchiveDto, ReturnSubjectDto } from './subjects.dto.js';

type Tx = Prisma.TransactionClient;

/** A pupil leaves the working list only when nothing is owed to them; everything stays readable. */
@Injectable()
export class PupilArchiveService {
  constructor(
    private readonly db: DatabaseService,
    private readonly policy: PolicyService,
    private readonly access: ScheduleAccess,
  ) {}

  async get(actor: AccountContext, studentId: string): Promise<PupilArchiveDto> {
    unwrap(await this.policy.canAccessStudent(actor, uuid(studentId), this.db.client));
    return this.view(this.db.client, studentId);
  }

  async archive(ctx: CriticalContext, rawId: string, input: ReturnSubjectDto) {
    const { id, staff, archived } = await this.open(ctx, rawId);
    if (archived) return fail(domainError('PUPIL_ALREADY_ARCHIVED', 409));
    const blockers = await this.blockers(ctx.tx, id);
    if (blockers.length)
      return fail({ ...domainError('PUPIL_ARCHIVE_BLOCKED', 409), details: { blockers } });
    return this.change(ctx, id, staff, 'ARCHIVED', input.reason);
  }
  async restore(ctx: CriticalContext, rawId: string, input: ReturnSubjectDto) {
    const { id, staff, archived } = await this.open(ctx, rawId);
    if (!archived) return fail(domainError('PUPIL_NOT_ARCHIVED', 409));
    return this.change(ctx, id, staff, 'RESTORED', input.reason);
  }

  private async open(ctx: CriticalContext, rawId: string) {
    const id = uuid(rawId);
    const staff = await this.access.staff(ctx);
    await this.access.student(ctx, id);
    const [row] = await ctx.tx.$queryRaw<{ archived_at: Date | null }[]>`
      SELECT archived_at FROM students WHERE id=${id}::uuid FOR UPDATE`;
    if (!row) return fail(domainError('NOT_FOUND', 404));
    return { id, staff, archived: !!row.archived_at };
  }
  private async change(
    ctx: CriticalContext,
    id: string,
    staff: string,
    kind: 'ARCHIVED' | 'RESTORED',
    reason: string,
  ) {
    const now = await at(ctx.tx);
    await ctx.tx.student.update({
      where: { id },
      data: { archived_at: kind === 'ARCHIVED' ? now : null, version: { increment: 1 } },
    });
    await ctx.tx.pupilArchiveEvent.create({
      data: {
        id: randomUUID(),
        student_id: id,
        kind,
        reason: string(reason, 5, 500),
        author_id: staff,
        effective_at: now,
        source_operation_id: ctx.operationId,
      },
    });
    return this.view(ctx.tx, id);
  }

  private async blockers(tx: Tx, id: string): Promise<ArchiveBlocker[]> {
    const now = await at(tx);
    const enrollment = { student_id: id };
    const facts: [ArchiveBlocker, number][] = [
      [
        'SUBJECTS',
        await tx.studentSubjectEnrollment.count({
          where: { ...enrollment, status: { not: 'ENDED' } },
        }),
      ],
      [
        'LESSONS',
        await tx.lessonOccurrence.count({
          where: {
            enrollment_ref: enrollment,
            status: { in: ['SCHEDULED', 'STAR_PENDING', 'DISPUTED'] },
          },
        }),
      ],
      [
        'RECEIPTS',
        await tx.paymentReceipt.count({
          where: {
            ...enrollment,
            executor_teacher_id: { not: null },
            verified_at: null,
            rejected_at: null,
          },
        }),
      ],
      [
        'TASKS',
        await tx.crmTask.count({
          where: { ...enrollment, status: { in: ['OPEN', 'IN_PROGRESS'] } },
        }),
      ],
      [
        'LEAD',
        await tx.lead.count({
          where: {
            student_links: { some: { student_id: id, linked_at: { lte: now }, unlinked_at: null } },
            stage: { notIn: ['CONVERTED', 'CLOSED'] },
          },
        }),
      ],
    ];
    return facts.filter(([, count]) => count > 0).map(([code]) => code);
  }

  private async view(tx: Tx, id: string): Promise<PupilArchiveDto> {
    const student = await tx.student.findUniqueOrThrow({
      where: { id },
      select: {
        archived_at: true,
        pupil_archive_event_student: {
          orderBy: [{ effective_at: 'desc' }, { id: 'asc' }],
          include: { author: { select: { full_name: true } } },
        },
      },
    });
    return {
      studentId: id,
      archivedAt: student.archived_at?.toISOString() ?? null,
      blockers: student.archived_at ? [] : await this.blockers(tx, id),
      history: student.pupil_archive_event_student.map((e) => ({
        id: e.id,
        kind: e.kind as 'ARCHIVED' | 'RESTORED',
        reason: e.reason,
        at: e.effective_at.toISOString(),
        author: e.author.full_name,
      })),
    };
  }
}
