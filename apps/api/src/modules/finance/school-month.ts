import { randomUUID } from 'node:crypto';
import { Temporal } from '@js-temporal/polyfill';
import type { FinancialPeriod, Prisma } from '@online-school/db';

export type SchoolMonth = { key: string; from: Date; to: Date };

/** Calendar month in the school's own time zone: 23:30 UTC on the 31st is already the 1st here. */
export function schoolMonth(time: Date, shift = 0): SchoolMonth {
  const zone = process.env.SCHOOL_TIMEZONE ?? 'Europe/Chisinau';
  const first = Temporal.Instant.fromEpochMilliseconds(+time)
    .toZonedDateTimeISO(zone)
    .toPlainDate()
    .with({ day: 1 })
    .add({ months: shift });
  const midnight = (day: Temporal.PlainDate) =>
    new Date(day.toZonedDateTime({ timeZone: zone, plainTime: '00:00' }).epochMilliseconds);
  return {
    key: first.toString().slice(0, 7),
    from: midnight(first),
    to: midnight(first.add({ months: 1 })),
  };
}

/**
 * The first of the month must not stop the work, so a missing month opens by itself. A closed month is
 * never reopened, and periods with other bounds chosen earlier by a director are only complemented.
 */
export async function openSchoolMonth(
  tx: Prisma.TransactionClient,
  time: Date,
): Promise<FinancialPeriod | null> {
  const covering = () =>
    tx.financialPeriod.findFirst({ where: { starts_at: { lte: time }, ends_at: { gt: time } } });
  if (await covering()) return null;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('financial_periods'))`;
  if (await covering()) return null;
  const month = schoolMonth(time);
  const before = await tx.financialPeriod.findFirst({
    where: { ends_at: { gt: month.from, lte: time } },
    orderBy: { ends_at: 'desc' },
    select: { ends_at: true },
  });
  const after = await tx.financialPeriod.findFirst({
    where: { starts_at: { gt: time, lt: month.to } },
    orderBy: { starts_at: 'asc' },
    select: { starts_at: true },
  });
  const operationId = randomUUID();
  const row = await tx.financialPeriod.create({
    data: {
      starts_at: before?.ends_at ?? month.from,
      ends_at: after?.starts_at ?? month.to,
      source_operation_id: operationId,
    },
  });
  await tx.auditEvent.create({
    data: {
      actor_kind: 'SYSTEM',
      system_actor_ref: 'financial-month',
      action: 'finance.period-opened',
      resource_type: 'FinancialPeriod',
      resource_id: row.id,
      result: 'SUCCESS',
      request_id: operationId,
      source_operation_id: operationId,
      event_key: `finance.period-opened:${row.id}`,
      metadata: { month: month.key },
    },
  });
  return row;
}
