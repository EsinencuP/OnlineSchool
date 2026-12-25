import { CloudOff, RefreshCw } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import type { Loaded } from '../api/data';
import type { Problem } from '../api/errors';
import { fmtTime } from '../shared/format';

export function ProblemNote({ error, retry }: { error: Problem | undefined; retry?: () => void }) {
  if (!error) return null;
  return (
    <div className={`notice ${error.unknown ? 'tone-yellow' : 'tone-coral'}`} role="alert">
      <div>
        {error.message}
        {error.requestId && error.status >= 500 && (
          <div className="num" style={{ fontSize: 12 }}>
            Номер запроса: {error.requestId}
          </div>
        )}
      </div>
      {retry && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={retry}>
          <RefreshCw size={14} /> Повторить
        </button>
      )}
    </div>
  );
}

export const Skeleton = ({ rows }: { rows: number }) => (
  <div className="skeleton" role="status" aria-label="Загружаем данные">
    {Array.from({ length: rows }, (_, i) => (
      <i key={i} />
    ))}
  </div>
);

/** Loading, failure, stale and ready states of one piece of server data. */
export function Ready<T>({
  of,
  children,
  rows = 4,
}: {
  of: Loaded<T> & { reload(): void };
  children: (data: T) => ReactNode;
  rows?: number;
}) {
  if (of.data === undefined)
    return of.error ? <ProblemNote error={of.error} retry={of.reload} /> : <Skeleton rows={rows} />;
  return (
    <>
      {of.error && of.at && (
        <div className="notice tone-yellow" role="status">
          <div>
            Показаны данные на {fmtTime(new Date(of.at).toISOString())}. {of.error.message}
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={of.reload}>
            <RefreshCw size={14} /> Обновить
          </button>
        </div>
      )}
      {children(of.data)}
    </>
  );
}

export function OfflineNote() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const change = () => setOnline(navigator.onLine);
    window.addEventListener('online', change);
    window.addEventListener('offline', change);
    return () => {
      window.removeEventListener('online', change);
      window.removeEventListener('offline', change);
    };
  }, []);
  if (online) return null;
  return (
    <div className="notice tone-yellow" role="status">
      <CloudOff size={18} />
      <div>Нет интернета. Показаны последние полученные данные, действия не отправятся.</div>
    </div>
  );
}
