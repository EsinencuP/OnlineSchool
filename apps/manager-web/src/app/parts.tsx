import { Check, Search } from 'lucide-react';
import { useState, type KeyboardEvent, type ReactNode } from 'react';
import type { SchoolRequestOptions, ClientError } from '@online-school/api-contracts';
import type { Result } from '@online-school/shared';
import { read } from '../api/client';
import { notify } from '../api/toasts';
import { dayKey } from '../shared/format';
import { Badge } from '../shared/ui';
import { label, type Label } from './labels';
import { useUrl } from './url';

export function PageHead({
  title,
  text,
  children,
}: {
  title: string;
  text?: string;
  children?: ReactNode;
}) {
  return (
    <header className="page-head">
      <div>
        <h1>{title}</h1>
        {text && <p>{text}</p>}
      </div>
      {children && <div className="actions">{children}</div>}
    </header>
  );
}

/** Search of a list by a name or a phone; the text lives in the address like other filters. */
export function SearchField({ text = 'Имя или телефон' }: { text?: string }) {
  const url = useUrl();
  return (
    <label className="filter-search">
      <Search size={18} aria-hidden="true" />
      <span className="sr-only">Поиск: {text.toLowerCase()}</span>
      <input
        type="search"
        value={url.get('q')}
        placeholder={text}
        onChange={(e) => url.set({ q: e.target.value || null })}
      />
    </label>
  );
}

/** A table row that opens a card by click, Enter or Space. */
export const openable = (open: () => void) => ({
  className: 'row-link',
  tabIndex: 0,
  onClick: open,
  onKeyDown: (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    open();
  },
});

export function Facts({ of }: { of: [string, ReactNode][] }) {
  return (
    <dl className="kv">
      {of.map(([name, value]) => (
        <div key={name} style={{ display: 'contents' }}>
          <dt>{name}</dt>
          <dd>{value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Title, what is known about it, done or not, and whether the reader is the one who acts. */
export type StepRow = readonly [title: ReactNode, note: string, done: boolean, mine?: boolean];

/** A short way with a visible end: what is done, what to do now, what is still ahead. */
export function StartSteps({ of }: { of: readonly StepRow[] }) {
  const mine = of.some(([, , done, own]) => own && !done);
  const first = of.findIndex(([, , done]) => !done);
  return (
    <ol className="start-steps">
      {of.map(([title, note, done, own], i) => (
        <li key={i} className={done ? 'done' : (mine ? own : i === first) ? 'next' : ''}>
          <span className="start-mark" aria-hidden="true">
            {done ? <Check size={17} /> : i + 1}
          </span>
          <span>
            {title}
            {note && <span className="row-sub">{note}</span>}
            {done && !note && <span className="sr-only">, сделано</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

/** A long list grows on request; after a hundred rows a search is quicker than scrolling. */
export function useMore(step = 25) {
  const [limit, setLimit] = useState(step);
  const more = (next: unknown) =>
    !next ? null : limit >= 100 ? (
      <p className="muted">Показаны первые 100. Уточните поиск, чтобы увидеть остальных.</p>
    ) : (
      <button
        type="button"
        className="btn btn-ghost btn-sm more"
        onClick={() => setLimit(Math.min(100, limit + step))}
      >
        Показать ещё
      </button>
    );
  return { limit, more };
}

/** Input of type datetime-local, in the time of this computer. */
export const localInput = (at: Date) =>
  new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

/** A day chosen in a form as a moment: today means now, another day starts at midnight. */
export const dayStart = (day: string) =>
  day === dayKey(new Date().toISOString())
    ? new Date().toISOString()
    : new Date(`${day}T00:00:00`).toISOString();
export const today = () => dayKey(new Date().toISOString());

export const Mark = ({ map, code }: { map: Record<string, Label>; code: string }) => {
  const { text, tone } = label(map, code);
  return <Badge tone={tone}>{text}</Badge>;
};

/** Private files are opened by a short-lived address requested at the moment of the click. */
export async function openFile(
  request: (o: SchoolRequestOptions) => Promise<Result<{ url: string }, ClientError>>,
) {
  // The window is opened by the click itself, otherwise the browser blocks it.
  const target = window.open('', '_blank');
  const result = await read(request);
  if (!result.ok) {
    target?.close();
    notify(result.error.message, 'error');
    return;
  }
  if (!target) return void window.location.assign(result.value.url);
  target.opener = null;
  target.location.replace(result.value.url);
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    notify('Скопировано');
  } catch {
    notify('Не удалось скопировать. Выделите текст и скопируйте вручную.', 'error');
  }
}
