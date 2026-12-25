import {
  getPurchase,
  listFamilyReceipts,
  listPurchases,
  type FamilyReceiptDto,
  type PurchaseDto,
} from '@online-school/api-contracts';
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../api/data';
import { byNumber } from '../api/pages';
import { Segmented } from '../shared/analytics';
import { fmtDate, fmtMoney, relative } from '../shared/format';
import { useNow } from '../shared/now';
import { Avatar, Badge, Empty, Panel, SubjectSign } from '../shared/ui';
import { PURCHASE_STATE, RECEIPT_QUESTION, RECEIPT_STATE } from './labels';
import { Mark, openable, PageHead } from './parts';
import { Purchase } from './pupil/Purchase';
import { Ready } from './state';
import { useReturn, useUrl } from './url';

type View = 'check' | 'question' | 'wait' | 'done' | 'closed';
const STATES = {
  check: ['CHECKING'],
  question: ['QUESTION'],
  done: ['VERIFIED'],
  closed: ['REJECTED', 'REVOKED'],
} as const;

export const useReceipts = (state: FamilyReceiptDto['state'], page = 1) =>
  useData(`family-receipts?${state}&${page}`, (o) => listFamilyReceipts({ state, page }, o));
/** A queue of work has to know every receipt, not only the first page. */
export const useAllReceipts = (state: FamilyReceiptDto['state']) =>
  useData(`family-receipts?${state}&all`, (o) =>
    byNumber((page) => listFamilyReceipts({ state, page }, o)),
  );
const useWaiting = (page = 1) =>
  useData(`purchases?open&${page}`, (o) => listPurchases({ scope: 'OPEN', page }, o));

/** Question of the screen: which money to check now, and who has not paid yet. */
export function Payments({
  role,
  tabs,
}: {
  role: 'manager' | 'director';
  /** The director finds payments among other pages about money. */
  tabs?: ReactNode;
}) {
  const url = useUrl();
  const view = (url.get('view') || 'check') as View;
  const check = useReceipts('CHECKING');
  const question = useReceipts('QUESTION');
  const wait = useWaiting();
  const id = url.get('purchase');
  const back = useReturn();
  const open = (purchase: string | undefined) => purchase && url.set({ purchase });
  return (
    <>
      <PageHead
        title={tabs ? 'Финансы' : 'Оплаты'}
        text="Семьи платят преподавателям. Здесь сверяют квитанции и открывают занятия."
      />
      {tabs}
      <section className="card section">
        <Segmented<View>
          label="Раздел"
          value={view}
          onChange={(v) => url.set({ view: v === 'check' ? null : v })}
          options={[
            ['check', 'Проверить', check.data?.total],
            ['question', 'Есть вопрос', question.data?.total],
            ['wait', 'Ждём оплату', wait.data?.total],
            ['done', 'Проверенные'],
            ['closed', 'Не засчитаны'],
          ]}
        />
        {view === 'wait' ? (
          <Waiting open={open} />
        ) : (
          STATES[view].map((state) => <Receipts key={state} state={state} open={open} />)
        )}
      </section>
      {id && (
        <PurchaseWindow id={id} role={role} onClose={back(() => url.set({ purchase: null }))} />
      )}
    </>
  );
}

const EMPTY: Record<string, [string, string]> = {
  CHECKING: ['Проверять нечего', 'Новые квитанции появятся здесь.'],
  QUESTION: ['Вопросов нет', 'Сюда попадают переводы, которые не сходятся.'],
  VERIFIED: ['Проверенных пока нет', 'Здесь будут все подтверждённые переводы.'],
  REJECTED: ['Отклонённых нет', 'Сюда попадают неверные квитанции.'],
  REVOKED: ['Отозванных нет', 'Сюда попадают переводы, которые вернулись семье.'],
};

function Pages({
  page,
  total,
  size,
  go,
}: {
  page: number;
  total: number;
  size: number;
  go: (n: number) => void;
}) {
  if (total <= size) return null;
  return (
    <div className="toolbar">
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        disabled={page < 2}
        onClick={() => go(page - 1)}
      >
        Назад
      </button>
      <span className="num">
        {page} из {Math.ceil(total / size)}
      </span>
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        disabled={page * size >= total}
        onClick={() => go(page + 1)}
      >
        Дальше
      </button>
    </div>
  );
}

/** The last record of the last page has just been done: show the page before it. */
function StepBack({ total, size, go }: { total: number; size: number; go: (n: number) => void }) {
  const last = Math.max(1, Math.ceil(total / size));
  useEffect(() => go(last), [go, last]);
  return null;
}

/** What the manager compares with the picture: who paid, to whom, how much and when. */
function ReceiptCard({
  of,
  now,
  onOpen,
}: {
  of: FamilyReceiptDto;
  now: string;
  onOpen: () => void;
}) {
  const question = of.questions.find((q) => !q.resolvedAt);
  return (
    <button type="button" className="receipt" onClick={onOpen}>
      <span className="cell-person">
        <Avatar name={of.student.name} />
        <span>
          <b>{of.student.name}</b>
          <span className="sub">платит {of.payer.name}</span>
        </span>
      </span>
      <b className="receipt-sum num">{fmtMoney(of.amount, of.currency)}</b>
      <span>
        {of.teacher.name}
        <span className="sub">переведено {fmtDate(of.paidOn)}</span>
      </span>
      {question ? (
        <Badge tone="coral">{RECEIPT_QUESTION[question.kind]}</Badge>
      ) : (
        of.similar > 0 && <Badge tone="yellow">Похоже на повтор</Badge>
      )}
      <span className="receipt-foot">
        <span className="sub">внесена {relative(of.registeredAt, now)}</span>
        <span className="btn btn-dark btn-sm">{question ? 'Разобрать' : 'Сверить'}</span>
      </span>
    </button>
  );
}

function Receipts({
  state,
  open,
}: {
  state: FamilyReceiptDto['state'];
  open: (id: string | undefined) => void;
}) {
  const [page, setPage] = useState(1);
  const now = useNow();
  const data = useReceipts(state, page);
  return (
    <Ready of={data}>
      {({ items, total, pageSize }) =>
        items.length && (state === 'CHECKING' || state === 'QUESTION') ? (
          <>
            <ul className="receipts">
              {items.map((x) => (
                <li key={x.id}>
                  <ReceiptCard of={x} now={now} onOpen={() => open(x.allocations[0]?.purchaseId)} />
                </li>
              ))}
            </ul>
            <Pages page={page} total={total} size={pageSize} go={setPage} />
          </>
        ) : items.length ? (
          <>
            <div className="table-wrap">
              <table className="data cards">
                <thead>
                  <tr>
                    <th scope="col">Ученик</th>
                    <th scope="col">Преподаватель</th>
                    <th scope="col">Сумма</th>
                    <th scope="col">Переведено</th>
                    <th scope="col">Внесена</th>
                    <th scope="col">Отметка</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((x) => (
                    <tr key={x.id} {...openable(() => open(x.allocations[0]?.purchaseId))}>
                      <td className="cell-main">
                        <span className="cell-person">
                          <Avatar name={x.student.name} />
                          <span>
                            <b>{x.student.name}</b>
                            <span className="sub">платит {x.payer.name}</span>
                          </span>
                        </span>
                      </td>
                      <td data-label="Преподаватель">{x.teacher.name}</td>
                      <td data-label="Сумма" className="num">
                        <b>{fmtMoney(x.amount, x.currency)}</b>
                      </td>
                      <td data-label="Переведено" className="num">
                        {fmtDate(x.paidOn)}
                      </td>
                      <td data-label="Внесена">{relative(x.registeredAt, now)}</td>
                      <td className="cell-act">
                        {STATES.closed.some((code) => code === x.state) && (
                          <Mark map={RECEIPT_STATE} code={x.state} />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pages page={page} total={total} size={pageSize} go={setPage} />
          </>
        ) : page > 1 ? (
          <StepBack total={total} size={pageSize} go={setPage} />
        ) : (
          <Empty
            mood={state === 'CHECKING' || state === 'QUESTION' ? 'done' : 'search'}
            title={EMPTY[state]![0]}
            text={EMPTY[state]![1]}
          />
        )
      }
    </Ready>
  );
}

function Waiting({ open }: { open: (id: string) => void }) {
  const [page, setPage] = useState(1);
  const now = useNow();
  const data = useWaiting(page);
  return (
    <Ready of={data}>
      {({ items, total, pageSize }) =>
        items.length ? (
          <>
            <div className="table-wrap">
              <table className="data cards">
                <thead>
                  <tr>
                    <th scope="col">Ученик</th>
                    <th scope="col">Занятия</th>
                    <th scope="col">Осталось заплатить</th>
                    <th scope="col">Оформлена</th>
                    <th scope="col">Состояние</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((x: PurchaseDto) => (
                    <tr key={x.id} {...openable(() => open(x.id))}>
                      <td className="cell-main">
                        <span className="cell-person">
                          <Avatar name={x.student.name} />
                          <b>{x.student.name}</b>
                        </span>
                      </td>
                      <td data-label="Занятия">
                        <span className="cell-person">
                          <SubjectSign name={x.subject.name} size={36} />
                          <span>
                            {x.subject.name}
                            <span className="sub">{x.teacher.name}</span>
                          </span>
                        </span>
                      </td>
                      <td data-label="Осталось заплатить" className="num">
                        <b>{fmtMoney(x.due, x.currency)}</b>
                        {Number(x.paid) > 0 && (
                          <span className="muted small"> из {fmtMoney(x.price, x.currency)}</span>
                        )}
                      </td>
                      <td data-label="Оформлена">{relative(x.createdAt, now)}</td>
                      <td className="cell-act">
                        <Mark map={PURCHASE_STATE} code={x.state} />
                        {x.half?.overdue && <Badge tone="coral">срок доплаты прошёл</Badge>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pages page={page} total={total} size={pageSize} go={setPage} />
          </>
        ) : page > 1 ? (
          <StepBack total={total} size={pageSize} go={setPage} />
        ) : (
          <Empty mood="done" title="Все оплатили" text="Неоплаченных покупок нет." />
        )
      }
    </Ready>
  );
}

function PurchaseWindow({
  id,
  role,
  onClose,
}: {
  id: string;
  role: 'manager' | 'director';
  onClose: () => void;
}) {
  const data = useData(`purchases/${id}`, (o) => getPurchase(id, o));
  const name = data.data?.student.name;
  return (
    <Panel title={name ?? 'Покупка'} header={name && <Avatar name={name} />} onClose={onClose}>
      {role === 'manager' && data.data && (
        <Link className="link" to={`/manager/students?student=${data.data.student.id}`}>
          Открыть карточку ученика
        </Link>
      )}
      <Ready of={data}>{(x) => <Purchase of={x} director={role === 'director'} />}</Ready>
    </Panel>
  );
}
