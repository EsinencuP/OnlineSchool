import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { read, type Request } from './client';
import type { Problem } from './errors';

/** Server data shared by the open screens: one request per key, refreshed after every command. */
export interface Loaded<T> {
  data: T | undefined;
  error: Problem | undefined;
  /** When the shown data came from the server. */
  at: number | undefined;
  busy: boolean;
}
interface Entry extends Loaded<unknown> {
  request?: Request<unknown>;
  round: number;
  users: number;
}
const EVERY_MS = 60_000;
const EMPTY: Loaded<never> = { data: undefined, error: undefined, at: undefined, busy: true };
const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());
const channel =
  typeof BroadcastChannel === 'function' ? new BroadcastChannel('school-data') : undefined;

export async function load(key: string): Promise<void> {
  const entry = entries.get(key);
  if (!entry?.request) return;
  const round = entry.round + 1;
  entries.set(key, { ...entry, round, busy: true });
  emit();
  const result = await read(entry.request);
  const current = entries.get(key);
  // A slower earlier answer never replaces a newer one.
  if (!current || current.round !== round) return;
  entries.set(key, {
    ...current,
    busy: false,
    ...(result.ok
      ? { data: result.value, error: undefined, at: Date.now() }
      : {
          error: result.error,
          // A denial or a missing record also takes back what was shown before it.
          ...([401, 403, 404].includes(result.error.status)
            ? { data: undefined, at: undefined }
            : {}),
        }),
  });
  emit();
}

export function refreshAll(announce = true) {
  for (const [key, entry] of entries)
    if (entry.users > 0) void load(key);
    else entries.delete(key);
  if (announce) channel?.postMessage('changed');
}
export function forgetAll() {
  for (const [key, entry] of entries)
    entries.set(key, { ...entry, ...EMPTY, round: entry.round + 1 });
  emit();
}
if (channel) channel.onmessage = () => refreshAll(false);

if (typeof window !== 'undefined') {
  const visible = () => document.visibilityState === 'visible' && refreshAll(false);
  window.addEventListener('online', () => refreshAll(false));
  document.addEventListener('visibilitychange', visible);
  window.setInterval(visible, EVERY_MS);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** The key names the request with all its parameters; null means nothing to load yet. */
export function useData<T>(
  key: string | null,
  request: Request<T>,
): Loaded<T> & { reload(): void } {
  const snapshot = useSyncExternalStore(subscribe, () => (key ? entries.get(key) : undefined));
  useEffect(() => {
    if (!key) return;
    const known = entries.get(key);
    entries.set(key, {
      ...(known ?? { ...EMPTY, round: 0, users: 0 }),
      request,
      users: (known?.users ?? 0) + 1,
    });
    void load(key);
    return () => {
      const entry = entries.get(key);
      if (entry) entries.set(key, { ...entry, users: entry.users - 1 });
    };
    // The key fully describes the request.
  }, [key]);
  const reload = useCallback(() => void (key && load(key)), [key]);
  return { ...((snapshot ?? EMPTY) as Loaded<T>), reload };
}

/** The oldest answer among the shown ones. */
export const useShownAt = () =>
  useSyncExternalStore(subscribe, () => {
    const times = [...entries.values()].flatMap((x) => (x.users > 0 && x.at ? [x.at] : []));
    return times.length ? Math.min(...times) : undefined;
  });
