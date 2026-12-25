import {
  getPurchase,
  listFamilyReceipts,
  listPurchases,
  type FamilyReceiptDto,
  type PurchaseDto,
} from '@online-school/api-contracts';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../api/data';
import { KpiCard, Segmented } from '../shared/analytics';
import { fmtDate, fmtMoney } from '../shared/format';
import { Empty, Panel } from '../shared/ui';
import { PURCHASE_STATE, RECEIPT_STATE } from './labels';
import { Mark, openable, PageHead, Section } from './parts';
import { Purchase } from './pupil/Purchase';
import { Ready } from './state';
import { useUrl } from './url';

type View = 'check' | 'question' | 'wait' | 'done' | 'closed';
const STATES = {
  check: ['CHECKING'],
  question: ['QUESTION'],
  done: ['VERIFIED'],
  closed: ['REJECTED', 'REVOKED'],
} as const;

export const useReceipts = (state: FamilyReceiptDto['state'], page = 1) =>
  useData(`family-receipts?${state}&${page}`, (o) => listFamilyReceipts({ state, page }, o));
const useWaiting = (page = 1) =>
  useData(`purchases?open&${page}`, (o) => listPurchases({ scope: 'OPEN', page }, o));

/** Question of the screen: which money to check now, and who has not paid yet. */
export function Payments({ role }: { role: 'manager' | 'director' }) {
  const url = useUrl();
  const view = (url.get('view') || 'check') as View;
  const check = useReceipts('CHECKING');
  const question = useReceipts('QUESTION');
  const wait = useWaiting();
  const id = url.get('purchase');
  const open = (purchase: string | undefined) => purchase && url.set({ purchase });
  const link = (v: View) => `/${role}/payments?view=${v}`;
  return (
    <div className="stack">
      <PageHead
        title="Оплаты"
        text="Семьи платят преподавателям. Здесь сверяют переводы и открывают занятия."
      />
      <div className="kpis">
        <KpiCard
          label="Квитанции на проверку"
          value={check.data?.total ?? '—'}
          context="занятия ждут проверки"
          color="blue"
          to={link('check')}
        />
        <KpiCard
          label="Есть вопрос"
          value={question.data?.total ?? '—'}
          context="занятия закрыты до ответа"
          tone={question.data?.total ? 'problem' : 'neutral'}
          color="coral"
          to={link('question')}
        />
        <KpiCard
          label="Ждём оплату"
          value={wait.data?.total ?? '—'}
          context="покупок не оплачено полностью"
          color="yellow"
          to={link('wait')}
        />
      </div>
      <div className="toolbar">
        <Segmented<View>
          label="Раздел"
          value={view}
          onChange={(v) => url.set({ view: v === 'check' ? null : v })}
          options={[
            ['check', 'Проверить'],
            ['question', 'Вопросы'],
            ['wait', 'Ждём оплату'],
            ['done', 'Проверенные'],
            ['closed', 'Не засчитаны'],
          ]}
        />
      </div>
      {view === 'wait' ? (
        <Waiting open={open} />
      ) : (
        STATES[view].map((state) => <Receipts key={state} state={state} open={open} />)
      )}
      {id && <PurchaseWindow id={id} role={role} onClose={() => url.set({ purchase: null })} />}
    </div>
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

function Receipts({
  state,
  open,
}: {
  state: FamilyReceiptDto['state'];
  open: (id: string | undefined) => void;
}) {
  const [page, setPage] = useState(1);
  const data = useReceipts(state, page);
  return (
    <Ready of={data}>
      {({ items, total, pageSize }) =>
        items.length ? (
          <>
            <div className="table-wrap boxed">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Ученик</th>
                    <th scope="col">Преподаватель</th>
                    <th scope="col" className="r">
                      Сумма
                    </th>
                    <th scope="col">Переведено</th>
                    <th scope="col">Состояние</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((x) => (
                    <tr key={x.id} {...openable(() => open(x.allocations[0]?.purchaseId))}>
                      <td>
                        <b>{x.student.name}</b>
                        <div className="muted">платил(а) {x.payer.name}</div>
                      </td>
                      <td>{x.teacher.name}</td>
                      <td className="r num">{fmtMoney(x.amount, x.currency)}</td>
                      <td className="num">{fmtDate(x.paidOn)}</td>
                      <td>
                        <Mark map={RECEIPT_STATE} code={x.state} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pages page={page} total={total} size={pageSize} go={setPage} />
          </>
        ) : (
          <section className="card">
            <Empty title={EMPTY[state]![0]} text={EMPTY[state]![1]} />
          </section>
        )
      }
    </Ready>
  );
}

function Waiting({ open }: { open: (id: string) => void }) {
  const [page, setPage] = useState(1);
  const data = useWaiting(page);
  return (
    <Ready of={data}>
      {({ items, total, pageSize }) =>
        items.length ? (
          <>
            <div className="table-wrap boxed">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Ученик</th>
                    <th scope="col">Занятия</th>
                    <th scope="col" className="r">
                      Осталось
                    </th>
                    <th scope="col">Оформлена</th>
                    <th scope="col">Состояние</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((x: PurchaseDto) => (
                    <tr key={x.id} {...openable(() => open(x.id))}>
                      <td>
                        <b>{x.student.name}</b>
                      </td>
                      <td>
                        {x.subject.name}
                        <div className="muted">{x.teacher.name}</div>
                      </td>
                      <td className="r num">{fmtMoney(x.due, x.currency)}</td>
                      <td className="num">{fmtDate(x.createdAt)}</td>
                      <td>
                        <Mark map={PURCHASE_STATE} code={x.state} />
                        {x.half?.overdue && <div className="neg">срок доплаты прошёл</div>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pages page={page} total={total} size={pageSize} go={setPage} />
          </>
        ) : (
          <section className="card">
            <Empty title="Все оплатили" text="Неоплаченных покупок нет." />
          </section>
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
  return (
    <Panel title={data.data?.student.name ?? 'Покупка'} onClose={onClose}>
      <Ready of={data}>
        {(x) => (
          <Section title={`${x.subject.name}, ${x.teacher.name}`}>
            {role === 'manager' && (
              <Link className="link" to={`/manager/students?student=${x.student.id}`}>
                Открыть карточку ученика
              </Link>
            )}
            <Purchase of={x} director={role === 'director'} />
          </Section>
        )}
      </Ready>
    </Panel>
  );
}
