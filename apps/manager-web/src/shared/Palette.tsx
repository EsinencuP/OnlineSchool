import { CornerDownLeft, Search } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Panel } from './ui';

export interface Found {
  id: string;
  title: string;
  hint?: string;
  to: string;
  icon?: ReactNode;
}
/** Finds records of a cabinet by text; pages are found by the palette itself. */
export type Finder = (query: string, signal: AbortSignal) => Promise<Found[]>;

const PAUSE_MS = 220;
const has = (text: string, query: string) => text.toLowerCase().includes(query.toLowerCase());

/** One search for the whole cabinet: sections and records, opened with Ctrl+K or a tap. */
export function Palette({
  pages,
  find,
  placeholder,
  onClose,
}: {
  pages: Found[];
  find?: Finder | undefined;
  placeholder: string;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [records, setRecords] = useState<Found[]>([]);
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const [at, setAt] = useState(0);
  const navigate = useNavigate();
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const text = query.trim();

  useEffect(() => {
    if (!find || text.length < 2) {
      setRecords([]);
      setState('idle');
      return;
    }
    const abort = new AbortController();
    setState('busy');
    const timer = setTimeout(() => {
      find(text, abort.signal).then(
        (found) => {
          if (abort.signal.aborted) return;
          setRecords(found);
          setState('idle');
          setAt(0);
        },
        () => !abort.signal.aborted && setState('failed'),
      );
    }, PAUSE_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [find, text]);

  const sections = pages.filter((x) => !text || has(x.title, text));
  const all = [...records, ...sections];
  const open = (item: Found | undefined) => {
    if (!item) return;
    onClose();
    navigate(item.to);
  };
  const option = (item: Found, i: number) => (
    <button
      key={item.id}
      id={`${listId}-${i}`}
      type="button"
      role="option"
      tabIndex={-1}
      aria-selected={i === at}
      className="palette-item"
      onClick={() => open(item)}
      onPointerMove={() => setAt(i)}
    >
      {item.icon}
      <span>{item.title}</span>
      {item.hint && <small>{item.hint}</small>}
      {i === at && <CornerDownLeft size={16} aria-hidden="true" />}
    </button>
  );

  return (
    <Panel title="Поиск" variant="modal" onClose={onClose}>
      <div className="palette">
        <div className="filter-search" style={{ maxWidth: 'none' }}>
          <Search size={18} aria-hidden="true" />
          <input
            ref={input}
            type="search"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={all.length ? `${listId}-${at}` : undefined}
            aria-label={placeholder}
            placeholder={placeholder}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setAt(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') open(all[at]);
              else if (e.key === 'ArrowDown') setAt((i) => Math.min(all.length - 1, i + 1));
              else if (e.key === 'ArrowUp') setAt((i) => Math.max(0, i - 1));
              else return;
              e.preventDefault();
            }}
          />
        </div>
        <div id={listId} role="listbox" aria-label="Найдено" className="palette-list">
          {records.map((x, i) => option(x, i))}
          {sections.length > 0 && <div className="palette-group">Разделы</div>}
          {sections.map((x, i) => option(x, records.length + i))}
        </div>
        <p className="muted small" role="status">
          {state === 'busy'
            ? 'Ищем…'
            : state === 'failed'
              ? 'Поиск не ответил. Повторите.'
              : text && !all.length
                ? 'Ничего не нашлось. Попробуйте другое слово.'
                : ''}
        </p>
      </div>
    </Panel>
  );
}
