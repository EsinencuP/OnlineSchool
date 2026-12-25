import { describe, expect, it } from 'vitest';
import type { Outcome, Request } from './client';
import { createCommand } from './command';
import type { Problem } from './errors';

const refusal = (x: Partial<Problem>): Outcome<never> => ({
  ok: false,
  error: { code: 'X', status: 0, message: '', fields: [], unknown: false, ...x },
});
const LOST = refusal({ unknown: true });
const request = (() => {}) as unknown as Request<string>;

/** Runs the same input against the scripted answers and returns the keys that were used. */
async function keys(...answers: Outcome<never>[]) {
  const used: string[] = [];
  const run = createCommand(async (_, key) => {
    used.push(key);
    return answers[used.length - 1] as never;
  });
  while (used.length < answers.length) await run({ amount: 1 }, request);
  return used;
}

describe('command key', () => {
  it.each([
    ['the token could not be fetched', refusal({ notSent: true })],
    ['the session had ended', refusal({ status: 401 })],
    ['the token was refused', refusal({ status: 403 })],
    ['there were too many requests', refusal({ status: 429 })],
  ])('stays the same after a lost answer when %s', async (_, between) => {
    const [first, second, third] = await keys(LOST, between, LOST);
    expect(second).toBe(first);
    expect(third).toBe(first);
  });

  it('changes after a refusal that answers the command', async () => {
    const [first, second, third] = await keys(LOST, refusal({ status: 409 }), LOST);
    expect(second).toBe(first);
    expect(third).not.toBe(first);
  });

  it('does not send different input while the earlier attempt is open', async () => {
    let sent = 0;
    const run = createCommand(async () => (sent++, sent === 1 ? LOST : refusal({ notSent: true })));
    await run({ amount: 1 }, request);
    await run({ amount: 1 }, request);
    expect(await run({ amount: 2 }, request)).toMatchObject({
      error: { code: 'PREVIOUS_UNKNOWN' },
    });
    expect(sent).toBe(2);
  });
});
