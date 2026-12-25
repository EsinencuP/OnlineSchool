import { err, ok } from '@online-school/shared';
import { describe, expect, it } from 'vitest';
import { byCursor, byNumber } from './pages';

const refusal = { status: 503, code: 'DATABASE_ERROR', message: '' } as never;
const numbered = (total: number, size: number) => (page: number) =>
  Promise.resolve(
    ok({
      items: Array.from({ length: total }, (_, i) => i).slice((page - 1) * size, page * size),
      total,
      unreadCount: 7,
    }),
  );

describe('lists by pages', () => {
  it('reads numbered pages to the end and keeps the other fields of the answer', async () => {
    const whole = await byNumber(numbered(60, 25));
    expect(whole).toMatchObject({ ok: true, value: { total: 60, unreadCount: 7, more: false } });
    expect(whole.ok && whole.value.items).toHaveLength(60);
  });
  it('says that the list is cut when the limit of pages is reached', async () => {
    const cut = await byNumber(numbered(60, 25), 2);
    expect(cut.ok && [cut.value.items.length, cut.value.more]).toEqual([50, true]);
    const long = await byCursor(() => Promise.resolve(ok({ items: [1], nextCursor: 'x' })), 3);
    expect(long.ok && [long.value.items.length, long.value.more]).toEqual([3, true]);
  });
  it('fails as a whole when one page fails', async () => {
    const page = (n: number) => (n === 1 ? numbered(60, 25)(1) : Promise.resolve(err(refusal)));
    expect((await byNumber(page)).ok).toBe(false);
  });
});
