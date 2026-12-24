import { getCsrfToken } from '@online-school/api-contracts';
import type { ClientError, SchoolRequestOptions } from '@online-school/api-contracts';
import type { Result } from '@online-school/shared';
import { toProblem, type Problem } from './errors';

/** The only way the cabinets talk to the server. */
export type Request<T> = (options: SchoolRequestOptions) => Promise<Result<T, ClientError>>;
export type Outcome<T> = { ok: true; value: T } | { ok: false; error: Problem };

const TIMEOUT_MS = 30_000;
const WRONG_SECRET = ['CURRENT_PASSWORD_INVALID', 'INVALID_CREDENTIALS'];
let expired: (() => void) | undefined;
export function onSessionExpired(handler: (() => void) | undefined) {
  expired = handler;
}

const options = (signal?: AbortSignal): SchoolRequestOptions => ({
  credentials: 'include',
  cache: 'no-store',
  signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(TIMEOUT_MS)]),
});

function settle<T>(result: Result<T, ClientError>, operation: 'read' | 'write'): Outcome<T> {
  if (result.ok) return result;
  if (result.error.status === 401 && !WRONG_SECRET.includes(result.error.code)) expired?.();
  return { ok: false, error: toProblem(result.error, operation) };
}

export async function read<T>(request: Request<T>, signal?: AbortSignal): Promise<Outcome<T>> {
  return settle(await request(options(signal)), 'read');
}

/** Never repeats a command by itself: the caller keeps the key and decides. */
export async function write<T>(request: Request<T>, key: string): Promise<Outcome<T>> {
  const token = settle(await getCsrfToken(options()), 'read');
  if (!token.ok) return { ok: false, error: { ...token.error, notSent: true } };
  return settle(
    await request({
      ...options(),
      headers: { 'X-CSRF-Token': token.value.csrfToken, 'Idempotency-Key': key },
    }),
    'write',
  );
}
