-- Draft. PostgreSQL cannot use a new enum value in the transaction that adds it, so these go first.
ALTER TYPE "AccrualRateBasis" ADD VALUE 'POINTS_LINEAR';          -- 200 + 5 per point
ALTER TYPE "AccrualRateBasis" ADD VALUE 'FIXED_LATE_CANCELLATION'; -- 200, points ignored
ALTER TYPE "ConsumptionBasis" ADD VALUE 'LATE_CANCELLATION';
ALTER TYPE "ConsumptionBasis" ADD VALUE 'NO_SHOW';
ALTER TYPE "LedgerAccountType" ADD VALUE 'COMMISSION_RECEIVABLE';
ALTER TYPE "LedgerAccountType" ADD VALUE 'COMMISSION_REVENUE';
