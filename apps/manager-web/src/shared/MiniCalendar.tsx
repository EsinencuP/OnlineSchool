import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { dayKey } from './format';
import { addMonths, monthKeys, monthLabel, monthStart } from './MonthGrid';

const DOW = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];

/** A month with the busy days filled in. With `onPick` a day is a button, otherwise only a picture. */
export function MiniCalendar({
  now,
  busy,
  picked,
  onPick,
  label = 'Календарь уроков',
}: {
  now: string;
  busy: Set<string>;
  picked?: string | undefined;
  onPick?: (day: string) => void;
  label?: string;
}) {
  const today = dayKey(now);
  const [month, setMonth] = useState(() => monthStart(picked ?? today));
  return (
    <section className="card" aria-label={label}>
      <div className="cal-head">
        <button
          type="button"
          className="icon-btn"
          aria-label="Предыдущий месяц"
          onClick={() => setMonth(addMonths(month, -1))}
        >
          <ChevronLeft size={18} />
        </button>
        <span className="cal-month" aria-live="polite">
          {monthLabel(month)}
        </span>
        <button
          type="button"
          className="icon-btn"
          aria-label="Следующий месяц"
          onClick={() => setMonth(addMonths(month, 1))}
        >
          <ChevronRight size={18} />
        </button>
      </div>
      <div className="cal-grid">
        {DOW.map((d) => (
          <span key={d} className="cal-dow">
            {d}
          </span>
        ))}
        {monthKeys(month).map((key) => {
          const day = Number(key.slice(8));
          const cls = [
            'cal-day',
            key.slice(0, 7) !== month.slice(0, 7) ? 'out' : '',
            key === today ? 'today' : '',
            busy.has(key) ? 'busy' : '',
          ].join(' ');
          const name = `${day}${key === today ? ', сегодня' : ''}${busy.has(key) ? ', есть уроки' : ''}`;
          return onPick ? (
            <button
              key={key}
              type="button"
              className={cls}
              aria-label={name}
              aria-pressed={picked === key}
              onClick={() => onPick(key)}
            >
              {day}
            </button>
          ) : (
            <span key={key} className={cls} aria-label={name} role="img">
              {day}
            </span>
          );
        })}
      </div>
    </section>
  );
}
