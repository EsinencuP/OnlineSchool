import { LogOut } from 'lucide-react';
import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useShownAt } from '../api/data';
import { dismissToast, useToasts } from '../api/toasts';
import { fmtTime } from '../shared/format';
import { Shell, type NavItem, type Role } from '../shared/Shell';
import { AuthFrame, SignInAgain } from './Auth';
import { useSession } from './session';
import { OfflineNote, ProblemNote } from './state';

/** Opens a cabinet only for its own role; the server checks every request again. */
export function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const { state, reload } = useSession();
  if (state.kind === 'loading') return <Opening />;
  if (state.kind === 'failed')
    return (
      <AuthFrame title="Кабинет не открылся">
        <ProblemNote error={state.error} retry={() => void reload()} />
      </AuthFrame>
    );
  if (state.kind !== 'open' && state.kind !== 'expired') return <Navigate to="/" replace />;
  if (state.role !== role) return <Navigate to={`/${state.role}`} replace />;
  return (
    <>
      {/* Private data is hidden after the session ends, the typed text stays in place. */}
      <div
        style={{ height: '100%', visibility: state.kind === 'expired' ? 'hidden' : 'visible' }}
        {...(state.kind === 'expired' ? { inert: '' } : {})}
      >
        {children}
      </div>
      {state.kind === 'expired' && <SignInAgain />}
    </>
  );
}

export function Opening() {
  return (
    <p className="opening" role="status">
      Открываем кабинет…
    </p>
  );
}

interface CabinetProps {
  role: Role;
  nav: NavItem[];
  person: { name: string; caption: string };
  search?: { placeholder: string; to: string };
  bell?: { count: number; to: string; label: string };
  children?: ReactNode;
}
export function Cabinet({ children, ...props }: CabinetProps) {
  const { signOut } = useSession();
  const toasts = useToasts();
  const shownAt = useShownAt();
  return (
    <Shell
      {...props}
      now={new Date().toISOString()}
      toasts={toasts}
      dismiss={dismissToast}
      tools={
        <>
          <OfflineNote />
          {shownAt && (
            <span className="muted num" title="Когда данные пришли с сервера">
              Данные на {fmtTime(new Date(shownAt).toISOString())}
            </span>
          )}
        </>
      }
      sidebarExtra={
        <button
          type="button"
          className="nav-link"
          style={{ background: 'none', border: 0 }}
          onClick={() => void signOut()}
        >
          <LogOut size={18} /> Выйти
        </button>
      }
    >
      {children}
    </Shell>
  );
}
