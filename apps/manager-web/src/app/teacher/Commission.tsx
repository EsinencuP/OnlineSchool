import {
  getTeacherCommission,
  type CommissionMonthDto,
  type MonthPointsDto,
} from '@online-school/api-contracts';
import { useData } from '../../api/data';
import { HBarList, ShareBar } from '../../shared/analytics';
import { Empty } from '../../shared/ui';
import {
  bani,
  commissionByPupil,
  CommissionLines,
  fromBani,
  lei,
  monthParts,
  MonthNav,
  ofMonth,
  PointScales,
  shiftMonth,
  useMonth,
} from '../commission';
import { PageHead } from '../parts';
import { Ready } from '../state';

/** Question of the page: how much I transfer to the academy for a month and why. */
export function TeacherCommission() {
  const nav = useMonth();
  const { month, current } = nav;
  const data = useData(`teacher/commission/${month}`, (o) => getTeacherCommission({ month }, o));
  return (
    <>
      <PageHead title="Комиссия">
        <MonthNav {...nav} />
      </PageHead>
      <Ready of={data} rows={6}>
        {(x) => <Month of={x} open={month === current} />}
      </Ready>
    </>
  );
}

function Month({ of, open }: { of: CommissionMonthDto; open: boolean }) {
  const next = shiftMonth(of.month, 1);
  const parts = monthParts(of);
  return (
    <>
      <div className="commission-top">
        <section className="tile tone-teal commission-sum">
          <h2>{open ? 'Комиссия академии на сегодня' : 'Перечислить академии'}</h2>
          <b className="big num">{lei(of.total)}</b>
          <p>
            {open
              ? `Месяц ещё идёт, сумма растёт после каждого подтверждённого урока. Перевести её нужно до 10 ${ofMonth(next)}.`
              : `Срок перевода был до 10 ${ofMonth(next)}. Поступление подтверждает руководитель.`}
          </p>
        </section>
        <section className="card section">
          <h2>Из чего складывается</h2>
          {parts && (
            <ShareBar
              label="Доля преподавателя и комиссия академии"
              parts={[
                {
                  key: 'kept',
                  label: 'Остаётся вам',
                  value: parts.kept,
                  color: 'var(--yellow-tile)',
                  display: lei(fromBani(parts.kept)),
                },
                {
                  key: 'due',
                  label: 'Комиссия',
                  value: parts.fee,
                  color: 'var(--teal-tile)',
                  display: lei(fromBani(parts.fee)),
                },
              ]}
            />
          )}
          <p>
            {parts && (
              <>
                Подтверждённые занятия стоят <b className="num">{lei(fromBani(parts.worth))}</b>
                .{' '}
              </>
            )}
            Семьи платят вам напрямую, а комиссию вы переводите академии сами.
          </p>
          {bani(of.corrected) !== 0 && (
            <p>
              Исправления за месяц: <b className="num">{lei(of.corrected)}</b>, они уже учтены.
            </p>
          )}
          {parts && parts.moved !== 0 && (
            <p>
              Сумма перевода {parts.moved > 0 ? 'больше' : 'меньше'} комиссии за эти занятия на{' '}
              <b className="num">{lei(fromBani(Math.abs(parts.moved)))}</b>: исправление входит в
              тот месяц, когда его сделали, а не в месяц урока.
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
            rows={commissionByPupil(of.lines)}
            empty="Занятий пока нет"
          />
        </section>
      </div>
      <Lines of={of} />
    </>
  );
}

/** The share of a teacher for the whole month. */
function Points({ of, month }: { of: MonthPointsDto | null; month: string }) {
  if (!of)
    return (
      <section className="card section">
        <h2>Ваша доля</h2>
        <p className="muted">Баллы за этот месяц ещё не посчитаны.</p>
      </section>
    );
  return (
    <section className="card section">
      <h2>
        Ваша доля с урока: <span className="num">{lei(of.share)}</span>
      </h2>
      <PointScales of={of} />
      <p className="muted">
        200 лей и ещё 5 лей за каждый балл. Посчитано на 1 {ofMonth(month)} и не меняется до конца
        месяца. За неявку и позднюю отмену ваша доля всегда 200 лей.
      </p>
    </section>
  );
}

function Lines({ of }: { of: CommissionMonthDto }) {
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
      <CommissionLines of={of} share="Ваша доля" />
    </section>
  );
}
