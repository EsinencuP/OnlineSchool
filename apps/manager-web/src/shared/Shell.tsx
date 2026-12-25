import { Bell, CircleAlert, CircleCheck, Menu, Search } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { fmtDayLong } from './format';
import type { Toast } from './store';
import { Avatar } from './ui';

export type Role = 'director' | 'manager' | 'teacher' | 'student';

export const ROLE_LABEL: Record<Role, string> = {
  director: 'Руководитель',
  manager: 'Менеджер',
  teacher: 'Преподаватель',
  student: 'Ученик',
};

export interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  count?: number;
  /** Visually groups items under a caption. */
  group?: string;
}

interface ShellProps {
  role: Role;
  nav: NavItem[];
  person: { name: string; caption: string };
  now: string;
  search?: { placeholder: string; to: string };
  bell?: { count: number; to: string; label: string };
  toasts: Toast[];
  dismiss: (id: number) => void;
  /** Right side of the top bar. */
  tools?: ReactNode;
  sidebarExtra?: ReactNode;
  /** Instead of the routed page, e.g. an error of the whole cabinet. */
  children?: ReactNode;
}

/** One shell for all cabinets: same structure, role-specific accent and navigation. */
export function Shell({
  role,
  nav,
  person,
  now,
  search,
  bell,
  toasts,
  dismiss,
  tools,
  sidebarExtra,
  children,
}: ShellProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const navigate = useNavigate();
  const location = useLocation();
  let lastGroup: string | undefined;

  return (
    <div className="shell" data-role={role}>
      <aside className={`sidebar${open ? ' open' : ''}`} aria-label="Навигация кабинета">
        <div className="brand">
          <span className="brand-pad">
            <img src="/logo.svg" alt="2K Academy" />
          </span>
        </div>
        <nav style={{ display: 'grid', gap: 2 }}>
          {nav.map((item) => {
            const head = item.group && item.group !== lastGroup ? item.group : null;
            lastGroup = item.group ?? lastGroup;
            return (
              <div key={item.to} style={{ display: 'contents' }}>
                {head && <div className="nav-group">{head}</div>}
                <NavLink
                  to={item.to}
                  end={item.to.split('/').length === 2}
                  className="nav-link"
                  onClick={() => setOpen(false)}
                >
                  {item.icon}
                  {item.label}
                  {item.count ? (
                    <span className="count" aria-label={`${item.count} требуют внимания`}>
                      {item.count}
                    </span>
                  ) : null}
                </NavLink>
              </div>
            );
          })}
        </nav>
        <div className="sidebar-foot">
          {sidebarExtra}
          <div className="me-card">
            <Avatar name={person.name} />
            <div style={{ minWidth: 0 }}>
              <b>{person.name}</b>
              <span>{person.caption}</span>
            </div>
          </div>
        </div>
      </aside>
      {open && <div className="sidebar-scrim" onClick={() => setOpen(false)} aria-hidden="true" />}

      <div className="main">
        <header className="topbar">
          <button
            type="button"
            className="icon-btn menu-btn"
            aria-label="Открыть меню"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            <Menu size={18} />
          </button>
          {search ? (
            <form
              className="search"
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                navigate(`${search.to}?q=${encodeURIComponent(query)}`);
              }}
            >
              <span className="search-icon">
                <Search size={16} />
              </span>
              <label htmlFor="global-search" className="sr-only">
                Поиск
              </label>
              <input
                id="global-search"
                placeholder={search.placeholder}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </form>
          ) : (
            <span className="grow" />
          )}
          <div className="top-actions">
            {tools}
            <span className="date-pill">{fmtDayLong(now)}</span>
            {bell && (
              <button
                type="button"
                className="icon-btn"
                aria-label={bell.label}
                onClick={() => navigate(bell.to)}
              >
                <Bell size={18} />
                {bell.count > 0 && <span className="dot" />}
              </button>
            )}
          </div>
        </header>
        <main key={location.pathname}>{children ?? <Outlet />}</main>
      </div>

      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`toast ${t.tone}`}
            role={t.tone === 'error' ? 'alert' : 'status'}
          >
            {t.tone === 'ok' ? <CircleCheck size={18} /> : <CircleAlert size={18} />}
            <span>{t.text}</span>
            <button
              type="button"
              className="link"
              style={{ color: '#fff', marginLeft: 'auto' }}
              onClick={() => dismiss(t.id)}
            >
              OK
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
