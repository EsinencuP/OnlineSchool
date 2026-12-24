import { Injectable } from '@nestjs/common';
import type { Prisma } from '@online-school/db';
import { ok } from '@online-school/shared';
import { domainError, fail, unwrap } from '../../core/errors/domain-error.js';
import type { AccountContext, CriticalContext } from '../../core/http.js';
import { TransactionService } from '../../core/transaction/transaction.service.js';
import { ContractsService } from '../contracts/contracts.service.js';
import { FinanceAccess } from '../finance/finance-access.service.js';
import { at } from '../finance/finance-common.js';
import { string, uuid } from '../identity/input.js';
import { NotificationOutboxPublisher } from '../notifications/notification-outbox.publisher.js';
import { iban } from './iban.js';
import type {
  AcceptRulesDto,
  AdmitTeacherDto,
  DecideExecutorStatusDto,
  DecidePaperDto,
  ExecutorStatusDto,
  RequisitesDto,
  SubmitExecutorStatusDto,
  SubmitRequisitesDto,
  TeacherOnboardingDto,
} from './onboarding.dto.js';

type Tx = Prisma.TransactionClient;
const author = {
  submitted_by: {
    select: {
      teacher_profile: { select: { id: true, full_name: true } },
      staff_profile: { select: { full_name: true } },
    },
  },
} as const;
type Status = Prisma.TeacherExecutorStatusGetPayload<{ include: typeof author }>;
type Requisites = Prisma.TeacherRequisitesGetPayload<{ include: typeof author }>;
const REQUISITES_NEWS = {
  SUBMITTED: ['отправлен на проверку', 'sent for a check'],
  VERIFIED: ['проверен, семьи платят на него', 'checked, families pay to it now'],
  REJECTED: ['отклонён руководителем', 'rejected by the director'],
} as const;
const HISTORY = 20;
const schoolDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Chisinau' });
const isoDay = (value: Date) => value.toISOString().slice(0, 10);

const paper = (row: Status | Requisites) => ({
  id: row.id,
  state: !row.decision
    ? ('PENDING' as const)
    : row.decision === 'REJECTED'
      ? ('REJECTED' as const)
      : row.valid_to
        ? ('REPLACED' as const)
        : ('VERIFIED' as const),
  submittedBy: {
    fullName:
      row.submitted_by.teacher_profile?.full_name ??
      row.submitted_by.staff_profile?.full_name ??
      '',
    teacher: row.submitted_by.teacher_profile?.id === row.teacher_id,
  },
  submittedAt: row.created_at.toISOString(),
  decidedAt: row.decided_at?.toISOString() ?? null,
  decisionReason: row.decision_reason,
});
const overdue = (row: { valid_to: Date | null; check_due_on: Date | null }, now: Date) =>
  !row.valid_to && row.check_due_on !== null && isoDay(row.check_due_on) < schoolDay.format(now);
const statusView = (row: Status, now: Date): ExecutorStatusDto => ({
  ...paper(row),
  legalForm: row.legal_form,
  activity: row.activity,
  registrationNumber: row.registration_number,
  hasDocument: Boolean(row.document_id),
  checkDueOn: row.check_due_on ? isoDay(row.check_due_on) : null,
  overdue: overdue(row, now),
});
const requisitesView = (row: Requisites): RequisitesDto => ({
  ...paper(row),
  teacherConfirmedAt: row.teacher_confirmed_at?.toISOString() ?? null,
  beneficiaryName: row.beneficiary_name,
  accountNumber: row.account_number,
  bankName: row.bank_name,
});

/** The teacher as the side that receives the money: standing, account, rules and admission. */
@Injectable()
export class ExecutorsService {
  constructor(
    private readonly transactions: TransactionService,
    private readonly access: FinanceAccess,
    private readonly contracts: ContractsService,
    private readonly notifications: NotificationOutboxPublisher,
  ) {}

  /** The teacher hears about every step with the account, whoever makes it. */
  private tellTeacher(
    ctx: CriticalContext,
    accountId: string,
    row: Requisites,
    event: keyof typeof REQUISITES_NEWS,
  ) {
    const [ru, en] = REQUISITES_NEWS[event];
    return this.notifications.enqueueAccount(ctx.tx, {
      accountId,
      templateCode: 'REQUISITES_CHANGED',
      variables: {
        requisitesId: row.id,
        accountEnd: row.account_number.slice(-4),
        event: ru,
        eventEn: en,
      },
      dedupeKey: `requisites:${row.id}:${event}`,
      operationId: ctx.operationId,
      requestId: ctx.requestId,
      actorId: ctx.actor.accountId,
    });
  }

  private async lock(tx: Tx, teacherId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`executor:${teacherId}`},0))`;
  }
  private async teacher(tx: Tx, rawId: string) {
    const row = await tx.teacherAccount.findUnique({ where: { id: uuid(rawId) } });
    if (!row) return fail(domainError('NOT_FOUND', 404));
    return row;
  }

  /** Nothing is sold and no money details leave the platform unless both checks are in force. */
  async verified(tx: Tx, teacherId: string, now: Date) {
    return (
      (await this.papers(tx, teacherId, now)) ?? fail(domainError('EXECUTOR_NOT_VERIFIED', 409))
    );
  }
  /** The account a family may be shown today, or nothing. */
  async payable(tx: Tx, teacherId: string, now: Date) {
    return (await this.papers(tx, teacherId, now))?.requisites ?? null;
  }
  private async papers(tx: Tx, teacherId: string, now: Date) {
    const status = await tx.teacherExecutorStatus.findFirst({
      where: { teacher_id: teacherId, valid_from: { lte: now }, valid_to: null },
    });
    const requisites = await tx.teacherRequisites.findFirst({
      where: { teacher_id: teacherId, valid_from: { lte: now }, valid_to: null },
    });
    return !status || !requisites || overdue(status, now) ? null : { status, requisites };
  }

  // ---- what the teacher or the staff submits ----

  async submitStatus(ctx: CriticalContext, rawId: string, dto: SubmitExecutorStatusDto) {
    const { tx } = ctx;
    const teacher = await this.teacher(tx, rawId);
    await this.lock(tx, teacher.id);
    if (
      await tx.teacherExecutorStatus.findFirst({
        where: { teacher_id: teacher.id, decision: null },
      })
    )
      return fail(domainError('PAPER_ALREADY_PENDING', 409));
    const documentId = dto.documentId
      ? await this.contracts.checkedFile(ctx, dto.documentId, 'EXECUTOR_STATUS')
      : null;
    const row = await tx.teacherExecutorStatus.create({
      data: {
        teacher_id: teacher.id,
        legal_form: string(dto.legalForm, 2, 100),
        activity: string(dto.activity, 2, 200),
        registration_number: dto.registrationNumber ? string(dto.registrationNumber, 2, 40) : null,
        document_id: documentId,
        submitted_by_id: ctx.actor.accountId,
        source_operation_id: ctx.operationId,
      },
      include: author,
    });
    return statusView(row, await at(tx));
  }

  async submitRequisites(ctx: CriticalContext, rawId: string, dto: SubmitRequisitesDto) {
    const { tx } = ctx;
    const teacher = await this.teacher(tx, rawId);
    const own = teacher.account_id === ctx.actor.accountId;
    const account = iban(dto.accountNumber);
    if (!account) return fail(domainError('ACCOUNT_NUMBER_INVALID', 422));
    await this.lock(tx, teacher.id);
    if (await tx.teacherRequisites.findFirst({ where: { teacher_id: teacher.id, decision: null } }))
      return fail(domainError('PAPER_ALREADY_PENDING', 409));
    const row = await tx.teacherRequisites.create({
      data: {
        teacher_id: teacher.id,
        beneficiary_name: string(dto.beneficiaryName, 2, 200),
        account_number: account,
        bank_name: string(dto.bankName, 2, 200),
        teacher_confirmed_at: own ? await at(tx) : null,
        submitted_by_id: ctx.actor.accountId,
        source_operation_id: ctx.operationId,
      },
      include: author,
    });
    await this.tellTeacher(ctx, teacher.account_id, row, 'SUBMITTED');
    return requisitesView(row);
  }

  /** The staff entry point: a manager prepares, the director decides. */
  async staffSubmit<T>(
    ctx: CriticalContext,
    teacherId: string,
    submit: () => Promise<T>,
  ): Promise<T> {
    await this.staffScope(ctx, teacherId);
    return submit();
  }

  /** A manager works with the teachers of the own pupils and of the own candidates only. */
  private async staffScope(ctx: CriticalContext, teacherId: string) {
    const staff = await this.access.staff(ctx);
    if (ctx.actor.roles.includes('DIRECTOR')) return;
    const now = await at(ctx.tx);
    const current = { OR: [{ valid_to: null }, { valid_to: { gt: now } }] };
    const visible = await ctx.tx.teacherAccount.findFirst({
      where: {
        id: uuid(teacherId),
        OR: [
          { candidate: { responsible_id: staff } },
          {
            t03_teachingassignment_teacher_id: {
              some: {
                ...current,
                enrollment_ref: {
                  student_ref: {
                    manager_assignments: { some: { manager_id: staff, ended_at: null } },
                  },
                },
              },
            },
          },
        ],
      },
      select: { id: true },
    });
    if (!visible) return fail(domainError('NOT_FOUND', 404));
  }

  /** The teacher confirms from the own session an account that somebody else has prepared. */
  async confirmRequisites(ctx: CriticalContext, teacherId: string, rawId: string) {
    const { tx } = ctx;
    await this.lock(tx, teacherId);
    const row = await tx.teacherRequisites.findFirst({
      where: { id: uuid(rawId), teacher_id: teacherId },
    });
    if (!row) return fail(domainError('NOT_FOUND', 404));
    if (row.decision) return fail(domainError('PAPER_ALREADY_DECIDED', 409));
    if (row.teacher_confirmed_at) return fail(domainError('REQUISITES_ALREADY_CONFIRMED', 409));
    return requisitesView(
      await tx.teacherRequisites.update({
        where: { id: row.id },
        data: { teacher_confirmed_at: await at(tx) },
        include: author,
      }),
    );
  }

  // ---- what the director decides ----

  private decision(dto: DecidePaperDto, director: string, now: Date) {
    if (dto.decision === 'REJECTED' && !dto.reason)
      return fail(domainError('REASON_REQUIRED', 422));
    return {
      decision: dto.decision,
      decided_by_id: director,
      decided_at: now,
      decision_reason: dto.reason ? string(dto.reason, 5, 500) : null,
      valid_from: dto.decision === 'VERIFIED' ? now : null,
    };
  }

  async decideStatus(
    ctx: CriticalContext,
    rawTeacher: string,
    rawId: string,
    dto: DecideExecutorStatusDto,
  ) {
    const director = await this.access.staff(ctx, true);
    const { tx } = ctx;
    const teacher = await this.teacher(tx, rawTeacher);
    await this.lock(tx, teacher.id);
    const row = await tx.teacherExecutorStatus.findFirst({
      where: { id: uuid(rawId), teacher_id: teacher.id },
    });
    if (!row) return fail(domainError('NOT_FOUND', 404));
    if (row.decision) return fail(domainError('PAPER_ALREADY_DECIDED', 409));
    const now = await at(tx);
    const verified = dto.decision === 'VERIFIED';
    if (verified !== Boolean(dto.checkDueOn)) return fail(domainError('CHECK_DATE_INVALID', 422));
    if (
      verified &&
      (dto.checkDueOn! <= schoolDay.format(now) ||
        dto.checkDueOn! > schoolDay.format(new Date(+now + 366 * 86_400_000)))
    )
      return fail(domainError('CHECK_DATE_INVALID', 422));
    const decided = this.decision(dto, director, now);
    if (verified)
      await tx.teacherExecutorStatus.updateMany({
        where: { teacher_id: teacher.id, decision: 'VERIFIED', valid_to: null },
        data: { valid_to: now },
      });
    return statusView(
      await tx.teacherExecutorStatus.update({
        where: { id: row.id },
        data: { ...decided, check_due_on: verified ? new Date(dto.checkDueOn!) : null },
        include: author,
      }),
      now,
    );
  }

  async decideRequisites(
    ctx: CriticalContext,
    rawTeacher: string,
    rawId: string,
    dto: DecidePaperDto,
  ) {
    const director = await this.access.staff(ctx, true);
    const { tx } = ctx;
    const teacher = await this.teacher(tx, rawTeacher);
    await this.lock(tx, teacher.id);
    const row = await tx.teacherRequisites.findFirst({
      where: { id: uuid(rawId), teacher_id: teacher.id },
    });
    if (!row) return fail(domainError('NOT_FOUND', 404));
    if (row.decision) return fail(domainError('PAPER_ALREADY_DECIDED', 409));
    const now = await at(tx);
    const decided = this.decision(dto, director, now);
    if (dto.decision === 'VERIFIED' && !row.teacher_confirmed_at)
      return fail(domainError('REQUISITES_NOT_CONFIRMED', 409));
    if (dto.decision === 'VERIFIED')
      await tx.teacherRequisites.updateMany({
        where: { teacher_id: teacher.id, decision: 'VERIFIED', valid_to: null },
        data: { valid_to: now },
      });
    const saved = await tx.teacherRequisites.update({
      where: { id: row.id },
      data: decided,
      include: author,
    });
    await this.tellTeacher(ctx, teacher.account_id, saved, dto.decision);
    return requisitesView(saved);
  }

  // ---- rules and admission ----

  private async rules(tx: Tx, teacherId: string) {
    const rows = await tx.contractRevision.findMany({
      where: { kind: 'TEACHER_RULES' },
      include: { acceptances: { where: { teacher_id: teacherId } } },
      orderBy: [{ published_at: 'desc' }, { created_at: 'desc' }],
    });
    // The latest text of every language; accepting it in one language is enough.
    const seen = new Set<string>();
    return rows.filter((row) => !seen.has(row.locale) && seen.add(row.locale));
  }

  async acceptRules(ctx: CriticalContext, teacherId: string, rawId: string, dto: AcceptRulesDto) {
    const { tx } = ctx;
    const id = uuid(rawId);
    const row = (await this.rules(tx, teacherId)).find((x) => x.id === id);
    if (!row) return fail(domainError('TERMS_REVISION_OUTDATED', 409));
    if (row.acceptances.length) return fail(domainError('TERMS_ALREADY_ACCEPTED', 409));
    if ((dto.textSha256 ?? null) !== row.text_sha256)
      return fail(domainError('TERMS_TEXT_CHANGED', 409));
    const accepted = await this.contracts.accept(ctx, row, dto.marks, { teacher_id: teacherId });
    return { id: accepted.id, revisionId: row.id, acceptedAt: accepted.accepted_at.toISOString() };
  }

  private async state(tx: Tx, rawId: string): Promise<TeacherOnboardingDto> {
    const teacher = await this.teacher(tx, rawId);
    const now = await at(tx);
    const history = {
      where: { teacher_id: teacher.id },
      orderBy: { created_at: 'desc' as const },
      take: HISTORY,
      include: author,
    };
    const statuses = (await tx.teacherExecutorStatus.findMany(history)).map((x) =>
      statusView(x, now),
    );
    const requisites = (await tx.teacherRequisites.findMany(history)).map(requisitesView);
    const contract = await tx.contract.findFirst({
      where: {
        teacher_id: teacher.id,
        kind: 'TEACHER_OPERATOR',
        ended_at: null,
        valid_from: { lte: now },
      },
      orderBy: { valid_from: 'desc' },
    });
    const rules = await this.rules(tx, teacher.id);
    const passkey = await tx.webAuthnCredential.findFirst({
      where: { account_id: teacher.account_id, revoked_at: null },
      select: { id: true },
    });
    const admission = await tx.teacherAdmission.findUnique({ where: { teacher_id: teacher.id } });
    const missing: TeacherOnboardingDto['missing'] = [];
    if (!statuses.some((x) => x.state === 'VERIFIED' && !x.overdue))
      missing.push('EXECUTOR_STATUS');
    if (!requisites.some((x) => x.state === 'VERIFIED')) missing.push('REQUISITES');
    if (!contract) missing.push('CONTRACT');
    if (rules.length && !rules.some((x) => x.acceptances.length)) missing.push('RULES');
    if (!passkey) missing.push('SECOND_FACTOR');
    return {
      id: teacher.id,
      fullName: teacher.full_name,
      admitted: !teacher.admission_required || Boolean(admission),
      admittedAt: admission?.admitted_at.toISOString() ?? null,
      missing,
      executorStatuses: statuses,
      requisites,
      contractId: contract?.id ?? null,
      rules: rules.map((x) => ({
        revisionId: x.id,
        revision: x.revision,
        locale: x.locale,
        textSha256: x.text_sha256,
        marks: x.marks,
        requiredMarks: x.required_marks,
        hasDocument: Boolean(x.document_id),
        acceptedAt: x.acceptances[0]?.accepted_at.toISOString() ?? null,
      })),
    };
  }

  view(actor: AccountContext, rawId: string, own = false) {
    return this.transactions
      .runReadOnly(async (tx) => {
        if (!own) await this.staffScope({ actor, tx, requestId: '', operationId: '' }, rawId);
        return ok(await this.state(tx, rawId));
      })
      .then(unwrap);
  }

  async admit(ctx: CriticalContext, rawId: string, dto: AdmitTeacherDto) {
    const director = await this.access.staff(ctx, true);
    const { tx } = ctx;
    const teacher = await this.teacher(tx, rawId);
    await this.lock(tx, teacher.id);
    if (teacher.deactivated_at) return fail(domainError('TEACHER_INACTIVE', 422));
    const state = await this.state(tx, teacher.id);
    if (state.admittedAt) return fail(domainError('TEACHER_ALREADY_ADMITTED', 409));
    if (state.missing.length) return fail(domainError('TEACHER_NOT_READY', 409));
    const now = await at(tx);
    const { status, requisites } = await this.verified(tx, teacher.id, now);
    const row = await tx.teacherAdmission.create({
      data: {
        teacher_id: teacher.id,
        executor_status_id: status.id,
        requisites_id: requisites.id,
        contract_id: state.contractId!,
        note: dto.note ? string(dto.note, 5, 500) : null,
        admitted_by_id: director,
        admitted_at: now,
        source_operation_id: ctx.operationId,
      },
    });
    return { id: row.id, teacherId: teacher.id, admittedAt: now.toISOString() };
  }

  /** The approved text for the teacher, or the paper about the standing for the staff. */
  document(
    actor: AccountContext,
    requestId: string,
    find: (tx: Tx) => Promise<string | null | undefined>,
    staffFor?: string,
  ) {
    return this.transactions
      .runCritical(async (tx) => {
        if (staffFor) await this.staffScope({ actor, tx, requestId, operationId: '' }, staffFor);
        const id = await find(tx);
        if (!id) return fail(domainError('NOT_FOUND', 404));
        return this.contracts.fileUrl(tx, actor, requestId, id);
      })
      .then(unwrap);
  }
}
