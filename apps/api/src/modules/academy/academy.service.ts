import { Injectable } from '@nestjs/common';
import type { AcademyHours, Prisma } from '@online-school/db';
import { ok } from '@online-school/shared';
import { domainError, fail, unwrap } from '../../core/errors/domain-error.js';
import type { CriticalContext } from '../../core/http.js';
import { TransactionService } from '../../core/transaction/transaction.service.js';
import { FinanceAccess } from '../finance/finance-access.service.js';
import { at } from '../finance/finance-common.js';
import { string, uuid } from '../identity/input.js';
import type { PublishHoursDto, SubjectStateDto, WorkingDayDto } from './academy.dto.js';

export const ACADEMY_TIMEZONE = 'Europe/Chisinau';
type Day = Omit<WorkingDayDto, 'day'> | null;
const days = (row: AcademyHours): WorkingDayDto[] =>
  (row.week as Day[]).flatMap((x, index) => (x ? [{ day: index + 1, ...x }] : []));
const subjectSelect = (now: Date) =>
  ({
    id: true,
    code: true,
    name: true,
    category: true,
    archived_at: true,
    _count: {
      select: {
        t03_studentsubjectenrollment_subject_id: {
          where: {
            status: 'ACTIVE',
            valid_from: { lte: now },
            OR: [{ valid_to: null }, { valid_to: { gt: now } }],
          },
        },
      },
    },
  }) satisfies Prisma.SubjectSelect;
const subjectView = (
  row: Prisma.SubjectGetPayload<{ select: ReturnType<typeof subjectSelect> }>,
) => ({
  id: row.id,
  code: row.code,
  name: row.name,
  category: row.category,
  closedAt: row.archived_at?.toISOString() ?? null,
  pupils: row._count.t03_studentsubjectenrollment_subject_id,
});

/** What the director sets up for the whole academy. A change has a date and never touches the past. */
@Injectable()
export class AcademyService {
  constructor(
    private readonly transactions: TransactionService,
    private readonly access: FinanceAccess,
  ) {}

  private async read<T>(work: (tx: Prisma.TransactionClient, now: Date) => Promise<T>) {
    return unwrap(
      await this.transactions.runReadOnly(async (tx) => ok(await work(tx, await at(tx)))),
    );
  }

  subjects() {
    return this.read(async (tx, now) => ({
      items: (
        await tx.subject.findMany({
          select: subjectSelect(now),
          orderBy: [{ category: 'asc' }, { name: 'asc' }],
        })
      ).map(subjectView),
    }));
  }

  /** Closing stops new leads and pupils; those who already study keep their lessons. */
  async setSubjectState(ctx: CriticalContext, rawId: string, dto: SubjectStateDto) {
    const { tx } = ctx;
    await this.access.staff(ctx, true);
    const id = uuid(rawId);
    const now = await at(tx);
    const changed = await tx.subject.updateMany({
      where: { id, archived_at: dto.open ? { not: null } : null },
      data: { archived_at: dto.open ? null : now },
    });
    const row = await tx.subject.findUnique({ where: { id }, select: subjectSelect(now) });
    if (!row) return fail(domainError('NOT_FOUND', 404));
    if (!changed.count) return fail(domainError('SUBJECT_STATE_UNCHANGED', 409));
    return subjectView(row);
  }

  hours() {
    return this.read(async (tx, now) => {
      const rows = await tx.academyHours.findMany({ orderBy: { valid_from: 'desc' }, take: 50 });
      const current = rows.find((x) => x.valid_from <= now);
      return { items: rows.map((row) => this.version(row, now, current)) };
    });
  }

  private version(row: AcademyHours, now: Date, current: AcademyHours | undefined) {
    return {
      id: row.id,
      days: days(row),
      validFrom: row.valid_from.toISOString(),
      basis: row.basis,
      status: row.valid_from > now ? 'SCHEDULED' : row.id === current?.id ? 'ACTIVE' : 'ENDED',
    };
  }

  async publishHours(ctx: CriticalContext, dto: PublishHoursDto) {
    const { tx } = ctx;
    const director = await this.access.staff(ctx, true);
    const now = await at(tx);
    const from = dto.validFrom ? new Date(dto.validFrom) : now;
    if (from < now) return fail(domainError('SETTING_DATE_IN_PAST', 422));
    const week: Day[] = Array.from({ length: 7 }, () => null);
    for (const { day, opens, closes } of dto.days) {
      if (week[day - 1] || opens >= closes) return fail(domainError('WORKING_HOURS_INVALID', 422));
      week[day - 1] = { opens, closes };
    }
    if (await tx.academyHours.count({ where: { valid_from: from } }))
      return fail(domainError('SETTING_DATE_TAKEN', 409));
    const row = await tx.academyHours.create({
      data: {
        valid_from: from,
        week: week as Prisma.InputJsonValue,
        basis: string(dto.basis, 5, 500),
        published_by_id: director,
        source_operation_id: ctx.operationId,
      },
    });
    return this.version(row, now, row);
  }

  academy() {
    return this.read(async (tx, now) => {
      const hours = await tx.academyHours.findFirst({
        where: { valid_from: { lte: now } },
        orderBy: { valid_from: 'desc' },
      });
      const operator = await tx.operatorVersion.findFirst({
        where: { valid_from: { lte: now }, OR: [{ valid_to: null }, { valid_to: { gt: now } }] },
        select: { legal_name: true },
      });
      return {
        operator: operator?.legal_name ?? null,
        timezone: ACADEMY_TIMEZONE,
        hours: hours ? days(hours) : [],
      };
    });
  }
}
