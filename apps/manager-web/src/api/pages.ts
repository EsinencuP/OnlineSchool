import type { ClientError } from '@online-school/api-contracts';
import { ok, type Result } from '@online-school/shared';

type Answer<T> = Promise<Result<T, ClientError>>;
/** `more` means that the list was cut here: the screen has to say so. */
export interface Whole<T> {
  items: T[];
  more: boolean;
}

/** A queue of work or a personal history is only useful as a whole, the API gives it by pages. */
export async function byCursor<T>(
  page: (cursor: { cursor?: string }) => Answer<{ items: T[]; nextCursor: string | null }>,
  most = 4,
): Answer<Whole<T>> {
  const items: T[] = [];
  let cursor: string | null = null;
  for (let i = 0; i < most; i++) {
    const result = await page(cursor ? { cursor } : {});
    if (!result.ok) return result;
    items.push(...result.value.items);
    cursor = result.value.nextCursor;
    if (!cursor) break;
  }
  return ok({ items, more: cursor !== null });
}

/** The same for lists with numbered pages. */
export async function byNumber<T, P extends { items: T[]; total: number }>(
  page: (page: number) => Answer<P & { items: T[] }>,
  most = 10,
): Answer<P & Whole<T>> {
  const first = await page(1);
  if (!first.ok) return first;
  const items = [...first.value.items];
  for (let i = 2; i <= most && items.length < first.value.total; i++) {
    const next = await page(i);
    if (!next.ok) return next;
    if (!next.value.items.length) break;
    items.push(...next.value.items);
  }
  return ok({ ...first.value, items, more: items.length < first.value.total });
}
