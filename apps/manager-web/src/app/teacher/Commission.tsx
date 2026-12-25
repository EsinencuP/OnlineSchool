import {
  getTeacherCommission,
  type CommissionLineDto,
  type CommissionMonthDto,
  type MonthPointsDto,
} from '@online-school/api-contracts';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useData } from '../../api/data';
import { HBarList, ShareBar } from '../../shared/analytics';
import { dayKey, fmtDate, fmtDay, fmtMoney, plural } from '../../shared/format';
import { useNow } from '../../shared/now';
import { Badge, Empty, type Tone } from '../../shared/ui';
import { PageHead } from '../parts';
import { Ready } from '../state';
import { useUrl } from '../url';
import { useShown } from './parts';

const MONTHS =
  'январь февраль март апрель май июнь июль август сентябрь октябрь ноябрь декабрь'.split(' ');
const OF_MONTH =
  'января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split(' ');
const index = (month: string) => Number(month.slice(5, 7)) - 1;
const shift = (month: string, by: number) => {
  const at = new Date(Date.UTC(Number(month.slice(0, 4)), index(month) + by, 1));
  return at.toISOString().slice(0, 7);
};
const REASON: Record<CommissionLineDto['reason'], { text: string; tone: Tone } | null> = {
  LESSON: null,
  NO_SHOW: { text: 'Неявка', tone: 'yellow' },
  LATE_CANCELLATION: { text: 'Поздняя отмена', tone: 'yellow' },
  TEACHER_FAULT: { text: 'По вине преподавателя', tone: 'coral' },
};
const lei = (amount: string) => fmtMoney(amount, 'MDL');
/** Sums of whole bani: money never goes through fractions. */
const bani = (amount: string) => Math.round(Number(amount) * 100);
const back = (sum: number) => (sum / 100).toFixed(2);

/** Question of the page: how much I transfer to the academy for a month and why. */
export function TeacherCommission() {
  const { get, set } = useUrl();
  const now = useNow();
  const current = dayKey(now).slice(0, 7);
  const asked = get('month');
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) && asked < current ? asked : current;
  const data = useData(`teacher/commission/${month}`, (o) => getTeacherCommission({ month }, o));
  const go = (to: string) => set({ month: to === current ? null : to });
  return (
    <>
      <PageHead title="Комиссия">
        <div className="month-nav">
          <button
            type="button"
            className="icon-btn"
            aria-label="Предыдущий месяц"
            onClick={() => go(shift(month, -1))}
          >
            <ChevronLeft size={19} />
          </button>
          <b aria-live="polite">
            {MONTHS[index(month)]} {month.slice(0, 4)}
          </b>
          <button
            type="button"
            className="icon-btn"
            aria-label="Следующий месяц"
            disabled={month === current}
            onClick={() => go(shift(month, 1))}
          >
            <ChevronRight size={19} />
          </button>
        </div>
      </PageHead>
      <Ready of={data} rows={6}>
        {(x) => <Month of={x} open={month === current} />}
      </Ready>
    </>
  );
}

function Month({ of, open }: { of: CommissionMonthDto; open: boolean }) {
  const next = shift(of.month, 1);
  const kept = back(bani(of.price) - bani(of.total));
  return (
    <>
      <div className="commission-top">
        <section className="tile tone-teal commission-sum">
          <h2>{open ? 'Комиссия академии на сегодня' : 'Перечислить академии'}</h2>
          <b className="big num">{lei(of.total)}</b>
          <p>
            {open
              ? `Месяц ещё идёт, сумма растёт после каждого подтверждённого урока. Перевести её нужно до 10 ${OF_MONTH[index(next)]}.`
              : `Срок перевода был до 10 ${OF_MONTH[index(next)]}. Поступление подтверждает руководитель.`}
          </p>
        </section>
        <section className="card section">
          <h2>Из чего складывается</h2>
          <ShareBar
            label="Доля преподавателя и комиссия академии"
            parts={[
              {
                key: 'kept',
                label: 'Остаётся вам',
                value: bani(kept),
                color: 'var(--yellow-tile)',
                display: lei(kept),
              },
              {
                key: 'due',
                label: 'Комиссия',
                value: Math.max(0, bani(of.total)),
                color: 'var(--teal-tile)',
                display: lei(of.total),
              },
            ]}
          />
          <p>
            Подтверждённые занятия стоят <b className="num">{lei(of.price)}</b>. Семьи платят вам
            напрямую, а комиссию вы переводите академии сами.
          </p>
          {bani(of.corrected) !== 0 && (
            <p>
              Исправления за месяц: <b className="num">{lei(of.corrected)}</b>, они уже учтены.
            </p>
          )}
        </section>
      </div>
      <div className="cols-half">
        <Points of={of.points} month={of.month} />
        <section className="card section">
          <h2>По ученикам</h2>
          <HBarList
            label="Комиссия по ученикам"
            rows={byPupil(of.lines)}
            empty="Занятий пока нет"
          />
        </section>
      </div>
      <Lines of={of} />
    </>
  );
}

function byPupil(lines: CommissionLineDto[]) {
  const sums = new Map<string, { sum: number; count: number }>();
  for (const x of lines) {
    const row = sums.get(x.studentName) ?? { sum: 0, count: 0 };
    sums.set(x.studentName, { sum: row.sum + bani(x.amount), count: row.count + 1 });
  }
  return [...sums]
    .sort(([, a], [, b]) => b.sum - a.sum)
    .map(([name, { sum, count }]) => ({
      key: name,
      label: name,
      value: sum,
      display: lei(back(sum)),
      sub: `${count} ${plural(count, 'занятие', 'занятия', 'занятий')}`,
    }));
}

/** The share of a teacher grows with points; the scale shows how far the next one is. */
function Points({ of, month }: { of: MonthPointsDto | null; month: string }) {
  if (!of)
    return (
      <section className="card section">
        <h2>Ваша доля</h2>
        <p className="muted">Баллы за этот месяц ещё не посчитаны.</p>
      </section>
    );
  const scale = (name: string, value: number, max: number, why: string) => (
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
  return (
    <section className="card section">
      <h2>
        Ваша доля с урока: <span className="num">{lei(of.share)}</span>
      </h2>
      {scale(
        'Стаж',
        of.tenurePoints,
        6,
        `${of.eligibleMonths} ${plural(of.eligibleMonths, 'полный месяц', 'полных месяца', 'полных месяцев')}, балл за каждые два`,
      )}
      {scale(
        'Ученики',
        of.studentPoints,
        4,
        `${of.activeStudents} ${plural(of.activeStudents, 'ученик', 'ученика', 'учеников')}, балл за каждых двух`,
      )}
      <p className="muted">
        200 лей и ещё 5 лей за каждый балл. Посчитано на 1 {OF_MONTH[index(month)]} и не меняется до
        конца месяца. За неявку и позднюю отмену ваша доля всегда 200 лей.
      </p>
    </section>
  );
}

function Lines({ of }: { of: CommissionMonthDto }) {
  const { shown, more } = useShown(
    of.lines,
    10,
    (count) => `Показать все ${count} ${plural(count, 'занятие', 'занятия', 'занятий')}`,
  );
  if (!of.lines.length)
    return (
      <section className="card">
        <Empty
          mood="time"
          title="За этот месяц занятий ещё нет"
          text="Строка появится, когда менеджер подтвердит результат урока."
        />
      </section>
    );
  return (
    <section className="card section">
      <h2>Занятия</h2>
      <div className="table-wrap">
        <table className="data cards charges">
          <thead>
            <tr>
              <th>Урок</th>
              <th>Ученик</th>
              <th className="r">Цена</th>
              <th className="r">Ваша доля</th>
              <th className="r">Комиссия</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((x) => {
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
                  <td data-label="Ваша доля" className="r num">
                    {lei(x.share)}
                  </td>
                  <td data-label="Комиссия" className="cell-act r num">
                    {x.reversed ? <s>{lei(x.charged)}</s> : <b>{lei(x.amount)}</b>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {more}
      {of.truncated && <p className="muted">Показаны последние 500 занятий, в сумму вошли все.</p>}
    </section>
  );
}
