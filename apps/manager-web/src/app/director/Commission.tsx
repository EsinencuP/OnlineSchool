import {
  correctCommission,
  correctTeacherPoints,
  type CommissionLineDto,
  type MonthPointsDto,
} from '@online-school/api-contracts';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { SortTh, useSort } from '../../shared/analytics';
import { Chart } from '../../shared/Chart';
import { dayKey, fmtDateTime } from '../../shared/format';
import { useNow } from '../../shared/now';
import { Avatar, Empty, Notice, Panel } from '../../shared/ui';
import {
  bani,
  checkedMark,
  CommissionLines,
  fromBani,
  lei,
  monthName,
  monthParts,
  MonthNav,
  monthShort,
  ofMonth,
  PointScales,
  REASON,
  shiftMonth,
  useMonth,
} from '../commission';
import { Act, Area, Form, Input } from '../form';
import { useCommand } from '../../api/command';
import { Facts, openable, PageHead, Section } from '../parts';
import { ProblemNote, Ready } from '../state';
import { useUrl } from '../url';
import { teachersOf, useAcademyCommission, useStaff, type TeacherMonth } from './data';
import { FinanceTabs } from './FinanceTabs';

const sum = (all: number[]) => all.reduce((a, b) => a + b, 0);
const total = (all: TeacherMonth[], field: 'corrected' | 'total') =>
  fromBani(sum(all.map((x) => bani(x[field]))));

/** Lessons that were given back to the family are worth nothing here. */
const worthOf = (x: TeacherMonth) => monthParts(x)?.worth ?? null;
const worthText = (sum: number | null) => (sum === null ? '—' : lei(fromBani(sum)));

/** Questions of the page: how much the teachers owe for a month, from whom and for which lessons. */
export function Commission() {
  const url = useUrl();
  const nav = useMonth();
  const { month, current } = nav;
  const staff = useStaff();
  const teachers = staff.data && teachersOf(staff.data.items);
  const data = useAcademyCommission(month, teachers);
  const before = useAcademyCommission(shiftMonth(month, -1), teachers);
  const opened = data.data?.find((x) => x.teacherId === url.get('teacher'));
  return (
    <>
      <PageHead title="Финансы">
        <MonthNav {...nav} />
      </PageHead>
      <FinanceTabs />
      <ProblemNote error={staff.error} retry={staff.reload} />
      <Ready of={data} rows={8}>
        {(all) => (
          <>
            {url.get('check') && (
              <Notice tone="blue">
                Сверяете комиссию за {monthName(month)}, чтобы закрыть месяц. Откройте
                преподавателя, чтобы увидеть его занятия.
                <div className="notice-acts">
                  <Link
                    className="btn btn-dark btn-sm"
                    to={`/director/finance/periods?checked=${checkedMark(month, sum(all.map((x) => bani(x.total))))}`}
                  >
                    Суммы сверены
                  </Link>
                  <Link className="btn btn-ghost btn-sm" to="/director/finance/periods">
                    Вернуться без отметки
                  </Link>
                </div>
              </Notice>
            )}
            <div className="commission-top">
              <Sum of={all} month={month} open={month === current} />
              <section className="card section">
                <h2>Как растёт комиссия</h2>
                <Growth of={all} before={before.data} month={month} open={month === current} />
              </section>
            </div>
            <Teachers of={all} open={(teacher) => url.set({ teacher })} />
          </>
        )}
      </Ready>
      {opened && (
        <TeacherWindow of={opened} month={month} onClose={() => url.set({ teacher: null })} />
      )}
    </>
  );
}

function Sum({ of, month, open }: { of: TeacherMonth[]; month: string; open: boolean }) {
  const next = shiftMonth(month, 1);
  const corrected = total(of, 'corrected');
  const worth = of.map(worthOf);
  return (
    <section className="tile tone-teal commission-sum">
      <h2>{open ? 'Начислено на сегодня' : `Начислено за ${monthShort(month)}`}</h2>
      <b className="big num">{lei(total(of, 'total'))}</b>
      <div>
        <p>
          Занятия стоили семьям{' '}
          <b className="num">
            {worthText(worth.includes(null) ? null : sum(worth.map((x) => x ?? 0)))}
          </b>
          {bani(corrected) !== 0 && (
            <>
              , исправления за месяц <b className="num">{lei(corrected)}</b> уже учтены
            </>
          )}
          .
        </p>
        <p>
          Преподаватели переводят комиссию до 10 {ofMonth(next)}. Поступления, долг и оспоренные
          суммы платформа пока не ведёт: сверяйте их по счёту академии.
        </p>
      </div>
    </section>
  );
}

/** The month against the previous one: the same day of both months is one point. */
function Growth({
  of,
  before,
  month,
  open,
}: {
  of: TeacherMonth[];
  before: TeacherMonth[] | undefined;
  month: string;
  open: boolean;
}) {
  const today = Number(dayKey(useNow()).slice(8));
  const past = shiftMonth(month, -1);
  const size = (m: string) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).getUTCDate();
  const days = Array.from({ length: Math.max(size(month), size(past)) }, (_, i) => i + 1);
  const grow = (all: TeacherMonth[] | undefined, m: string, last: number) => {
    const lines = (all ?? []).flatMap((x) => x.lines);
    const on = (day: number) =>
      sum(
        lines
          .filter((x) => dayKey(x.chargedAt) === `${m}-${String(day).padStart(2, '0')}`)
          .map((x) => bani(x.charged)),
      );
    let whole = 0;
    return days.map((day) => {
      if (!all || day > last) return null;
      whole += on(day);
      return whole / 100;
    });
  };
  const format = (v: number) => lei(v.toFixed(2));
  return (
    <Chart
      label={`Комиссия с начала месяца: ${monthName(month)} и ${monthName(past)}`}
      labels={days.map(String)}
      tipTitle={(i) => `${days[i]} число`}
      height={220}
      series={[
        {
          key: 'now',
          name: monthShort(month),
          color: 'var(--teal)',
          type: 'area',
          values: grow(of, month, open ? today : size(month)),
          format,
        },
        {
          key: 'before',
          name: monthShort(past),
          color: 'var(--violet)',
          type: 'line',
          values: grow(before, past, size(past)),
          format,
        },
      ]}
    />
  );
}

type Column = 'name' | 'lessons' | 'price' | 'share' | 'total';
const VALUE: Record<Column, (x: TeacherMonth) => string | number | null> = {
  name: (x) => x.teacherName,
  lessons: (x) => monthParts(x)?.count ?? x.lines.length,
  price: worthOf,
  share: (x) => (x.points ? bani(x.points.share) : null),
  total: (x) => bani(x.total),
};
const value = (x: TeacherMonth, key: Column) => VALUE[key](x);

function Teachers({ of, open }: { of: TeacherMonth[]; open: (id: string) => void }) {
  const { sorted, sort, toggle } = useSort<TeacherMonth, Column>(
    of,
    { key: 'total', dir: 'desc' },
    value,
  );
  if (!of.length)
    return (
      <section className="card">
        <Empty title="Преподавателей пока нет" text="Пригласите первого в разделе «Команда»." />
      </section>
    );
  return (
    <section className="card section">
      <h2>По преподавателям</h2>
      <div className="table-wrap">
        <table className="data cards">
          <thead>
            <tr>
              <SortTh k="name" sort={sort} onSort={toggle}>
                Преподаватель
              </SortTh>
              <SortTh k="lessons" sort={sort} onSort={toggle} align="r">
                Занятий
              </SortTh>
              <SortTh k="price" sort={sort} onSort={toggle} align="r">
                Стоили семьям
              </SortTh>
              <SortTh k="share" sort={sort} onSort={toggle} align="r">
                Доля с урока
              </SortTh>
              <SortTh k="total" sort={sort} onSort={toggle} align="r">
                Комиссия
              </SortTh>
            </tr>
          </thead>
          <tbody>
            {sorted.map((x) => (
              <tr key={x.teacherId} {...openable(() => open(x.teacherId))}>
                <td className="cell-main">
                  <span className="cell-person">
                    <Avatar name={x.teacherName} />
                    <b>{x.teacherName}</b>
                  </span>
                </td>
                <td data-label="Занятий" className="r num">
                  {monthParts(x)?.count ?? `${x.lines.length}+`}
                </td>
                <td data-label="Стоили семьям" className="r num">
                  {worthText(worthOf(x))}
                </td>
                <td data-label="Доля с урока" className="r num">
                  {x.points ? lei(x.points.share) : '—'}
                </td>
                <td className="cell-act r num">
                  <b>{lei(x.total)}</b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function TeacherWindow({
  of,
  month,
  onClose,
}: {
  of: TeacherMonth;
  month: string;
  onClose: () => void;
}) {
  const [line, setLine] = useState<CommissionLineDto>();
  return (
    <Panel title={of.teacherName} header={<Avatar name={of.teacherName} />} onClose={onClose}>
      <div className="window-cols">
        <Section title={`Комиссия, ${monthName(month)}`}>
          <b className="big num">{lei(of.total)}</b>
          <Facts
            of={[
              ['Занятия стоили семьям', worthText(worthOf(of))],
              ['Остаётся преподавателю', worthText(monthParts(of)?.kept ?? null)],
              ['Начислено', lei(of.charged)],
              ['Исправления', bani(of.corrected) ? lei(of.corrected) : 'не было'],
            ]}
          />
          <Link className="link" to={`/director/team?tab=teachers&person=TEACHER:${of.teacherId}`}>
            Открыть карточку преподавателя
          </Link>
        </Section>
        <Section title="Баллы и доля">
          <Points of={of.points} teacherId={of.teacherId} month={month} />
        </Section>
      </div>
      <Section title="Занятия">
        {of.lines.length ? (
          <CommissionLines of={of} share="Преподавателю" open={setLine} />
        ) : (
          <Empty
            mood="time"
            title="Занятий ещё нет"
            text="Строка появится, когда менеджер подтвердит результат урока."
          />
        )}
      </Section>
      {line && <LineWindow of={line} onClose={() => setLine(undefined)} />}
    </Panel>
  );
}

/** How the commission of one lesson was counted, and the only place where it can be corrected. */
function LineWindow({ of, onClose }: { of: CommissionLineDto; onClose: () => void }) {
  return (
    <Panel title={of.studentName} variant="modal" onClose={onClose}>
      <Facts
        of={[
          ['Урок', `${of.subjectName}, ${fmtDateTime(of.lessonAt)}`],
          ['Основание', REASON[of.reason]?.text ?? 'Урок проведён'],
          ['Цена занятия', lei(of.price)],
          ['Преподавателю', lei(of.share)],
          ['Комиссия', <b key="sum">{lei(of.amount)}</b>],
          ...of.corrections.map(
            (c) =>
              [`Исправлено ${fmtDateTime(c.at)}`, `${lei(c.delta)}: ${c.reason}`] as [
                string,
                string,
              ],
          ),
        ]}
      />
      {of.reversed ? (
        <Notice tone="blue">Занятие вернули семье, комиссии за него нет.</Notice>
      ) : (
        <Correction of={of} onDone={onClose} />
      )}
    </Panel>
  );
}

function Correction({ of, onDone }: { of: CommissionLineDto; onDone: () => void }) {
  const command = useCommand();
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button type="button" className="btn btn-ghost btn-sm back" onClick={() => setOpen(true)}>
        Исправить комиссию
      </button>
    );
  return (
    <Form
      command={command}
      button="Исправить"
      submit={async (input) => {
        const body = {
          amount: (input.amount ?? '').replace(',', '.'),
          reason: input.reason ?? '',
        };
        const result = await command.run(
          body,
          (o) => correctCommission(of.id, body, o),
          'Комиссия исправлена',
        );
        if (result) onDone();
      }}
    >
      <Input
        name="amount"
        label="Правильная комиссия, лей"
        inputMode="decimal"
        pattern="\d+([.,]\d{1,2})?"
        defaultValue={String(Number(of.amount))}
        hint="Меньше цены занятия. Прежняя сумма останется в истории."
        required
      />
      <Area name="reason" label="Почему" required minLength={5} maxLength={500} />
    </Form>
  );
}

function Points({
  of,
  teacherId,
  month,
}: {
  of: MonthPointsDto | null;
  teacherId: string;
  month: string;
}) {
  if (!of) return <p className="muted">Баллы за этот месяц ещё не посчитаны.</p>;
  return (
    <>
      <p>
        Доля с урока <b className="num">{lei(of.share)}</b>: 200 лей и по 5 лей за каждый балл.
      </p>
      <PointScales of={of} />
      {of.reason && <Notice tone="blue">Исправлено руководителем: {of.reason}</Notice>}
      <Act
        label="Исправить баллы"
        button="Исправить"
        run={(command, input) => {
          const body = {
            month,
            eligibleMonths: Number(input.months),
            activeStudents: Number(input.pupils),
            reason: input.reason ?? '',
          };
          return command.run(
            body,
            (o) => correctTeacherPoints(teacherId, body, o),
            'Баллы исправлены',
          );
        }}
      >
        <p>
          Комиссия за уроки этого месяца пересчитается, разница запишется исправлением. Неявки и
          поздние отмены не изменятся.
        </p>
        <div className="form-row">
          <Input
            name="months"
            label="Полных месяцев работы"
            type="number"
            min={0}
            defaultValue={of.eligibleMonths}
            required
          />
          <Input
            name="pupils"
            label="Учеников"
            type="number"
            min={0}
            defaultValue={of.activeStudents}
            required
          />
        </div>
        <Area name="reason" label="Почему" required minLength={5} maxLength={500} />
      </Act>
    </>
  );
}
