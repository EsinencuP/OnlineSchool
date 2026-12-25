import { useCallback, useRef, useState } from 'react';
import { write, type Outcome, type Request } from './client';
import { refreshAll } from './data';
import { answersKey, type Problem } from './errors';
import { notify } from './toasts';

type Send = <T>(request: Request<T>, key: string) => Promise<Outcome<T>>;
const CHANGED: Problem = {
  code: 'PREVIOUS_UNKNOWN',
  status: 0,
  fields: [],
  unknown: true,
  message:
    'Прошлая отправка ещё не подтверждена. Обновите страницу и проверьте, прошла ли она, прежде чем отправлять другое.',
};

/**
 * One command of one form. A second click while it runs is ignored. After a lost answer the same
 * input goes with the same key, so the server returns the first result instead of a second operation.
 */
export function createCommand(send: Send = write) {
  let key = crypto.randomUUID();
  let intent: string | undefined;
  let unresolved = false;
  let running = false;
  return async function run<T>(input: unknown, request: Request<T>): Promise<Outcome<T> | null> {
    if (running) return null;
    const next = JSON.stringify(input) ?? '';
    if (intent !== undefined && intent !== next) {
      if (unresolved) return { ok: false, error: CHANGED };
      key = crypto.randomUUID();
    }
    intent = next;
    running = true;
    try {
      const result = await send(request, key);
      // An unanswered attempt stays open until the server answers for this very key.
      unresolved =
        !result.ok && (result.error.unknown || (unresolved && !answersKey(result.error)));
      if (!unresolved) {
        key = crypto.randomUUID();
        intent = undefined;
      }
      return result;
    } finally {
      running = false;
    }
  };
}

export function useCommand() {
  const command = useRef<ReturnType<typeof createCommand>>();
  command.current ??= createCommand();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Problem>();
  const run = useCallback(
    async <T>(input: unknown, request: Request<T>, done?: string): Promise<T | undefined> => {
      setBusy(true);
      const result = await command.current!(input, request);
      if (!result) return undefined;
      setBusy(false);
      setError(result.ok ? undefined : result.error);
      // A refusal often means that somebody else was faster: show the fresh state too.
      refreshAll();
      if (!result.ok) return undefined;
      if (done) notify(done);
      return result.value;
    },
    [],
  );
  const clear = useCallback(() => setError(undefined), []);
  return { busy, error, run, clear };
}
export type Command = ReturnType<typeof useCommand>;
