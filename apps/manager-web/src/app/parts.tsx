import type { KeyboardEvent, ReactNode } from 'react';
import type { SchoolRequestOptions, ClientError } from '@online-school/api-contracts';
import type { Result } from '@online-school/shared';
import { read } from '../api/client';
import { notify } from '../api/toasts';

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

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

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
