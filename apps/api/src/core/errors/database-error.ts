import { Prisma } from '@online-school/db';
import { domainError } from './domain-error.js';
import type { DomainError } from './domain-error.js';

type DriverError = { cause?: { originalCode?: string } };
/** PostgreSQL state of a failure. What fails at COMMIT comes from the driver without Prisma's wrapper. */
export function sqlState(error: unknown): string | undefined {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2034') return '40001';
    const meta = error.meta as { code?: string; driverAdapterError?: DriverError } | undefined;
    return meta?.code ?? meta?.driverAdapterError?.cause?.originalCode;
  }
  if (error instanceof Error && error.name === 'DriverAdapterError')
    return (error as DriverError).cause?.originalCode;
  return undefined;
}
/** Nothing was saved because of a concurrent change: the same work may be done again. */
export const isConflict = (error: unknown) => ['40001', '40P01'].includes(sqlState(error) ?? '');

export function databaseError(error: unknown): DomainError {
  return isConflict(error)
    ? { ...domainError('TRANSACTION_CONFLICT', 503), retryable: true }
    : domainError('DATABASE_ERROR', 503);
}
