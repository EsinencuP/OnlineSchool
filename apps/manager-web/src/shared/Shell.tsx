import { Bell, CircleAlert, CircleCheck, Ellipsis, Search, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Palette, type Finder } from './Palette';
import { Avatar, Panel, useTopLayer } from './ui';

export type Role = 'director' | 'manager' | 'teacher' | 'student';

export interface Toast {
  id: number;
  tone: 'ok' | 'error';
  text: string;
}

export interface NavItem {
  to: string;
  label: string;
  /** A shorter name for the tablet rail and the phone tabs. */
  short?: string;
  icon: ReactNode;
  count?: number;
  /** The count is overdue work, not just an amount. */
  urgent?: boolean;
  /** Caption above the first item of a group. */
  group?: string;
  /** One of the four tabs of a phone; the rest is behind "Ещё". */
  tab?: boolean;
}

export interface ShellProps {
  role: Role;
  nav: NavItem[];
  person: { name: string; caption: string; avatar?: string | null; to?: string };
  search?: { placeholder: string; find?: Finder } | undefined;
  bell?: { count: number; to: string } | undefined;
  toasts: Toast[];
  dismiss: (id: number) => void;
  /** Messages about the whole cabinet, above the page. */
  notes?: ReactNode;
  /** Under the page, e.g. when the data came. */
  footer?: ReactNode;
  /** Bottom of the sidebar and of the phone menu, e.g. sign out. */
  extra?: ReactNode;
  children: ReactNode;
}

const Count = ({ item }: { item: NavItem }) =>
  item.count ? (
    <span
      className={`count${item.urgent ? ' urgent' : ''}`}
      aria-label={`${item.count} ждут внимания`}
    >
      {item.count > 99 ? '99+' : item.count}
    </span>
  ) : null;

const isHome = (to: string) => to.split('/').length === 2;

/** One frame for the four cabinets: same places for the same things, its own accent and sections. */
export function Shell({
  role,
  nav,
  person,
  search,
  bell,
  toasts,
  dismiss,
  notes,
  footer,
  extra,
  children,
}: ShellProps) {
  const [menu, setMenu] = useState(false);
  const [finding, setFinding] = useState(false);
  const { pathname } = useLocation();
  const page = useRef<HTMLElement>(null);
  const first = useRef(true);

  // A new page starts from its top, for the eyes and for a screen reader.
  useEffect(() => {
    setMenu(false);
    if (first.current) {
      first.current = false;
      return;
    }
    window.scrollTo(0, 0);
    page.current?.focus({ preventScroll: true });
  }, [pathname]);

  useEffect(() => {
    if (!search) return;
    const open = (e: KeyboardEvent) => {
      if (e.code !== 'KeyK' || !(e.ctrlKey || e.metaKey) || document.querySelector('dialog[open]'))
        return;
      e.preventDefault();
      setFinding(true);
    };
    document.addEventListener('keydown', open);
    return () => document.removeEventListener('keydown', open);
  }, [search]);

  const tabs = nav.filter((x) => x.tab);
  const rest = nav.filter((x) => !x.tab);
  // Work behind "Ещё" is never silent: the number is there, red only when something is late.
  const waiting = {
    to: '',
    label: 'Ещё',
    icon: null,
    count: rest.reduce((sum, x) => sum + (x.count ?? 0), 0),
    urgent: rest.some((x) => x.urgent && x.count),
  };
  let group: string | undefined;

  const bellLink = (className: string) =>
    bell && (
      <Link
        to={bell.to}
        className={className}
        aria-label={bell.count ? `Уведомления, новых: ${bell.count}` : 'Уведомления'}
      >
        <Bell size={19} />
        {bell.count > 0 && <span className="bell-count">{Math.min(99, bell.count)}</span>}
      </Link>
    );
  const me = (
    <>
      <Avatar name={person.name} src={person.avatar ?? null} />
      <span style={{ minWidth: 0 }}>
        <b>{person.name}</b>
        <span className="me-role">{person.caption}</span>
      </span>
    </>
  );

  return (
    <div className="shell" data-role={role}>
      <a className="skip-link" href="#page">
        К содержанию
      </a>
      <aside className="sidebar">
        <Link to={`/${role}`} className="brand" aria-label="2K Academy, на главную">
          <img className="brand-full" src="/logo-dark.svg" alt="" />
          <img className="brand-mark" src="/mascot.svg" alt="" />
        </Link>
        {(search || bell) && (
          <div className="side-tools">
            {search ? (
              <button
                type="button"
                className="side-search"
                aria-label={search.placeholder}
                onClick={() => setFinding(true)}
              >
                <Search size={18} />
                <span>Поиск</span>
                <kbd>Ctrl K</kbd>
              </button>
            ) : (
              <span />
            )}
            {bellLink('side-bell')}
          </div>
        )}
        <nav className="side-nav" aria-label="Разделы кабинета">
          {nav.map((item) => {
            const head = item.group && item.group !== group ? item.group : null;
            group = item.group ?? group;
            return (
              <div key={item.to} style={{ display: 'contents' }}>
                {head && <div className="nav-group">{head}</div>}
                <NavLink to={item.to} end={isHome(item.to)} className="nav-link">
                  {item.icon}
                  <span className="nav-text" data-short={item.short ?? item.label}>
                    {item.label}
                  </span>
                  <Count item={item} />
                </NavLink>
              </div>
            );
          })}
        </nav>
        <div className="sidebar-foot">
          {person.to ? (
            <Link to={person.to} className="me-card">
              {me}
            </Link>
          ) : (
            <div className="me-card">{me}</div>
          )}
          {extra}
        </div>
      </aside>

      <div className="main">
        <header className="topline">
          <img src="/logo.svg" alt="2K Academy" />
          {search && (
            <button
              type="button"
              className="icon-btn"
              aria-label={search.placeholder}
              onClick={() => setFinding(true)}
            >
              <Search size={19} />
            </button>
          )}
          {bellLink('icon-btn')}
        </header>
        {notes}
        <main id="page" ref={page} tabIndex={-1}>
          {children}
        </main>
        {footer}
      </div>

      <nav className="tabs-bottom" aria-label="Главные разделы">
        {tabs.map((item) => (
          <NavLink key={item.to} to={item.to} end={isHome(item.to)} className="tab-link">
            {item.icon}
            {item.short ?? item.label}
            <Count item={item} />
          </NavLink>
        ))}
        <button
          type="button"
          className={`tab-link${rest.some((x) => pathname.startsWith(x.to)) ? ' active' : ''}`}
          aria-haspopup="dialog"
          onClick={() => setMenu(true)}
        >
          <Ellipsis size={20} />
          Ещё
          <Count item={waiting} />
        </button>
      </nav>

      {menu && (
        <Panel
          title={person.name}
          header={<Avatar name={person.name} src={person.avatar ?? null} />}
          variant="modal"
          onClose={() => setMenu(false)}
        >
          <nav className="more-list" aria-label="Остальные разделы">
            {rest.map((item) => (
              <NavLink key={item.to} to={item.to} end={isHome(item.to)} className="nav-link">
                {item.icon}
                <span>{item.label}</span>
                <Count item={item} />
              </NavLink>
            ))}
            {person.to && (
              <NavLink to={person.to} className="nav-link">
                Профиль и пароль
              </NavLink>
            )}
            {extra}
          </nav>
        </Panel>
      )}
      {finding && search && (
        <Palette
          placeholder={search.placeholder}
          find={search.find}
          pages={nav.map((x) => ({ id: x.to, title: x.label, to: x.to, icon: x.icon }))}
          onClose={() => setFinding(false)}
        />
      )}
      <Toasts toasts={toasts} dismiss={dismiss} />
    </div>
  );
}

export function Toasts({ toasts, dismiss }: { toasts: Toast[]; dismiss: (id: number) => void }) {
  return createPortal(
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`toast ${t.tone}`}
          role={t.tone === 'error' ? 'alert' : 'status'}
        >
          {t.tone === 'ok' ? <CircleCheck size={20} /> : <CircleAlert size={20} />}
          <span>{t.text}</span>
          <button type="button" aria-label="Скрыть сообщение" onClick={() => dismiss(t.id)}>
            <X size={16} />
          </button>
        </div>
      ))}
    </div>,
    useTopLayer(),
  );
}
