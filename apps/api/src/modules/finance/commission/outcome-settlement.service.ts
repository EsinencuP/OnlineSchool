import { Injectable } from '@nestjs/common';
import type { LessonOccurrence } from '@online-school/db';
import { domainError, fail } from '../../../core/errors/domain-error.js';
import type { CriticalContext } from '../../../core/http.js';
import { EntitlementsService } from '../entitlements.service.js';
import { CommissionService } from './commission.service.js';

export const OUTCOME_CAUSES = ['TEACHER_FAULT', 'OTHER'] as const;
export type OutcomeCause = (typeof OUTCOME_CAUSES)[number];
/** Only a lesson that was not held, for a reason other than the absent pupil, has a cause. */
export function outcomeCause(value: unknown, applicable: boolean): OutcomeCause | null {
  if (value === undefined || value === null) return null;
  const cause = OUTCOME_CAUSES.find((c) => c === value);
  return cause && applicable ? cause : fail(domainError('INVALID_OUTCOME_CAUSE', 422));
}

/**
 * Rights the family bought from a teacher are used by the outcome itself, for this child only. A lesson
 * the teacher broke keeps the family's right, but the teacher still owes one commission for it.
 */
@Injectable()
export class OutcomeSettlement {
  constructor(
    private readonly commission: CommissionService,
    private readonly entitlements: EntitlementsService,
  ) {}
  async settle(
    ctx: CriticalContext,
    lesson: LessonOccurrence,
    input: { reason: 'LESSON' | 'NO_SHOW' | OutcomeCause | null; basis: string },
  ) {
    const right = await this.commission.nextRight(ctx.tx, lesson, {
      uncharged: input.reason === 'TEACHER_FAULT',
    });
    if (!right) return;
    if (!input.reason) return fail(domainError('OUTCOME_CAUSE_REQUIRED', 422));
    if (input.reason === 'OTHER') return;
    if (input.reason === 'TEACHER_FAULT') {
      await this.commission.charge(ctx, { right, lesson, reason: 'TEACHER_FAULT' });
      return;
    }
    const { student_id } = await ctx.tx.studentSubjectEnrollment.findUniqueOrThrow({
      where: { id: lesson.enrollment_id },
      select: { student_id: true },
    });
    await this.entitlements.consume(
      ctx,
      { grantId: right.grant_id, studentId: student_id, lessonId: lesson.id, reason: input.basis },
      input.reason === 'LESSON' ? 'CONFIRMED_LESSON' : 'NO_SHOW',
    );
  }
}
