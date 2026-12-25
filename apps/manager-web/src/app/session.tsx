import { currentSession, deleteSession, type SessionResponse } from '@online-school/api-contracts';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { onSessionExpired, read, write } from '../api/client';
import { forgetAll, refreshAll } from '../api/data';
import type { Problem } from '../api/errors';
import { notify } from '../api/toasts';
import type { Role } from '../shared/Shell';

/** stage — the password is accepted, the second factor is not; expired — was open, now ended. */
export type SessionState =
  | { kind: 'loading' }
  | { kind: 'failed'; error: Problem }
  | { kind: 'guest' }
  | { kind: 'stage'; session: SessionResponse }
  | { kind: 'open' | 'expired'; session: SessionResponse; role: Role };

const CABINETS: [string, Role][] = [
  ['DIRECTOR', 'director'],
  ['MANAGER', 'manager'],
  ['TEACHER', 'teacher'],
  ['STUDENT', 'student'],
];
export const cabinetOf = (session: SessionResponse): Role | undefined =>
  CABINETS.find(([code]) => session.account.roles.some((x: string) => x === code))?.[1];
/** The server says which sessions may work without a second factor. */
export const complete = (session: SessionResponse) =>
  !session.recovery_only &&
  (session.mfa_completed ||
    Boolean(session.manager_password_only || session.password_only) ||
    cabinetOf(session) === 'student');

interface SessionApi {
  state: SessionState;
  accept: (session: SessionResponse) => void;
  reload: () => Promise<void>;
  signOut: () => Promise<void>;
}
const Context = createContext<SessionApi | null>(null);
export function useSession() {
  const value = useContext(Context);
  if (!value) throw new Error('Session is used outside its provider');
  return value;
}
const channel =
  typeof BroadcastChannel === 'function' ? new BroadcastChannel('school-session') : undefined;
const accountOf = (state: SessionState) =>
  state.kind === 'open' || state.kind === 'expired' ? state.session.account.id : undefined;

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ kind: 'loading' });
  const latest = useRef(state);
  latest.current = state;

  const accept = useCallback((session: SessionResponse) => {
    const known = accountOf(latest.current);
    if (known && known !== session.account.id) {
      // Another person: nothing typed or shown for the previous one may stay.
      window.location.replace('/');
      return;
    }
    const role = cabinetOf(session);
    if (!complete(session) || !role) {
      setState({ kind: 'stage', session });
      return;
    }
    if (latest.current.kind !== 'open') channel?.postMessage(session.account.id);
    setState({ kind: 'open', session, role });
    refreshAll(false);
  }, []);

  const reload = useCallback(async () => {
    const result = await read((o) => currentSession(o));
    if (result.ok) accept(result.value);
    else
      setState((x) =>
        accountOf(x)
          ? x
          : result.error.status === 401
            ? { kind: 'guest' }
            : { kind: 'failed', error: result.error },
      );
  }, [accept]);

  useEffect(() => {
    onSessionExpired(() => {
      const now = latest.current;
      if (now.kind !== 'open') return;
      forgetAll();
      setState({ ...now, kind: 'expired' });
    });
    void reload();
    if (channel)
      channel.onmessage = ({ data }: MessageEvent<string>) => {
        // Another window signed out or let another person in.
        const mine = accountOf(latest.current);
        if (mine && data !== mine) window.location.replace('/');
        else void reload();
      };
    return () => onSessionExpired(undefined);
  }, [reload]);

  const signOut = useCallback(async () => {
    const result = await write((o) => deleteSession({}, o), crypto.randomUUID());
    if (!result.ok && result.error.status !== 401) {
      // Without an answer the session may still be open: say so instead of pretending.
      notify('Не удалось выйти. Проверьте связь и повторите.', 'error');
      return;
    }
    channel?.postMessage('');
    window.location.replace('/');
  }, []);

  const value = useMemo(
    () => ({ state, accept, reload, signOut }),
    [state, accept, reload, signOut],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
