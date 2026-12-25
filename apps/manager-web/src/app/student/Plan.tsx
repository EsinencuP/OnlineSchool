import {
  getStudentSubscription,
  getStudentSubscriptionLedger,
  getStudentSubscriptionPayments,
  type StudentSubjectDto,
} from '@online-school/api-contracts';
import { Minus, Pause, Play, Plus } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useData } from '../../api/data';
import { byNumber } from '../../api/pages';
import { fmtDate, fmtMoney, plural } from '../../shared/format';
import { subjectArt } from '../../shared/subjects';
import { Badge, Empty, Notice } from '../../shared/ui';
import { PageHead } from '../parts';
import { Ready } from '../state';
import { usePlanned, useSubjects } from './data';

export function StudentPlan() {
  const subjects = useSubjects();
  const [params, setParams] = useSearchParams();
  return (
    <>
      <PageHead title="Мои занятия" />
      <Ready of={subjects} rows={5}>
        {({ items }) => {
          const subject = items.find((x) => x.subjectId === params.get('subject')) ?? items[0];
          if (!subject)
            return (
              <section className="card">
                <Empty
                  mood="rest"
                  title="Предметов пока нет"
                  text="Менеджер добавит предмет, и здесь появятся твои занятия."
                />
              </section>
            );
          return (
            <>
              {items.length > 1 && (
                <div className="chips" role="group" aria-label="Предмет">
                  {items.map((x) => (
                    <button
                      key={x.subjectId}
                      type="button"
                      className="chip"
                      aria-pressed={x === subject}
                      onClick={() => setParams({ subject: x.subjectId }, { replace: true })}
                    >
                      <span className={`chip-sign tone-${subjectArt(x.subjectName).tone}`}>
                        <img src={subjectArt(x.subjectName).symbol} alt="" />
                      </span>
                      {x.subjectName}
                    </button>
                  ))}
                </div>
              )}
              <Period key={subject.subjectId} of={subject} />
            </>
          );
        }}
      </Ready>
    </>
  );
}

const LEDGER = {
  DEDUCTION: { Icon: Minus, tone: 'neutral' },
  CREDIT: { Icon: Plus, tone: 'teal' },
  FREEZE: { Icon: Pause, tone: 'blue' },
  UNFREEZE: { Icon: Play, tone: 'teal' },
} as const;

function Period({ of }: { of: StudentSubjectDto }) {
  const id = of.subscriptions[0]?.subscriptionId;
  const planned = usePlanned()(of.subjectName);
  const scope = id ? { subscriptionId: id } : {};
  const plan = useData(id ? `student/plan/${id}` : null, (o) => getStudentSubscription(scope, o));
  const ledger = useData(id ? `student/ledger/${id}` : null, (o) =>
    byNumber((page) => getStudentSubscriptionLedger({ ...scope, page, pageSize: 50 }, o)),
  );
  const payments = useData(id ? `student/payments/${id}` : null, (o) =>
    byNumber((page) => getStudentSubscriptionPayments({ ...scope, page, pageSize: 20 }, o)),
  );
  const { tone, icon } = subjectArt(of.subjectName);
  if (!id)
    return (
      <section className="card">
        <Empty
          mood="time"
          title="Период ещё не открыт"
          text="Менеджер откроет занятия после оплаты."
        />
      </section>
    );
  return (
    <>
      <Ready of={plan} rows={3}>
        {(x) => (
          <section className={`next-lesson squared tone-${tone}`} aria-label="Текущий период">
            <div>
              <h2>{of.subjectName}</h2>
              <p className="next-when">
                <span className="next-main">
                  {x.lessonsRemaining === null
                    ? 'Нет данных'
                    : `${x.lessonsRemaining} ${plural(x.lessonsRemaining, 'урок', 'урока', 'уроков')} осталось`}
                </span>
                {!!x.lessonsRemaining && planned && <span className="next-in">{planned}</span>}
              </p>
              {x.lessonsTotal !== null && x.lessonsRemaining !== null && (
                <div
                  className="lesson-dots"
                  role="img"
                  aria-label={`Прошло ${x.lessonsTotal - x.lessonsRemaining} из ${x.lessonsTotal}`}
                >
                  {Array.from({ length: x.lessonsTotal }, (_, i) => (
                    <i key={i} className={i < x.lessonsTotal! - x.lessonsRemaining! ? 'on' : ''} />
                  ))}
                </div>
              )}
              <p>
                {x.lessonsTotal !== null &&
                  x.lessonsRemaining !== null &&
                  `Прошло ${x.lessonsTotal - x.lessonsRemaining} из ${x.lessonsTotal}. `}
                {x.validFrom && x.validUntil
                  ? `Период: ${fmtDate(x.validFrom)} – ${fmtDate(x.validUntil)}`
                  : ''}
              </p>
              {x.isFrozen && (
                <Badge tone="navy" icon={<Pause />}>
                  Заморожен{x.frozenUntil ? ` до ${fmtDate(x.frozenUntil)}` : ''}
                </Badge>
              )}
            </div>
            <img className="next-art" src={icon} alt="" />
          </section>
        )}
      </Ready>
      {plan.data?.isFrozen && (
        <Notice tone="blue">
          Пока период заморожен, уроки не назначаются и не списываются. Задания и материалы остаются
          открытыми.
        </Notice>
      )}
      <div className="cols-half" style={{ alignItems: 'start' }}>
        <section className="card section">
          <h2>Как менялся остаток</h2>
          <Ready of={ledger} rows={4}>
            {({ items }) =>
              items.length ? (
                <ul className="ledger">
                  {items.map((x) => {
                    const { Icon, tone: mark } = LEDGER[x.type];
                    return (
                      <li key={x.entryId}>
                        <span className={`goal-flag tone-${mark}`}>
                          <Icon size={17} aria-hidden="true" />
                        </span>
                        <span className="grow">
                          <b>{x.description}</b>
                          <span className="row-sub">{fmtDate(x.entryDate)}</span>
                        </span>
                        {x.balanceAfter !== null && (
                          <span className="ledger-rest">
                            <b>{Number(x.balanceAfter)}</b> осталось
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <Empty mood="time" title="Записей пока нет" />
              )
            }
          </Ready>
        </section>
        <section className="card section">
          <h2>Оплаченные периоды</h2>
          <Ready of={payments} rows={2}>
            {({ items }) =>
              items.length ? (
                <ul className="ledger">
                  {items.map((x) => (
                    <li key={x.paymentId}>
                      <span className="grow">
                        <b>{x.description}</b>
                        <span className="row-sub">{fmtDate(x.confirmedAt)}</span>
                      </span>
                      <b>{fmtMoney(x.amount, x.currency)}</b>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty mood="time" title="Оплат пока нет" />
              )
            }
          </Ready>
        </section>
      </div>
    </>
  );
}
