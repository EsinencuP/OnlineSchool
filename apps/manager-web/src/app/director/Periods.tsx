import {
  closeDirectorPeriod,
  createDirectorPeriod,
  getDirectorPeriodDisputes,
  type PeriodDto,
} from '@online-school/api-contracts';
import { Hourglass, ListChecks, Lock, TriangleAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useData } from '../../api/data';
import { dayKey, fmtDate, fmtDateTime, plural, schoolIso } from '../../shared/format';
import { useNow } from '../../shared/now';
import { Badge, Empty } from '../../shared/ui';
import { bani, checkedMark, fromBani, lei, monthName, shiftMonth } from '../commission';
import { Act, Check, Select } from '../form';
import { PageHead, StartSteps } from '../parts';
import { Ready } from '../state';
import { useUrl } from '../url';
import { teachersOf, useAcademyCommission, usePeriods, useStaff, useUnresolved } from './data';
import { FinanceTabs } from './FinanceTabs';

const monthOf = (x: PeriodDto) => dayKey(x.startsAt).slice(0, 7);
const midnight = (month: string) => schoolIso(`${month}-01`, '00:00');
const lessonsOf = (n: number) => `${n} ${plural(n, 'урок', 'урока', 'уроков')}`;

/** Question of the page: which month can be closed and what stops it. */
export function Periods() {
  const data = usePeriods();
  return (
    <>
      <PageHead
        title="Финансы"
        text="Месяц закрывают, когда у всех уроков есть итог и комиссия сверена."
      />
      <FinanceTabs />
      <Ready of={data} rows={5}>
        {({ items }) => {
          const all = [...items].sort((a, b) => b.startsAt.localeCompare(a.startsAt));
          const closed = all.filter((x) => x.closedAt);
          return (
            <>
              {all
                .filter((x) => !x.closedAt)
                .reverse()
                .map((x) => (
                  <OpenPeriod key={x.id} of={x} />
                ))}
              <NewPeriod known={items.map(monthOf)} />
              <section className="card section">
                <h2>Закрытые периоды</h2>
                {closed.length ? (
                  <ul className="rows">
                    {closed.map((x) => (
                      <li key={x.id} className="row">
                        <span className="attn-mark tone-teal" aria-hidden="true">
                          <Lock size={18} />
                        </span>
                        <span className="grow">
                          <b className="month">{monthName(monthOf(x))}</b>
                          <span className="row-sub">
                            Закрыт {x.closedAt && fmtDateTime(x.closedAt)}
                          </span>
                        </span>
                        <Link className="link" to={`/director/finance?month=${monthOf(x)}`}>
                          Комиссия
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Empty title="Закрытых месяцев ещё нет" />
                )}
              </section>
            </>
          );
        }}
      </Ready>
    </>
  );
}

function OpenPeriod({ of }: { of: PeriodDto }) {
  const last = fmtDate(new Date(Date.parse(of.endsAt) - 1).toISOString());
  const ahead = Date.parse(of.startsAt) > Date.parse(useNow());
  const state = !of.finished
    ? (['blue', <Hourglass key="i" />, ahead ? 'Ещё не начался' : 'Идёт'] as const)
    : of.blockers
      ? (['coral', <TriangleAlert key="i" />, 'Закрыть пока нельзя'] as const)
      : (['yellow', <ListChecks key="i" />, 'Осталось закрыть'] as const);
  return (
    <section className="card section">
      <div className="card-head">
        <h2 className="month">{monthName(monthOf(of))}</h2>
        <Badge tone={state[0]} icon={state[1]}>
          {state[2]}
        </Badge>
      </div>
      {of.finished ? (
        <Closing of={of} />
      ) : (
        <p>
          Последний день {last}. {of.blockers > 0 && `Уже ждут итога: ${lessonsOf(of.blockers)}.`}
        </p>
      )}
    </section>
  );
}

/** What is left before the month is closed, step by step. */
function Closing({ of }: { of: PeriodDto }) {
  const url = useUrl();
  const disputes = useData(`director/periods/${of.id}/disputes`, (o) =>
    getDirectorPeriodDisputes(of.id, undefined, o),
  );
  const lessons = useUnresolved(of.id).data?.items.filter((x) => x.kind === 'UNACCRUED_LESSON');
  const month = monthOf(of);
  const staff = useStaff();
  const commission = useAcademyCommission(month, staff.data && teachersOf(staff.data.items));
  const owed = commission.data?.filter((x) => bani(x.total));
  const total = owed?.reduce((all, x) => all + bani(x.total), 0);
  const sum = total === undefined ? undefined : lei(fromBani(total));
  // The mark is given on the page of the commission for this very sum: a new sum is checked again.
  const checked = sum !== undefined && url.get('checked') === checkedMark(month, total!);
  return (
    <Ready of={disputes} rows={2}>
      {({ total: disputed, revision }) => (
        <>
          <StartSteps
            of={[
              [
                'Итоги уроков',
                of.blockers ? `${lessonsOf(of.blockers)} без итога` : 'У каждого урока есть итог',
                !of.blockers,
                true,
              ],
              [
                'Споры',
                disputed ? `Открытых: ${disputed}` : 'Открытых споров нет',
                !disputed,
                true,
              ],
              [
                'Комиссия',
                owed
                  ? `${sum} у ${owed.length} ${plural(owed.length, 'преподавателя', 'преподавателей', 'преподавателей')}. ${checked ? 'Суммы сверены' : 'Сверьте суммы'}`
                  : 'Сверьте суммы преподавателей',
                checked,
              ],
            ]}
          />
          {of.blockers > 0 && Boolean(lessons?.length) && (
            <ul className="rows">
              {lessons!.slice(0, 10).map((x) => (
                <li key={x.id} className="row">
                  <span className="grow">
                    <b>{x.studentName ?? 'Ученик не указан'}</b>
                    <span className="row-sub">
                      {fmtDateTime(x.at)}, {x.teacherName ?? 'преподаватель не указан'}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div className="steps">
            <Link
              className={`btn btn-sm ${checked ? 'btn-ghost' : 'btn-dark'}`}
              to={`/director/finance?month=${month}&check=1`}
            >
              {checked ? 'Открыть комиссию' : 'Сверить комиссию'}
            </Link>
            <Act
              label="Закрыть месяц"
              button="Закрыть"
              tone="btn-danger"
              disabled={of.blockers > 0 || !checked}
              run={(command) => {
                const body = disputed && revision ? { disputesRevision: revision } : {};
                return command.run(
                  body,
                  (o) => closeDirectorPeriod(of.id, body, o),
                  'Месяц закрыт',
                );
              }}
            >
              <p>
                Комиссия за {monthName(month)}: <b className="num">{sum}</b>. Открыть месяц снова
                нельзя: если потом найдётся ошибка, исправление запишется в текущий месяц.
              </p>
              {disputed > 0 && (
                <Check
                  key={revision}
                  label={`Закрываю с открытыми спорами: ${disputed}. Их решат позже отдельной записью.`}
                  required
                />
              )}
            </Act>
            {disputed > 0 && (
              <Link className="btn btn-ghost btn-sm" to="/director/decisions">
                Разобрать споры
              </Link>
            )}
          </div>
          {!checked && !of.blockers && (
            <p className="muted">Закрыть месяц можно после отметки «Суммы сверены» в комиссии.</p>
          )}
        </>
      )}
    </Ready>
  );
}

/** A period is a calendar month; only a month without a period can be opened. */
function NewPeriod({ known }: { known: string[] }) {
  const current = dayKey(useNow()).slice(0, 7);
  const free = [0, 1].map((by) => shiftMonth(current, by)).filter((x) => !known.includes(x));
  if (!free.length) return null;
  return (
    <Act
      label="Открыть новый месяц"
      button="Открыть"
      run={(command, input) => {
        const month = input.month ?? current;
        const body = { startsAt: midnight(month), endsAt: midnight(shiftMonth(month, 1)) };
        return command.run(body, (o) => createDirectorPeriod(body, o), 'Месяц открыт');
      }}
    >
      <Select name="month" label="Месяц" options={free.map((x) => [x, monthName(x)])} />
    </Act>
  );
}
