import { X } from 'lucide-react';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { initials } from './format';
import { subjectArt } from './subjects';

export type Tone = 'neutral' | 'blue' | 'teal' | 'yellow' | 'coral' | 'violet' | 'navy';

/** A status is always a word; `icon` adds a shape for people who do not tell the colours apart. */
export function Badge({
  tone,
  icon,
  solid,
  children,
}: {
  tone: Tone;
  icon?: ReactNode;
  solid?: boolean;
  children: ReactNode;
}) {
  return (
    <span className={`badge tone-${tone}${solid ? ' solid' : ''}`}>
      {icon}
      {children}
    </span>
  );
}

const AVATAR_TONES: Tone[] = ['yellow', 'blue', 'teal', 'coral', 'violet'];

export function Avatar({ name, size, src }: { name: string; size?: 'lg'; src?: string | null }) {
  const cls = size ? ` avatar-${size}` : '';
  if (src) return <img className={`avatar${cls}`} src={src} alt="" />;
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (
    <span
      className={`avatar tone-${AVATAR_TONES[h % AVATAR_TONES.length]}${cls}`}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}

export function SubjectSign({ name, size = 44 }: { name: string; size?: number }) {
  const { symbol, tone } = subjectArt(name);
  return (
    <span className={`subject-sign tone-${tone}`} style={{ width: size, height: size }}>
      <img src={symbol} alt="" />
    </span>
  );
}

export function Bar({ value, max, color }: { value: number; max: number; color?: string }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div className="bar" role="presentation">
      <i style={{ width: `${pct}%`, ...(color ? { background: color } : {}) }} />
    </div>
  );
}

/** The mascot says what kind of emptiness it is: nothing found, all done, not started yet. */
export type Mood =
  'done' | 'idea' | 'love' | 'question' | 'rest' | 'search' | 'time' | 'win' | 'write';

export function Empty({
  title,
  text,
  mood = 'rest',
  children,
}: {
  title: string;
  text?: string;
  mood?: Mood;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <img src={`/mascot-${mood}.svg`} alt="" width={104} height={96} />
      <b>{title}</b>
      {text && <span>{text}</span>}
      {children}
    </div>
  );
}

// Open dialogs, the last one is on top. Messages are drawn inside it, otherwise it would hide them.
let openDialogs: HTMLElement[] = [];
const watchers = new Set<() => void>();
const changeDialogs = (next: HTMLElement[]) => {
  openDialogs = next;
  watchers.forEach((watch) => watch());
};
export const useTopLayer = () =>
  useSyncExternalStore(
    (watch) => {
      watchers.add(watch);
      return () => void watchers.delete(watch);
    },
    () => openDialogs.at(-1) ?? document.body,
  );

/**
 * Everything that opens over a screen. `window` is a record with all its details, `modal` is one
 * short question; on a phone both come from the bottom. The browser keeps the focus inside and
 * returns it on closing. Without `onClose` it stays until the answer is given.
 */
export function Panel({
  title,
  onClose,
  children,
  variant = 'window',
  header,
}: {
  title: string;
  onClose?: () => void;
  children: ReactNode;
  variant?: 'window' | 'modal';
  header?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const close = useRef(onClose);
  close.current = onClose;
  const pressed = useRef(false);

  useLayoutEffect(() => {
    const dialog = ref.current!;
    const before = document.activeElement as HTMLElement | null;
    dialog.showModal();
    dialog.focus();
    changeDialogs([...openDialogs, dialog]);
    return () => {
      dialog.close();
      changeDialogs(openDialogs.filter((x) => x !== dialog));
      if (before?.isConnected) before.focus();
    };
  }, []);
  // React has no onCancel typing for a native listener that must always prevent the default.
  useEffect(() => {
    const dialog = ref.current!;
    const cancel = (e: Event) => {
      if (e.target !== dialog) return;
      e.preventDefault();
      close.current?.();
    };
    dialog.addEventListener('cancel', cancel);
    return () => dialog.removeEventListener('cancel', cancel);
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      tabIndex={-1}
      className={`dialog ${variant}`}
      // Closes only when the press both starts and ends outside: selecting text must not lose a form.
      onMouseDown={(e) => (pressed.current = e.target === e.currentTarget)}
      onClick={(e) => pressed.current && e.target === e.currentTarget && onClose?.()}
    >
      <div className="window-head">
        {header}
        <h2 id={titleId}>{title}</h2>
        {onClose && (
          <button
            type="button"
            className="icon-btn close-btn"
            onClick={onClose}
            aria-label="Закрыть"
          >
            <X size={18} />
          </button>
        )}
      </div>
      <div className="window-body">{children}</div>
    </dialog>
  );
}

export function Notice({
  tone,
  icon,
  children,
}: {
  tone: Tone;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={`notice tone-${tone}`} role="note">
      {icon}
      <div>{children}</div>
    </div>
  );
}
