import type {
  CommissionLineDto,
  CommissionMonthDto,
  MonthPointsDto,
} from '@online-school/api-contracts';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { dayKey, fmtDate, fmtDay, fmtMoney, plural } from '../shared/format';
import { useNow } from '../shared/now';
import { Badge, type Tone } from '../shared/ui';
import { useUrl } from './url';

/** The commission of a month as both sides see it: the teacher who owes it and the director. */

const MONTHS =
  'январь февраль март апрель май июнь июль август сентябрь октябрь ноябрь декабрь'.split(' ');
const OF_MONTH =
  'января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split(' ');
const index = (month: string) => Number(month.slice(5, 7)) - 1;
/** Months are written like 2026-12. */
export const shiftMonth = (month: string, by: number) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), index(month) + by, 1)).toISOString().slice(0, 7);
export const monthName = (month: string) => `${MONTHS[index(month)]} ${month.slice(0, 4)}`;
export const monthShort = (month: string) => MONTHS[index(month)]!;
export const ofMonth = (month: string) => OF_MONTH[index(month)]!;

/** The month from the address: a future one or a wrong one means the current month. */
export function useMonth() {
  const { get, set } = useUrl();
  const current = dayKey(useNow()).slice(0, 7);
  const asked = get('month');
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) && asked < current ? asked : current;
  const go = (to: string) => set({ month: to === current ? null : to });
  return { month, current, go };
}

export function MonthNav({ month, current, go }: ReturnType<typeof useMonth>) {
  return (
    <div className="month-nav">
      <button
        type="button"
        className="icon-btn"
        aria-label="Предыдущий месяц"
        onClick={() => go(shiftMonth(month, -1))}
      >
        <ChevronLeft size={19} />
      </button>
      <b aria-live="polite">{monthName(month)}</b>
      <button
        type="button"
        className="icon-btn"
        aria-label="Следующий месяц"
        disabled={month === current}
        onClick={() => go(shiftMonth(month, 1))}
      >
        <ChevronRight size={19} />
      </button>
    </div>
  );
}

export const lei = (amount: string) => fmtMoney(amount, 'MDL');
/** Sums of whole bani: money never goes through fractions. */
export const bani = (amount: string) => Math.round(Number(amount) * 100);
export const fromBani = (sum: number) => (sum / 100).toFixed(2);

/**
 * What the lessons of a month are worth and who keeps what. `price` of the server also counts returned
 * lessons, and `total` counts a correction by the day when it was made, so they cannot be subtracted.
 */
export function monthParts(of: CommissionMonthDto) {
  if (of.truncated) return null;
  const lines = of.lines.filter((x) => !x.reversed);
  const add = (key: 'price' | 'amount') => lines.reduce((sum, x) => sum + bani(x[key]), 0);
  const worth = add('price');
  const fee = add('amount');
  /** Corrections that belong to another month than the lesson itself. */
  const moved = bani(of.total) - fee;
  return { count: lines.length, worth, fee, kept: worth - fee, moved };
}

const REASON: Record<CommissionLineDto['reason'], { text: string; tone: Tone } | null> = {
  LESSON: null,
  NO_SHOW: { text: 'Ученик не пришёл', tone: 'yellow' },
  LATE_CANCELLATION: { text: 'Поздняя отмена', tone: 'yellow' },
  TEACHER_FAULT: { text: 'По вине преподавателя', tone: 'coral' },
};

export function commissionByPupil(lines: CommissionLineDto[]) {
  const sums = new Map<string, { sum: number; count: number }>();
  for (const x of lines.filter((line) => !line.reversed)) {
    const row = sums.get(x.studentName) ?? { sum: 0, count: 0 };
    sums.set(x.studentName, { sum: row.sum + bani(x.amount), count: row.count + 1 });
  }
  return [...sums]
    .sort(([, a], [, b]) => b.sum - a.sum)
    .map(([name, { sum, count }]) => ({
      key: name,
      label: name,
      value: sum,
      display: lei(fromBani(sum)),
      sub: `${count} ${plural(count, 'занятие', 'занятия', 'занятий')}`,
    }));
}

function Scale({
  name,
  value,
  max,
  why,
}: {
  name: string;
  value: number;
  max: number;
  why: string;
}) {
  return (
    <div className="scale">
      <span>
        <b>{name}</b>
        <span className="row-sub">{why}</span>
      </span>
      <span className="scale-dots" role="img" aria-label={`${value} из ${max}`}>
        {Array.from({ length: max }, (_, i) => (
          <i key={i} className={i < value ? 'on' : ''} />
        ))}
      </span>
      <b className="num">
        {value} из {max}
      </b>
    </div>
  );
}
/** The share of a teacher grows with points; the scale shows how far the next one is. */
export function PointScales({ of }: { of: MonthPointsDto }) {
  return (
    <>
      <Scale
        name="Стаж"
        value={of.tenurePoints}
        max={6}
        why={`${of.eligibleMonths} ${plural(of.eligibleMonths, 'полный месяц', 'полных месяца', 'полных месяцев')}, балл за каждые два`}
      />
      <Scale
        name="Ученики"
        value={of.studentPoints}
        max={4}
        why={`${of.activeStudents} ${plural(of.activeStudents, 'ученик', 'ученика', 'учеников')}, балл за каждых двух`}
      />
    </>
  );
}

/** Every lesson of the month with its price, the share of the teacher and the commission. */
export function CommissionLines({
  of,
  share,
  action,
}: {
  of: CommissionMonthDto;
  /** Whose share it is for the reader. */
  share: string;
  action?: (line: CommissionLineDto) => ReactNode;
}) {
  const [whole, setWhole] = useState(false);
  const count = of.lines.length;
  return (
    <>
      <div className="table-wrap">
        <table className="data cards charges">
          <thead>
            <tr>
              <th scope="col">Урок</th>
              <th scope="col">Ученик</th>
              <th scope="col" className="r">
                Цена
              </th>
              <th scope="col" className="r">
                {share}
              </th>
              <th scope="col" className="r">
                Комиссия
              </th>
              {action && (
                <th>
                  <span className="sr-only">Действие</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {of.lines.slice(0, whole ? undefined : 10).map((x) => {
              const reason = REASON[x.reason];
              return (
                <tr key={x.id}>
                  <td className="num">{fmtDate(x.lessonAt)}</td>
                  <td className="cell-main">
                    <span className="line">
                      {x.studentName}
                      {reason && <Badge tone={reason.tone}>{reason.text}</Badge>}
                      {x.shareBasis === 'INDIVIDUAL_PROMISE' && (
                        <Badge tone="violet">Личное условие</Badge>
                      )}
                    </span>
                    {x.corrections.map((c) => (
                      <span key={c.at} className="row-sub">
                        {fmtDay(c.at)} исправлено на {lei(c.delta)}: {c.reason}
                      </span>
                    ))}
                  </td>
                  <td data-label="Цена" className="r num">
                    {lei(x.price)}
                  </td>
                  <td data-label={share} className="cell-share r num">
                    {lei(x.share)}
                  </td>
                  <td data-label="Комиссия" className="cell-act r num">
                    {x.reversed ? <s>{lei(x.charged)}</s> : <b>{lei(x.amount)}</b>}
                  </td>
                  {action && <td className="cell-wide r">{action(x)}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!whole && count > 10 && (
        <button type="button" className="btn btn-ghost back" onClick={() => setWhole(true)}>
          Показать все {count} {plural(count, 'занятие', 'занятия', 'занятий')}
        </button>
      )}
      {of.truncated && <p className="muted">Показаны последние 500 занятий, в сумму вошли все.</p>}
    </>
  );
}
