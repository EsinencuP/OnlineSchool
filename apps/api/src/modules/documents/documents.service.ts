import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Temporal } from '@js-temporal/polyfill';
import { Prisma } from '@online-school/db';
import { ok } from '@online-school/shared';
import { AuditService } from '../../core/audit/audit.service.js';
import { domainError, fail, unwrap } from '../../core/errors/domain-error.js';
import type { AccountContext, CriticalContext } from '../../core/http.js';
import { TransactionService } from '../../core/transaction/transaction.service.js';
import { FinanceAccess } from '../finance/finance-access.service.js';
import { at } from '../finance/finance-common.js';
import { string, uuid } from '../identity/input.js';
import { ExecutorsService } from '../onboarding/executors.service.js';
import { schoolDay } from '../purchases/purchase-view.js';
import { PurchasesService } from '../purchases/purchases.service.js';
import { PrivateUploads, READ_TTL_SECONDS } from '../storage/private-uploads.service.js';
import {
  DOCUMENT_KINDS,
  DOCUMENT_LOCALES,
  documentNumber,
  documentSeal,
  shortCode,
  SUGGESTED,
} from './document-data.js';
import type {
  DocumentData,
  DocumentKind,
  DocumentLocale,
  LessonResult,
  TemplateContent,
} from './document-data.js';
import type {
  DocumentsQueryDto,
  DocumentTemplateDto,
  IssuedDocumentDto,
  IssueDocumentDto,
  PublishTemplateDto,
} from './documents.dto.js';

type Tx = Prisma.TransactionClient;
const PAGE = 25;
const include = {
  template: { select: { version: true } },
  issued_by: { select: { full_name: true } },
  issued_document_file_document: { select: { locale: true } },
} satisfies Prisma.IssuedDocumentInclude;
type Row = Prisma.IssuedDocumentGetPayload<{ include: typeof include }>;

/** Weekends do not count; public holidays are left to the manager. */
function workingDays(from: string, days: number): string {
  let day = Temporal.PlainDate.from(from);
  for (let left = days; left > 0;) {
    day = day.add({ days: 1 });
    if (day.dayOfWeek < 6) left--;
  }
  return day.toString();
}

/**
 * Papers for the family. The party is the teacher from the contract; the platform is named only as the operator.
 * The row keeps every fact, so the same file can be made again at any time.
 */
@Injectable()
export class DocumentsService {
  constructor(
    private readonly transactions: TransactionService,
    private readonly access: FinanceAccess,
    private readonly purchases: PurchasesService,
    private readonly executors: ExecutorsService,
    private readonly storage: PrivateUploads,
    private readonly audit: AuditService,
  ) {}

  private read<T>(actor: AccountContext, work: (ctx: CriticalContext) => Promise<T>): Promise<T> {
    return this.transactions
      .runReadOnly(async (tx) => ok(await work({ tx, actor, requestId: '', operationId: '' })))
      .then(unwrap);
  }

  // ---- templates ----

  templates(actor: AccountContext) {
    return this.read(actor, async ({ tx }) => ({
      items: await Promise.all(DOCUMENT_KINDS.map((kind) => this.template(tx, kind))),
    }));
  }
  private latest(tx: Tx, kind: DocumentKind) {
    return tx.documentTemplate.findFirst({
      where: { kind },
      orderBy: { version: 'desc' },
      include: { published_by: { select: { full_name: true } } },
    });
  }
  private async template(tx: Tx, kind: DocumentKind): Promise<DocumentTemplateDto> {
    const row = await this.latest(tx, kind);
    const content = (row?.content as TemplateContent | undefined) ?? SUGGESTED[kind];
    return {
      kind,
      version: row?.version ?? 0,
      ro: content.ro,
      ru: content.ru,
      validDays: content.validDays,
      retentionYears: row?.retention_years ?? null,
      publishedAt: row?.published_at.toISOString() ?? null,
      publishedBy: row?.published_by.full_name ?? null,
    };
  }
  async publish(ctx: CriticalContext, dto: PublishTemplateDto): Promise<DocumentTemplateDto> {
    const staff = await this.access.staff(ctx, true);
    await ctx.tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`template:${dto.kind}`}))`;
    const current = (await this.latest(ctx.tx, dto.kind))?.version ?? 0;
    if (current !== dto.expectedVersion) return fail(domainError('VERSION_CONFLICT', 409));
    const text = (value: string, max: number) => string(value, 5, max);
    const content: TemplateContent = {
      ro: { intro: text(dto.ro.intro, 1500), note: text(dto.ro.note, 3000) },
      ru: { intro: text(dto.ru.intro, 1500), note: text(dto.ru.note, 3000) },
      validDays: dto.kind === 'PAYMENT_DETAILS' ? dto.validDays! : null,
    };
    await ctx.tx.documentTemplate.create({
      data: {
        id: randomUUID(),
        kind: dto.kind,
        version: current + 1,
        content: content as unknown as Prisma.InputJsonObject,
        retention_years: dto.retentionYears ?? null,
        published_by_id: staff,
        published_at: await at(ctx.tx),
        source_operation_id: ctx.operationId,
      },
    });
    return this.template(ctx.tx, dto.kind);
  }

  // ---- issue ----

  async issue(ctx: CriticalContext, input: IssueDocumentDto): Promise<IssuedDocumentDto> {
    const { tx } = ctx;
    const dto = { ...input, receiptId: input.receiptId && uuid(input.receiptId) };
    if (dto.kind !== 'PAYMENT_CONFIRMATION' && dto.receiptId)
      return fail(domainError('INVALID_INPUT', 422));
    const receiptId = dto.receiptId ?? null;
    const staff = await this.access.staff(ctx);
    const id = uuid(dto.purchaseId);
    await this.access.subscription(ctx, id);
    // Two people asking for the same paper get one number.
    await tx.$queryRaw`SELECT id FROM subscriptions WHERE id=${id}::uuid FOR UPDATE`;
    const template = await this.latest(tx, dto.kind);
    if (!template) return fail(domainError('DOCUMENT_TEMPLATE_REQUIRED', 409));
    const now = await at(tx);
    const { data, contractId, studentId, teacherId } = await this.facts(
      ctx,
      dto,
      template.content as TemplateContent,
      now,
    );
    const seal = documentSeal(data);
    const last = await tx.issuedDocument.findFirst({
      where: { subscription_id: id, kind: dto.kind, payment_id: receiptId },
      orderBy: { issued_at: 'desc' },
      include,
    });
    if (last && last.data_sha256 === seal && last.template_id === template.id)
      return this.view(last);
    const row = await tx.issuedDocument.create({
      data: {
        id: randomUUID(),
        kind: dto.kind,
        // The database counts the number; these values are replaced before the row is written.
        series: '',
        year: 0,
        number: 0,
        template_id: template.id,
        contract_id: contractId,
        subscription_id: id,
        payment_id: receiptId,
        student_id: studentId,
        teacher_id: teacherId,
        data: data as unknown as Prisma.InputJsonObject,
        data_sha256: seal,
        retain_until: template.retention_years
          ? new Date(
              Temporal.PlainDate.from(schoolDay(now))
                .add({ years: template.retention_years })
                .toString(),
            )
          : null,
        issued_by_id: staff,
        issued_at: now,
        source_operation_id: ctx.operationId,
      },
      include,
    });
    return this.view(row);
  }

  private async facts(
    ctx: CriticalContext,
    dto: Pick<IssueDocumentDto, 'kind' | 'purchaseId'> & { receiptId?: string | undefined },
    template: TemplateContent,
    now: Date,
  ) {
    const { tx } = ctx;
    const sale = await this.purchases.view(ctx, dto.purchaseId);
    const contract = await tx.contract.findUniqueOrThrow({
      where: { id: sale.contractId },
      include: { representative_ref: { select: { full_name: true } } },
    });
    const teacherId = contract.teacher_id!;
    const status = await tx.teacherExecutorStatus.findFirst({
      where: { teacher_id: teacherId, decision: 'VERIFIED', valid_from: { lte: now } },
      orderBy: { valid_from: 'desc' },
    });
    const operator = await tx.operatorVersion.findFirst({
      where: { valid_from: { lte: now }, OR: [{ valid_to: null }, { valid_to: { gt: now } }] },
      orderBy: { valid_from: 'desc' },
    });
    if (!operator || !status) return fail(domainError('EXECUTOR_NOT_VERIFIED', 409));
    const signedOn = contract.signed_on.toISOString().slice(0, 10);
    const code = shortCode(sale.student.id);
    const data: DocumentData = {
      schemaVersion: 1,
      operator: {
        name: operator.legal_name,
        form: operator.legal_form,
        registration: operator.registration_number,
      },
      executor: {
        name: sale.teacher.name,
        form: status.legal_form,
        registration: status.registration_number,
      },
      contract: { ref: shortCode(contract.id), signedOn },
      payer: contract.representative_ref?.full_name ?? '',
      pupil: { name: sale.student.name, code },
      subject: sale.subject.name,
      currency: sale.currency,
      lessons: sale.lessons,
      listPrice: sale.listLessonPrice,
      lessonPrice: sale.lessonPrice,
      price: sale.price,
      paid: sale.paid,
      due: sale.due,
    };
    const rights = () => ({
      opened: sale.opened,
      later: Math.max(sale.lessons - sale.opened, 0),
      used: sale.opened - sale.remaining,
      remaining: sale.remaining,
      useUntil: sale.expiresAt && schoolDay(new Date(sale.expiresAt)),
    });
    if (dto.kind === 'PAYMENT_DETAILS') {
      if (['PAID', 'CLOSED'].includes(sale.state)) return fail(domainError('NOTHING_TO_PAY', 409));
      const account = (await this.executors.verified(tx, teacherId, now)).requisites;
      data.details = {
        beneficiary: account.beneficiary_name,
        bank: account.bank_name,
        account: account.account_number,
        // A bank statement carries codes, not the name of a child.
        purpose: `Plata lecțiilor conform contractului nr. ${data.contract.ref} din ${signedOn}, codul elevului ${code}`,
        validUntil: workingDays(schoolDay(now), template.validDays ?? 5),
      };
    } else if (dto.kind === 'PAYMENT_CONFIRMATION') {
      const receipt = sale.receipts.find((r) => r.id === dto.receiptId);
      if (!receipt) return fail(domainError('NOT_FOUND', 404));
      if (receipt.state !== 'VERIFIED') return fail(domainError('RECEIPT_NOT_VERIFIED', 409));
      data.receipt = {
        paidOn: receipt.paidOn,
        bankRef: receipt.bankOperationRef,
        payer: receipt.payer.name,
        amount: receipt.amount,
      };
      data.rights = rights();
    } else {
      data.rights = rights();
      const used = await tx.$queryRaw<{ at: Date; result: LessonResult }[]>`
        SELECT coalesce(o.actual_started_at,l.scheduled_at) AS at,
          CASE c.basis::text WHEN 'NO_SHOW' THEN 'NO_SHOW' WHEN 'LATE_CANCELLATION' THEN 'LATE_CANCELLATION' ELSE 'HELD' END AS result
        FROM paid_rights r JOIN entitlement_consumptions c ON c.paid_right_id=r.id AND c.cancelled_at IS NULL
        JOIN lesson_occurrences l ON l.id=c.lesson_occurrence_id
        LEFT JOIN lesson_actual_outcomes o ON o.lesson_occurrence_id=l.id
        WHERE r.subscription_id=${sale.id}::uuid ORDER BY 1,l.id`;
      data.history = used.map((l) => ({ at: l.at.toISOString(), result: l.result }));
    }
    return { data, contractId: contract.id, studentId: sale.student.id, teacherId };
  }

  // ---- reading ----

  list(actor: AccountContext, query: DocumentsQueryDto) {
    return this.read(actor, async (ctx) => {
      const page = query.page ?? 1;
      const where: Prisma.IssuedDocumentWhereInput = {
        student: await this.purchases.portfolio(ctx),
        ...(query.studentId ? { student_id: query.studentId } : {}),
        ...(query.purchaseId ? { subscription_id: query.purchaseId } : {}),
        ...(query.kind ? { kind: query.kind } : {}),
      };
      const [total, rows] = [
        await ctx.tx.issuedDocument.count({ where }),
        await ctx.tx.issuedDocument.findMany({
          where,
          include,
          orderBy: [{ issued_at: 'desc' }, { id: 'desc' }],
          take: PAGE,
          skip: (page - 1) * PAGE,
        }),
      ];
      return { items: rows.map((row) => this.view(row)), total, page, pageSize: PAGE };
    });
  }
  get(actor: AccountContext, id: string) {
    return this.read(actor, async (ctx) => this.view(await this.row(ctx, id)));
  }
  private async row(ctx: CriticalContext, id: string): Promise<Row> {
    const row = await ctx.tx.issuedDocument.findUnique({ where: { id: uuid(id) }, include });
    if (!row) return fail(domainError('NOT_FOUND', 404));
    await this.access.student(ctx, row.student_id);
    return row;
  }
  file(actor: AccountContext, requestId: string, id: string, locale: string) {
    return this.transactions
      .runCritical(async (tx) => {
        const ctx = { tx, actor, requestId, operationId: '' };
        const row = await this.row(ctx, id);
        const file = await tx.issuedDocumentFile.findUnique({
          where: { document_id_locale: { document_id: row.id, locale } },
        });
        if (!file) return fail(domainError('DOCUMENT_NOT_READY', 409));
        const signingDate = new Date(Math.floor(+(await at(tx)) / 1000) * 1000);
        await this.audit.record(
          {
            actor_kind: 'ACCOUNT',
            actor_id: actor.accountId,
            action: 'DOCUMENT_OPENED',
            resource_type: 'IssuedDocument',
            resource_id: row.id,
            result: 'SUCCESS',
            request_id: requestId,
            source_operation_id: requestId,
            event_key: `document-opened:${row.id}:${requestId}`,
          },
          tx,
        );
        return {
          url: await this.storage.signRead({
            bucket: file.bucket,
            key: file.object_key,
            fileName: `${documentNumber(row)}-${locale}.pdf`,
            canDownload: true,
            signingDate,
            expiresIn: READ_TTL_SECONDS,
          }),
          expiresAt: new Date(+signingDate + READ_TTL_SECONDS * 1000).toISOString(),
        };
      })
      .then(unwrap);
  }
  private view(row: Row): IssuedDocumentDto {
    const data = row.data as unknown as DocumentData;
    return {
      id: row.id,
      kind: row.kind as DocumentKind,
      number: documentNumber(row),
      issuedAt: row.issued_at.toISOString(),
      issuedBy: row.issued_by.full_name,
      purchaseId: row.subscription_id,
      receiptId: row.payment_id,
      studentId: row.student_id,
      student: data.pupil.name,
      executor: data.executor.name,
      subject: data.subject,
      price: data.price,
      paid: data.paid,
      currency: data.currency,
      validUntil: data.details?.validUntil ?? null,
      retainUntil: row.retain_until?.toISOString().slice(0, 10) ?? null,
      templateVersion: row.template.version,
      files: DOCUMENT_LOCALES.filter((locale) =>
        row.issued_document_file_document.some((file) => file.locale === locale),
      ) as DocumentLocale[],
    };
  }
}
