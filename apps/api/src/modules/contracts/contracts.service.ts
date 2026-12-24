import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { ContractRevision, OperatorVersion, Prisma } from '@online-school/db';
import { ok } from '@online-school/shared';
import { domainError, fail, unwrap } from '../../core/errors/domain-error.js';
import type { AccountContext, CriticalContext } from '../../core/http.js';
import { PolicyService } from '../../core/policy/policy.service.js';
import { TransactionService } from '../../core/transaction/transaction.service.js';
import { FinanceAccess } from '../finance/finance-access.service.js';
import { at } from '../finance/finance-common.js';
import { string, uuid } from '../identity/input.js';
import {
  PrivateUploads,
  READ_TTL_SECONDS,
  UPLOAD_TTL_SECONDS,
} from '../storage/private-uploads.service.js';
import { DOCUMENT_KINDS } from './contracts.dto.js';
import type {
  CheckWithdrawalDto,
  ContractsQueryDto,
  EndContractDto,
  PublishContractRevisionDto,
  PublishOperatorVersionDto,
  RegisterContractDto,
  RequestContractDocumentDto,
} from './contracts.dto.js';

const PAGE = 50;
const schoolDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Chisinau' });
const status = (now: Date, from: Date, to: Date | null) =>
  to && to <= now ? 'ENDED' : from > now ? 'SCHEDULED' : 'ACTIVE';

const include = {
  revision_ref: true,
  operator_version_ref: true,
  teacher_ref: { select: { id: true, full_name: true } },
  student_ref: { select: { id: true, full_name: true } },
  representative_ref: { select: { id: true, full_name: true } },
  acceptance: { select: { marks: true } },
} satisfies Prisma.ContractInclude;
type Row = Prisma.ContractGetPayload<{ include: typeof include }>;
const person = (row: { id: string; full_name: string } | null) =>
  row && { id: row.id, fullName: row.full_name };

const versionView = (row: OperatorVersion, now: Date) => ({
  id: row.id,
  legalName: row.legal_name,
  legalForm: row.legal_form,
  registrationNumber: row.registration_number,
  validFrom: row.valid_from.toISOString(),
  validTo: row.valid_to?.toISOString() ?? null,
  status: status(now, row.valid_from, row.valid_to),
});
const revisionView = (row: Row['revision_ref']) => ({
  id: row.id,
  kind: row.kind,
  revision: row.revision,
  locale: row.locale,
  publishedAt: row.published_at.toISOString(),
  textSha256: row.text_sha256,
  marks: row.marks,
  requiredMarks: row.required_marks,
});
type Latest = ReadonlyMap<string, string>;
const line = (row: { kind: string; locale: string }) => `${row.kind}:${row.locale}`;
const contractView = (row: Row, now: Date, latest: Latest) => ({
  id: row.id,
  kind: row.kind,
  status: status(now, row.valid_from, row.ended_at),
  revision: revisionView(row.revision_ref),
  operator: row.operator_version_ref && {
    id: row.operator_version_ref.id,
    legalName: row.operator_version_ref.legal_name,
    legalForm: row.operator_version_ref.legal_form,
  },
  teacher: person(row.teacher_ref),
  student: person(row.student_ref),
  representative: person(row.representative_ref),
  signedOn: row.signed_on.toISOString().slice(0, 10),
  validFrom: row.valid_from.toISOString(),
  endedAt: row.ended_at?.toISOString() ?? null,
  endReason: row.end_reason,
  endCheckedAt: row.end_checked_at?.toISOString() ?? null,
  acceptedMarks: row.acceptance?.marks ?? [],
  outdated: !row.ended_at && latest.get(line(row.revision_ref)) !== row.revision_id,
});

@Injectable()
export class ContractsService {
  constructor(
    private readonly transactions: TransactionService,
    private readonly access: FinanceAccess,
    private readonly policy: PolicyService,
    private readonly storage: PrivateUploads,
  ) {}

  private read<T>(actor: AccountContext, fn: (ctx: CriticalContext) => Promise<T>): Promise<T> {
    return this.transactions
      .runReadOnly(async (tx) => ok(await fn({ actor, tx, requestId: '', operationId: '' })))
      .then(unwrap);
  }

  /** Another manager's pupil looks like a missing one. */
  private async pupil(ctx: CriticalContext, studentId: string): Promise<void> {
    const allowed = await this.policy.canAccessStudent(ctx.actor, studentId, ctx.tx);
    if (!allowed.ok) return fail(domainError('NOT_FOUND', 404));
  }

  private isDirector = (actor: AccountContext) => actor.roles.includes('DIRECTOR');

  // ---- operator versions and contract texts ----

  versions(actor: AccountContext) {
    return this.read(actor, async (ctx) => {
      await this.access.staff(ctx, true);
      const now = await at(ctx.tx);
      const rows = await ctx.tx.operatorVersion.findMany({ orderBy: { valid_from: 'desc' } });
      return { items: rows.map((row) => versionView(row, now)) };
    });
  }

  async publishVersion(ctx: CriticalContext, dto: PublishOperatorVersionDto) {
    const staff = await this.access.staff(ctx, true);
    const { tx } = ctx;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('operator-version',0))`;
    const validFrom = new Date(dto.validFrom);
    const latest = await tx.operatorVersion.findFirst({ orderBy: { valid_from: 'desc' } });
    if ((latest?.id ?? null) !== (dto.previousId?.toLowerCase() ?? null))
      return fail(domainError('OPERATOR_VERSION_CHANGED', 409));
    if (latest) {
      if (validFrom <= latest.valid_from)
        return fail(domainError('OPERATOR_VERSION_DATE_INVALID', 422));
      // A contract signed for a later day already names the previous version as its side.
      const later = await tx.contract.count({
        where: { operator_version_id: latest.id, valid_from: { gte: validFrom } },
      });
      if (later) return fail(domainError('OPERATOR_VERSION_IN_USE', 409));
      await tx.operatorVersion.update({
        where: { id: latest.id },
        data: { valid_to: validFrom },
        select: { id: true },
      });
    }
    const created = await tx.operatorVersion.create({
      data: {
        legal_name: string(dto.legalName, 2, 200),
        legal_form: string(dto.legalForm, 2, 100),
        registration_number: dto.registrationNumber ? string(dto.registrationNumber, 2, 40) : null,
        valid_from: validFrom,
        published_by_id: staff,
        source_operation_id: ctx.operationId,
      },
    });
    return versionView(created, await at(tx));
  }

  revisions(actor: AccountContext) {
    return this.read(actor, async (ctx) => {
      await this.access.staff(ctx);
      const rows = await ctx.tx.contractRevision.findMany({
        orderBy: [{ published_at: 'desc' }, { created_at: 'desc' }],
      });
      const seen = new Set<string>();
      return {
        items: rows.map((row) => {
          const current = !seen.has(line(row));
          seen.add(line(row));
          return { ...revisionView(row), current };
        }),
      };
    });
  }

  async publishRevision(ctx: CriticalContext, dto: PublishContractRevisionDto) {
    const staff = await this.access.staff(ctx, true);
    const publishedAt = new Date(dto.publishedAt);
    if (publishedAt > (await at(ctx.tx)))
      return fail(domainError('CONTRACT_REVISION_DATE_INVALID', 422));
    const { kind, revision, locale } = dto;
    if (await ctx.tx.contractRevision.findFirst({ where: { kind, revision, locale } }))
      return fail(domainError('CONTRACT_REVISION_EXISTS', 409));
    const marks = dto.marks ?? [];
    const required = dto.requiredMarks ?? [];
    if (!required.every((x) => marks.includes(x)))
      return fail(domainError('CONTRACT_REVISION_MARKS_INVALID', 422));
    const documentId = dto.documentId
      ? await this.checkedFile(ctx, dto.documentId, 'CONTRACT')
      : null;
    const text = documentId
      ? (await ctx.tx.s3Object.findUniqueOrThrow({ where: { id: documentId } })).sha256
      : null;
    // The declared fingerprint must be the one of the attached text.
    if (dto.textSha256 && text && dto.textSha256 !== text)
      return fail(domainError('TERMS_TEXT_CHANGED', 409));
    return revisionView(
      await ctx.tx.contractRevision.create({
        data: {
          kind,
          revision,
          locale,
          published_at: publishedAt,
          text_sha256: text ?? dto.textSha256 ?? null,
          document_id: documentId,
          marks,
          required_marks: required,
          published_by_id: staff,
          source_operation_id: ctx.operationId,
        },
      }),
    );
  }

  // ---- signed files ----

  async requestDocument(ctx: CriticalContext, dto: RequestContractDocumentDto) {
    await this.access.staff(ctx);
    const fileName = dto.fileName.trim();
    if (
      !fileName ||
      [...fileName].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) ||
      /[\\/]/.test(fileName)
    )
      return fail(domainError('INVALID_INPUT', 422));
    const id = randomUUID();
    const file = {
      bucket: this.storage.bucket(),
      key: `documents/final/${id}`,
      stagingKey: `documents/incoming/${id}`,
      size: dto.fileSizeBytes,
      mimeType: dto.mimeType,
      expiresAt: new Date(+(await at(ctx.tx)) + UPLOAD_TTL_SECONDS * 1000),
    };
    await ctx.tx.s3Object.create({
      data: {
        id,
        bucket: file.bucket,
        key: file.key,
        file_name: fileName,
        size: BigInt(file.size),
        content_type: file.mimeType,
        uploaded_by: ctx.actor.accountId,
        source_operation_id: ctx.operationId,
      },
    });
    await ctx.tx.privateDocument.create({
      data: {
        id,
        kind: dto.kind ?? 'CONTRACT',
        staging_key: file.stagingKey,
        expires_at: file.expiresAt,
      },
    });
    return {
      id,
      uploadUrl: await this.storage.sign(file),
      expiresAt: file.expiresAt.toISOString(),
    };
  }

  async confirmDocument(ctx: CriticalContext, rawId: string) {
    await this.access.staff(ctx);
    const id = uuid(rawId);
    await ctx.tx.$queryRaw`SELECT id FROM s3_objects WHERE id=${id}::uuid FOR UPDATE`;
    const document = await ctx.tx.privateDocument.findFirst({
      where: {
        id,
        kind: { in: [...DOCUMENT_KINDS] },
        file_ref: { uploaded_by: ctx.actor.accountId },
      },
      include: { file_ref: true },
    });
    if (!document) return fail(domainError('NOT_FOUND', 404));
    const file = document.file_ref;
    if (document.confirmed_at) return { id, status: 'VERIFIED' };
    if (file.status !== 'PENDING') return fail(domainError('UPLOAD_NOT_PENDING', 409));
    const sha256 = await this.storage.confirm({
      bucket: file.bucket,
      key: file.key,
      stagingKey: document.staging_key,
      size: Number(file.size),
      mimeType: file.content_type,
      expiresAt: document.expires_at,
    });
    const now = await at(ctx.tx);
    await ctx.tx.s3Object.update({
      where: { id },
      data: { status: 'VERIFIED', uploaded_at: now, verified_at: now, sha256 },
    });
    await ctx.tx.privateDocument.update({ where: { id }, data: { confirmed_at: now } });
    return { id, status: 'VERIFIED' };
  }

  // ---- contracts ----

  async register(ctx: CriticalContext, dto: RegisterContractDto) {
    const staff = await this.access.staff(ctx);
    const { tx } = ctx;
    const teacherId = dto.teacherId?.toLowerCase() ?? null;
    const studentId = dto.studentId?.toLowerCase() ?? null;
    const representativeId = dto.representativeId?.toLowerCase() ?? null;
    const withTeacher = dto.kind === 'TEACHER_OPERATOR' || dto.kind === 'TEACHER_FAMILY';
    const withFamily = dto.kind !== 'TEACHER_OPERATOR';
    if (
      withTeacher !== Boolean(teacherId) ||
      withFamily !== Boolean(studentId) ||
      withFamily !== Boolean(representativeId)
    )
      return fail(domainError('CONTRACT_PARTIES_INVALID', 422));
    if (!withFamily && !this.isDirector(ctx.actor)) return fail(domainError('FORBIDDEN', 403));
    if (studentId) await this.pupil(ctx, studentId);
    if (
      teacherId &&
      !(await tx.teacherAccount.findFirst({ where: { id: teacherId, deactivated_at: null } }))
    )
      return fail(domainError('NOT_FOUND', 404));

    const now = await at(tx);
    if (
      studentId &&
      representativeId &&
      !(await tx.studentRepresentativeLink.findFirst({
        where: {
          student_id: studentId,
          representative_id: representativeId,
          verification_status: 'VERIFIED',
          role: { in: ['PARENT', 'LEGAL_GUARDIAN'] },
          valid_from: { lte: now },
          OR: [{ valid_to: null }, { valid_to: { gt: now } }],
        },
      }))
    )
      return fail(domainError('REPRESENTATIVE_NOT_VERIFIED', 422));

    const documentId = await this.checkedFile(
      ctx,
      dto.documentId,
      dto.kind === 'DATA_CONSENT' ? 'CONSENT' : 'CONTRACT',
    );

    const revision = await tx.contractRevision.findFirst({
      where: { id: dto.revisionId, kind: dto.kind },
    });
    if (!revision) return fail(domainError('CONTRACT_REVISION_INVALID', 422));
    const validFrom = new Date(dto.validFrom);
    if (
      dto.signedOn < schoolDay.format(revision.published_at) ||
      dto.signedOn > schoolDay.format(validFrom) ||
      dto.signedOn > schoolDay.format(now)
    )
      return fail(domainError('CONTRACT_DATES_INVALID', 422));

    const operator =
      dto.kind === 'TEACHER_FAMILY'
        ? null
        : ((await tx.operatorVersion.findFirst({
            where: {
              valid_from: { lte: validFrom },
              OR: [{ valid_to: null }, { valid_to: { gt: validFrom } }],
            },
          })) ?? fail(domainError('OPERATOR_VERSION_MISSING', 409)));
    const sides = {
      kind: dto.kind,
      teacher_id: teacherId,
      student_id: studentId,
      representative_id: representativeId,
      operator_version_id: operator?.id ?? null,
    };
    if (await tx.contract.findFirst({ where: { ...sides, ended_at: null } }))
      return fail(domainError('CONTRACT_ALREADY_OPEN', 409));
    const created = await tx.contract.create({
      data: {
        ...sides,
        revision_id: revision.id,
        document_id: documentId,
        signed_on: new Date(dto.signedOn),
        valid_from: validFrom,
        checked_by_id: staff,
        source_operation_id: ctx.operationId,
      },
    });
    await this.accept(ctx, revision, dto.marks ?? [], { contract_id: created.id });
    return this.contractView(ctx, created.id, now);
  }

  /** What exactly was accepted: the text by its fingerprint, the marks, who and when. */
  async accept(
    ctx: CriticalContext,
    revision: ContractRevision,
    marks: string[],
    side: { contract_id: string } | { teacher_id: string },
  ) {
    if (!marks.every((x) => revision.marks.includes(x)))
      return fail(domainError('TERMS_MARKS_INVALID', 422));
    if (!revision.required_marks.every((x) => marks.includes(x)))
      return fail(domainError('TERMS_MARKS_REQUIRED', 422));
    return ctx.tx.termsAcceptance.create({
      data: {
        revision_id: revision.id,
        text_sha256: revision.text_sha256,
        marks,
        accepted_at: await at(ctx.tx),
        recorded_by_id: ctx.actor.accountId,
        source_operation_id: ctx.operationId,
        ...side,
      },
    });
  }

  private async latest(tx: Prisma.TransactionClient): Promise<Latest> {
    const rows = await tx.contractRevision.findMany({
      orderBy: [{ published_at: 'asc' }, { created_at: 'asc' }],
      select: { id: true, kind: true, locale: true },
    });
    return new Map(rows.map((row) => [line(row), row.id]));
  }

  private async contractView(ctx: CriticalContext, id: string, now: Date) {
    const row = await ctx.tx.contract.findUniqueOrThrow({ where: { id }, include });
    return contractView(row, now, await this.latest(ctx.tx));
  }

  /** A checked file that no contract uses yet. The director may take a file prepared by a manager. */
  async checkedFile(ctx: CriticalContext, id: string, kind: (typeof DOCUMENT_KINDS)[number]) {
    const document = await ctx.tx.privateDocument.findFirst({
      where: {
        id,
        kind,
        ...(this.isDirector(ctx.actor) ? {} : { file_ref: { uploaded_by: ctx.actor.accountId } }),
      },
      include: {
        contract: { select: { id: true } },
        ended_contract: { select: { id: true } },
        contract_revision: { select: { id: true } },
        executor_status: { select: { id: true } },
        payment_receipt_receipt_document: { select: { id: true } },
      },
    });
    if (!document) return fail(domainError('NOT_FOUND', 404));
    if (!document.confirmed_at) return fail(domainError('CONTRACT_DOCUMENT_NOT_VERIFIED', 409));
    if (
      document.contract ||
      document.ended_contract ||
      document.contract_revision ||
      document.executor_status ||
      document.payment_receipt_receipt_document.length
    )
      return fail(domainError('CONTRACT_DOCUMENT_USED', 409));
    return document.id;
  }

  /** The signed text and its sides stay; only the end is written. */
  async end(ctx: CriticalContext, rawId: string, dto: EndContractDto) {
    const staff = await this.access.staff(ctx);
    const id = uuid(rawId);
    const reason = string(dto.reason, 5, 500);
    await ctx.tx.$queryRaw`SELECT id FROM contracts WHERE id=${id}::uuid FOR UPDATE`;
    const row = await this.visible(ctx, id);
    const withdrawal = row.kind === 'DATA_CONSENT';
    if (row.kind !== 'TEACHER_FAMILY' && !withdrawal && !this.isDirector(ctx.actor))
      return fail(domainError('FORBIDDEN', 403));
    if (row.ended_at) return fail(domainError('CONTRACT_ALREADY_ENDED', 409));
    if (withdrawal && !dto.documentId)
      return fail(domainError('WITHDRAWAL_DOCUMENT_REQUIRED', 422));
    if (!withdrawal && (dto.documentId || dto.receivedAt))
      return fail(domainError('INVALID_INPUT', 422));
    const now = await at(ctx.tx);
    const received = dto.receivedAt ? new Date(dto.receivedAt) : now;
    if (dto.receivedAt && (received > now || received < row.valid_from))
      return fail(domainError('CONTRACT_DATES_INVALID', 422));
    await ctx.tx.contract.update({
      where: { id },
      data: {
        ended_at: row.valid_from > received ? row.valid_from : received,
        end_reason: reason,
        ended_by_id: staff,
        ...(dto.documentId
          ? { end_document_id: await this.checkedFile(ctx, dto.documentId, 'CONSENT') }
          : {}),
      },
    });
    return this.contractView(ctx, id, now);
  }

  withdrawals(actor: AccountContext, after?: string) {
    return this.read(actor, async (ctx) => {
      await this.access.staff(ctx, true);
      return this.page(
        ctx,
        { kind: 'DATA_CONSENT', ended_at: { not: null }, end_checked_at: null },
        after,
      );
    });
  }

  async checkWithdrawal(ctx: CriticalContext, rawId: string, dto: CheckWithdrawalDto) {
    const staff = await this.access.staff(ctx, true);
    const id = uuid(rawId);
    await ctx.tx.$queryRaw`SELECT id FROM contracts WHERE id=${id}::uuid FOR UPDATE`;
    const row = await ctx.tx.contract.findFirst({
      where: { id, kind: 'DATA_CONSENT', ended_at: { not: null } },
    });
    if (!row) return fail(domainError('NOT_FOUND', 404));
    if (row.end_checked_at) return fail(domainError('WITHDRAWAL_ALREADY_CHECKED', 409));
    const now = await at(ctx.tx);
    await ctx.tx.contract.update({
      where: { id },
      data: {
        end_checked_by_id: staff,
        end_checked_at: now,
        end_check_note: string(dto.note, 5, 500),
      },
    });
    return this.contractView(ctx, id, now);
  }

  private async visible(ctx: CriticalContext, id: string): Promise<Row> {
    const row = await ctx.tx.contract.findFirst({
      where: { id },
      include,
    });
    if (!row || (!row.student_id && !this.isDirector(ctx.actor)))
      return fail(domainError('NOT_FOUND', 404));
    if (row.student_id) await this.pupil(ctx, row.student_id);
    return row;
  }

  private async page(ctx: CriticalContext, where: Prisma.ContractWhereInput, after?: string) {
    const now = await at(ctx.tx);
    const rows = await ctx.tx.contract.findMany({
      where,
      include,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: PAGE + 1,
      ...(after ? { cursor: { id: after }, skip: 1 } : {}),
    });
    const latest = await this.latest(ctx.tx);
    return {
      items: rows.slice(0, PAGE).map((row) => contractView(row, now, latest)),
      next: rows.length > PAGE ? rows[PAGE - 1]!.id : null,
    };
  }

  list(actor: AccountContext, query: ContractsQueryDto) {
    return this.read(actor, async (ctx) => {
      await this.access.staff(ctx);
      const { studentId, teacherId, after } = query;
      if (Boolean(studentId) === Boolean(teacherId)) return fail(domainError('INVALID_INPUT', 422));
      if (teacherId && !this.isDirector(actor)) return fail(domainError('FORBIDDEN', 403));
      if (studentId) await this.pupil(ctx, studentId);
      return this.page(
        ctx,
        {
          ...(studentId ? { student_id: studentId } : { teacher_id: teacherId! }),
        },
        after,
      );
    });
  }

  listOwn(actor: AccountContext, teacherId: string, after?: string) {
    return this.read(actor, (ctx) => this.page(ctx, { teacher_id: teacherId }, after));
  }

  documentUrl(
    actor: AccountContext,
    requestId: string,
    rawId: string,
    { teacherId, withdrawal = false }: { teacherId?: string; withdrawal?: boolean } = {},
  ) {
    return this.transactions
      .runCritical(async (tx) => {
        const ctx = { actor, tx, requestId, operationId: '' };
        const id = uuid(rawId);
        if (teacherId) {
          if (!(await tx.contract.findFirst({ where: { id, teacher_id: teacherId } })))
            return fail(domainError('NOT_FOUND', 404));
        } else {
          await this.access.staff(ctx);
          await this.visible(ctx, id);
        }
        const row = await tx.contract.findUniqueOrThrow({ where: { id } });
        const documentId = withdrawal ? row.end_document_id : row.document_id;
        if (!documentId) return fail(domainError('NOT_FOUND', 404));
        return this.fileUrl(tx, actor, requestId, documentId);
      })
      .then(unwrap);
  }

  /** The caller has already checked that this person may open this file. */
  async fileUrl(
    tx: Prisma.TransactionClient,
    actor: AccountContext,
    requestId: string,
    documentId: string,
  ) {
    const file = await tx.s3Object.findUniqueOrThrow({ where: { id: documentId } });
    if (file.status !== 'VERIFIED') return fail(domainError('NOT_FOUND', 404));
    const now = await at(tx);
    const signingDate = new Date(Math.floor(+now / 1000) * 1000);
    const url = await this.storage.signRead({
      bucket: file.bucket,
      key: file.key,
      fileName: file.file_name ?? 'contract',
      canDownload: true,
      signingDate,
      expiresIn: READ_TTL_SECONDS,
    });
    await tx.fileAuditLog.create({
      data: {
        s3_object_id: file.id,
        action: 'DOWNLOAD',
        actor_id: actor.accountId,
        at: now,
        result: 'SUCCESS',
        request_id: requestId,
        event_key: `contract:document-url:${randomUUID()}`,
      },
    });
    return {
      url,
      expiresAt: new Date(+signingDate + READ_TTL_SECONDS * 1000).toISOString(),
    };
  }
}
