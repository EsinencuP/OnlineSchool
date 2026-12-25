import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

/** Filters, tabs and the opened card live in the address, so a link shows the same screen. */
export function useUrl() {
  const [params, setParams] = useSearchParams();
  const get = useCallback((name: string) => params.get(name) ?? '', [params]);
  const set = useCallback(
    (changes: Record<string, string | null>) =>
      setParams(
        (before) => {
          const next = new URLSearchParams(before);
          for (const [name, value] of Object.entries(changes))
            if (value) next.set(name, value);
            else next.delete(name);
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );
  return { get, set };
}

/** Request parameters without empty values. */
export const query = <T extends Record<string, unknown>>(input: T): T =>
  Object.fromEntries(Object.entries(input).filter(([, v]) => v !== '' && v !== undefined)) as T;
