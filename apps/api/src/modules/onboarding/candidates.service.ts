import { Injectable } from '@nestjs/common';
import type { Prisma } from '@online-school/db';
import { ok } from '@online-school/shared';
import { domainError, fail, unwrap } from '../../core/errors/domain-error.js';
import type { AccountContext, CriticalContext } from '../../core/http.js';
import { TransactionService } from '../../core/transaction/transaction.service.js';
import { FinanceAccess } from '../finance/finance-access.service.js';
import { at } from '../finance/finance-common.js';
import { email, string, uuid } from '../identity/input.js';
import { CANDIDATE_STEPS } from './onboarding.dto.js';
import type {
  CandidateDto,
  CreateCandidateDto,
  DecideCandidateDto,
  RecordCandidateStepDto,
} from './onboarding.dto.js';

const include = {
  responsible: { select: { full_name: true } },
  subjects: { include: { subject: { select: { id: true, name: true } } } },
  steps: { orderBy: { created_at: 'asc' } },
} satisfies Prisma.TeacherCandidateInclude;
type Row = Prisma.TeacherCandidateGetPayload<{ include: typeof include }>;

const view = (row: Row): CandidateDto => ({
  id: row.id,
  fullName: row.full_name,
  email: row.email,
  phone: row.phone,
  experience: row.experience,
  subjects: row.subjects.map((x) => ({ id: x.subject.id, name: x.subject.name })),
  status: row.decision ?? 'OPEN',
  decisionReason: row.decision_reason,
  decidedAt: row.decided_at?.toISOString() ?? null,
  teacherId: row.teacher_id,
  responsibleName: row.responsible.full_name,
  createdAt: row.created_at.toISOString(),
  steps: row.steps.map((x) => ({
    step: x.step,
    passed: x.passed,
    note: x.note,
    heldAt: x.held_at.toISOString(),
  })),
});

/** The manager checks papers, talks and watches the demo lesson; the director decides. */
@Injectable()
export class CandidatesService {
  constructor(
    private readonly transactions: TransactionService,
    private readonly access: FinanceAccess,
  ) {}

  private async scope(ctx: CriticalContext): Promise<Prisma.TeacherCandidateWhereInput> {
    const staff = await this.access.staff(ctx);
    return ctx.actor.roles.includes('DIRECTOR') ? {} : { responsible_id: staff };
  }
  private async find(ctx: CriticalContext, rawId: string): Promise<Row> {
    const row = await ctx.tx.teacherCandidate.findFirst({
      where: { id: uuid(rawId), ...(await this.scope(ctx)) },
      include,
    });
    return row ?? fail(domainError('NOT_FOUND', 404));
  }

  list(actor: AccountContext, status?: string) {
    return this.transactions
      .runReadOnly(async (tx) => {
        const scope = await this.scope({ actor, tx, requestId: '', operationId: '' });
        const rows = await tx.teacherCandidate.findMany({
          where: {
            ...scope,
            ...(status ? { decision: status === 'OPEN' ? null : status } : {}),
          },
          include,
          orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
          take: 200,
        });
        return ok({ items: rows.map(view) });
      })
      .then(unwrap);
  }

  async create(ctx: CriticalContext, dto: CreateCandidateDto) {
    const staff = await this.access.staff(ctx);
    const { tx } = ctx;
    const address = email(dto.email);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`candidate:${address}`},0))`;
    const previous = await tx.teacherCandidate.findFirst({
      where: { email: address },
      orderBy: { created_at: 'desc' },
    });
    if (previous && !previous.decision) return fail(domainError('CANDIDATE_ALREADY_OPEN', 409));
    if (previous?.decision === 'REJECTED') {
      const again = new Date(previous.decided_at!);
      again.setUTCMonth(again.getUTCMonth() + 3);
      if (again > (await at(tx))) return fail(domainError('CANDIDATE_RECENTLY_REJECTED', 409));
    }
    if (await tx.authAccount.findUnique({ where: { login_id: address }, select: { id: true } }))
      return fail(domainError('EMAIL_ALREADY_USED', 409));
    const subjects = await tx.subject.count({
      where: { id: { in: dto.subjectIds }, archived_at: null },
    });
    if (subjects !== dto.subjectIds.length) return fail(domainError('SUBJECT_INACTIVE', 422));
    const row = await tx.teacherCandidate.create({
      data: {
        full_name: string(dto.fullName, 2, 200),
        email: address,
        phone: dto.phone?.trim() ?? null,
        experience: dto.experience ? string(dto.experience, 2, 2000) : null,
        responsible_id: staff,
        source_operation_id: ctx.operationId,
      },
    });
    await tx.teacherCandidateSubject.createMany({
      data: dto.subjectIds.map((subject_id) => ({ candidate_id: row.id, subject_id })),
    });
    return view(await this.find(ctx, row.id));
  }

  async step(ctx: CriticalContext, rawId: string, dto: RecordCandidateStepDto) {
    const staff = await this.access.staff(ctx);
    const row = await this.find(ctx, rawId);
    if (row.decision) return fail(domainError('CANDIDATE_ALREADY_DECIDED', 409));
    const held = new Date(dto.heldAt);
    if (held > (await at(ctx.tx))) return fail(domainError('INVALID_DATE', 422));
    await ctx.tx.teacherCandidateStep.create({
      data: {
        candidate_id: row.id,
        step: dto.step,
        passed: dto.passed,
        note: string(dto.note, 5, 1000),
        held_at: held,
        recorded_by_id: staff,
        source_operation_id: ctx.operationId,
      },
    });
    return view(await this.find(ctx, row.id));
  }

  async decide(ctx: CriticalContext, rawId: string, dto: DecideCandidateDto) {
    const director = await this.access.staff(ctx, true);
    const { tx } = ctx;
    await tx.$queryRaw`SELECT id FROM teacher_candidates WHERE id=${uuid(rawId)}::uuid FOR UPDATE`;
    const row = await this.find(ctx, rawId);
    if (row.decision) return fail(domainError('CANDIDATE_ALREADY_DECIDED', 409));
    if (dto.decision === 'REJECTED' && !dto.reason)
      return fail(domainError('REASON_REQUIRED', 422));
    // The last result of every step counts.
    const passed = (step: string) => row.steps.filter((x) => x.step === step).at(-1)?.passed;
    if (dto.decision === 'ACCEPTED' && !CANDIDATE_STEPS.every(passed))
      return fail(domainError('CANDIDATE_STEPS_INCOMPLETE', 409));
    await tx.teacherCandidate.update({
      where: { id: row.id },
      data: {
        decision: dto.decision,
        decision_reason: dto.reason ? string(dto.reason, 5, 500) : null,
        decided_by_id: director,
        decided_at: await at(tx),
      },
    });
    return view(await this.find(ctx, row.id));
  }
}
