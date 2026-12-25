import {
  approveHalfPayment,
  closePurchase,
  createPurchase,
  freezeManagerSubscription,
  getDocumentFileUrl,
  issueDocument,
  listDocuments,
  listManagerSubscriptions,
  listPupilSubjects,
  listPurchasePlans,
  listPurchases,
  listStudentRepresentatives,
  moveRestDate,
  registerFamilyReceipt,
  unfreezeManagerSubscription,
  type FreezeManagerSubscriptionDto,
  type IssueDocumentDto,
  type PurchaseDto,
} from '@online-school/api-contracts';
import { useState } from 'react';
import { useCommand } from '../../api/command';
import { useData } from '../../api/data';
import { fmtDate, fmtMoney, plural } from '../../shared/format';
import { Badge, Bar, Notice, SubjectSign } from '../../shared/ui';
import { Act, Area, Check, Input, Select } from '../form';
import {
  DOCUMENT_KIND,
  FREEZE_REASON,
  LOCALE,
  options,
  PERIOD_STATUS,
  PURCHASE_STATE,
} from '../labels';
import { copyText, Facts, Mark, openFile, Section, today } from '../parts';
import { ProblemNote, Ready } from '../state';
import { FileInput } from '../upload';
import { Receipt } from './Receipt';
import './pupil.css';

const lessons = (n: number) => `${n} ${plural(n, 'занятие', 'занятия', 'занятий')}`;

/** Everything the family bought from teachers, newest first, and the way to buy the next period. */
export function PupilPurchases({ studentId }: { studentId: string }) {
  const params = { studentId, scope: 'ALL' as const };
  const data = useData(`purchases?${JSON.stringify(params)}`, (o) => listPurchases(params, o));
  return (
    <>
      <Section title="Продлить или начать занятия">
        <p>Семья платит преподавателю напрямую. Занятия откроются после проверки квитанции.</p>
        <Act
          label="Оформить занятия"
          button="Создать покупку"
          look="btn-dark btn-sm"
          run={(command, input) => {
            const [enrollmentId = '', teacherId = ''] = (input.what ?? '').split(':');
            const body = { enrollmentId, teacherId, planId: input.planId ?? '' };
            return command.run(body, (o) => createPurchase(body, o), 'Покупка создана');
          }}
        >
          <PurchaseFields studentId={studentId} />
        </Act>
      </Section>
      <Ready of={data} rows={3}>
        {({ items, total }) => (
          <>
            {items.map((p) => (
              <Purchase key={p.id} of={p} />
            ))}
            {total > items.length && (
              <p className="muted">
                Показаны последние {items.length} покупок из {total}.
              </p>
            )}
          </>
        )}
      </Ready>
    </>
  );
}

function PurchaseFields({ studentId }: { studentId: string }) {
  const subjects = useData(`pupil-subjects?${studentId}`, (o) =>
    listPupilSubjects({ studentId }, o),
  );
  const choice =
    subjects.data?.items
      .filter((s) => s.state === 'ACTIVE')
      .flatMap((s) =>
        s.teachers.map(
          (t) => [`${s.enrollmentId}:${t.teacherId}`, `${s.subject}, ${t.fullName}`] as const,
        ),
      ) ?? [];
  const [picked, pick] = useState('');
  const what = picked || (choice[0]?.[0] ?? '');
  const enrollmentId = what.split(':')[0] ?? '';
  const plans = useData(enrollmentId ? `purchase-plans?${enrollmentId}` : null, (o) =>
    listPurchasePlans({ enrollmentId }, o),
  );
  return (
    <>
      {subjects.data && !choice.length && (
        <Notice tone="yellow">Сначала назначьте преподавателя во вкладке «Предметы».</Notice>
      )}
      <Select
        name="what"
        label="Предмет и преподаватель"
        required
        value={what}
        onChange={(e) => pick(e.target.value)}
        options={choice}
      />
      {plans.data && !plans.data.items.length && (
        <Notice tone="yellow">Для этого предмета нет действующего тарифа.</Notice>
      )}
      <Select
        name="planId"
        label="Тариф"
        required
        options={(plans.data?.items ?? []).map(
          (p) =>
            [
              p.id,
              `${lessons(p.lessons)}${p.lessonMinutes ? ` по ${p.lessonMinutes} минут` : ''}: ${fmtMoney(p.price, p.currency)}`,
            ] as const,
        )}
      />
    </>
  );
}

/** Price, money, lessons, papers and receipts of one purchase. */
export function Purchase({ of, director }: { of: PurchaseDto; director?: boolean }) {
  const command = useCommand();
  const { id } = of;
  const wanted = Number(of.due) > 0 && of.state !== 'CLOSED';
  const money = of.receipts.some((r) => r.state !== 'REJECTED');
  const issue = (body: IssueDocumentDto) =>
    void command.run(body, (o) => issueDocument(body, o), 'Документ готовится');
  // One main action at a time: first the receipt that is here, then the next one.
  const checking = of.receipts.some((r) => r.state === 'CHECKING');
  return (
    <div className={of.receipts.length ? 'window-cols' : 'stack'}>
      <section className="card section">
        <div className="cell-person">
          <SubjectSign name={of.subject.name} />
          <div>
            <h3>{of.subject.name}</h3>
            <span>{of.teacher.name}</span>
          </div>
          <span className="grow" />
          <Mark map={PURCHASE_STATE} code={of.state} />
        </div>
        <div className="measure">
          <span>
            Оплачено <b className="num">{fmtMoney(of.paid, of.currency)}</b> из{' '}
            <span className="num">{fmtMoney(of.price, of.currency)}</span>
          </span>
          <Bar value={Number(of.paid)} max={Number(of.price)} color="var(--teal)" />
          {wanted && (
            <span>
              Осталось <b className="num">{fmtMoney(of.due, of.currency)}</b>
            </span>
          )}
        </div>
        <Facts
          of={[
            ['Тариф', `${lessons(of.lessons)} по ${fmtMoney(of.lessonPrice, of.currency)}`],
            ...(of.lessonPrice !== of.listLessonPrice
              ? ([['Цена без скидки', fmtMoney(of.listLessonPrice, of.currency)]] as [
                  string,
                  string,
                ][])
              : []),
            ['Занятия', `открыто ${of.opened}, не использовано ${of.remaining}`],
            [
              'Оформлена',
              `${fmtDate(of.createdAt)}${of.expiresAt ? `, действует до ${fmtDate(of.expiresAt)}` : ''}`,
            ],
          ]}
        />
        {of.half && (
          <Notice tone={of.half.overdue ? 'coral' : 'blue'}>
            Разрешена оплата частями: вторая половина до {fmtDate(of.half.restDueOn)}.{' '}
            {of.half.reason}
          </Notice>
        )}
        {of.requisites && wanted && (
          <Facts
            of={[
              ['Получатель', of.requisites.beneficiaryName],
              [
                'Счёт',
                <span key="account" className="line">
                  <span className="num">{of.requisites.accountNumber}</span>
                  <button
                    type="button"
                    className="link"
                    onClick={() => void copyText(of.requisites!.accountNumber)}
                  >
                    Скопировать
                  </button>
                </span>,
              ],
              ['Банк', of.requisites.bankName],
            ]}
          />
        )}
        <div className="steps">
          {wanted && (
            <Act
              label="Внести квитанцию"
              button="Внести"
              look={checking ? 'btn-ghost btn-sm' : 'btn-dark btn-sm'}
              run={(cmd, input) => {
                const body = {
                  payerId: input.payerId ?? '',
                  amount: input.amount ?? '',
                  paidOn: input.paidOn ?? '',
                  documentId: input.documentId ?? '',
                  ...(input.bankOperationRef ? { bankOperationRef: input.bankOperationRef } : {}),
                };
                return cmd.run(
                  body,
                  (o) => registerFamilyReceipt(id, body, o),
                  'Квитанция внесена',
                );
              }}
            >
              <ReceiptFields of={of} />
            </Act>
          )}
          {wanted && of.requisites && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={command.busy}
              onClick={() => issue({ kind: 'PAYMENT_DETAILS', purchaseId: id })}
            >
              Реквизиты для семьи
            </button>
          )}
          {of.opened > 0 && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={command.busy}
              onClick={() => issue({ kind: 'LESSON_SUMMARY', purchaseId: id })}
            >
              Сводка по занятиям
            </button>
          )}
          {of.receipts
            .filter((r) => r.state === 'VERIFIED')
            .map((r) => (
              <button
                key={r.id}
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={command.busy}
                onClick={() =>
                  issue({ kind: 'PAYMENT_CONFIRMATION', purchaseId: id, receiptId: r.id })
                }
              >
                Подтверждение на {fmtMoney(r.amount, r.currency)}
              </button>
            ))}
          {of.half && wanted && (
            <Act
              label="Перенести срок доплаты"
              button="Перенести"
              run={(cmd, input) => {
                const body = { restDueOn: input.restDueOn ?? '' };
                return cmd.run(body, (o) => moveRestDate(id, body, o), 'Срок перенесён');
              }}
            >
              <Input name="restDueOn" label="Новая дата" type="date" min={today()} required />
            </Act>
          )}
          {director && !of.half && wanted && (
            <Act
              label="Разрешить оплату частями"
              button="Разрешить"
              run={(cmd, input) => {
                const body = { restDueOn: input.restDueOn ?? '', reason: input.reason ?? '' };
                return cmd.run(body, (o) => approveHalfPayment(id, body, o), 'Разрешено');
              }}
            >
              <p>После половины оплаты откроется половина занятий.</p>
              <Input name="restDueOn" label="Доплатить до" type="date" min={today()} required />
              <Area name="reason" label="Почему" required minLength={5} maxLength={500} />
            </Act>
          )}
          {of.state !== 'CLOSED' && !money && (
            <Act
              label="Семья передумала"
              button="Закрыть покупку"
              tone="btn-danger"
              run={(cmd) => cmd.run(id, (o) => closePurchase(id, o), 'Покупка закрыта')}
            >
              <p>По этой покупке денег не было. После закрытия можно оформить другую.</p>
            </Act>
          )}
        </div>
        <ProblemNote error={command.error} />
        <Papers purchaseId={id} />
      </section>
      {of.receipts.length > 0 && (
        <div className="stack">
          {of.receipts.map((r) => (
            <Receipt key={r.id} of={r} {...(director ? { director } : {})} />
          ))}
        </div>
      )}
    </div>
  );
}

function ReceiptFields({ of }: { of: PurchaseDto }) {
  const studentId = of.student.id;
  const family = useData(`students/${studentId}/representatives`, (o) =>
    listStudentRepresentatives(studentId, o),
  );
  return (
    <>
      <Select
        name="payerId"
        label="Кто платил"
        required
        options={(family.data?.items ?? [])
          .filter((x) => x.verification === 'VERIFIED')
          .map((x) => [x.representativeId, x.fullName] as const)}
      />
      <div className="form-row">
        <Input
          name="amount"
          label={`Сумма, ${of.currency === 'MDL' ? 'лей' : of.currency}`}
          required
          inputMode="decimal"
          pattern="\d+(\.\d{1,2})?"
          defaultValue={of.due}
        />
        <Input name="paidOn" label="Дата перевода" type="date" max={today()} required />
      </div>
      <Input
        name="bankOperationRef"
        label="Номер операции в банке"
        maxLength={100}
        hint="Помогает отличить два одинаковых перевода"
      />
      <FileInput label="Квитанция" kind="RECEIPT" required />
    </>
  );
}

/** Papers already given to the family; the file appears a few seconds after the request. */
function Papers({ purchaseId }: { purchaseId: string }) {
  const data = useData(`documents?${purchaseId}`, (o) => listDocuments({ purchaseId }, o));
  if (!data.data?.items.length) return null;
  return (
    <div>
      <h4>Документы для семьи</h4>
      {data.data.items.map((d) => (
        <div key={d.id} className="record">
          <span>
            {DOCUMENT_KIND[d.kind]} <span className="num">{d.number}</span>
            <span className="muted">
              {' '}
              от {fmtDate(d.issuedAt)}, {d.issuedBy}
            </span>
          </span>
          <span className="line">
            {d.files.map((locale) => (
              <button
                key={locale}
                type="button"
                className="link"
                onClick={() => void openFile((o) => getDocumentFileUrl(d.id, locale, o))}
              >
                Открыть {LOCALE[locale]}
              </button>
            ))}
            {!d.files.length && (
              <button type="button" className="link" onClick={data.reload}>
                Файл готовится, обновить
              </button>
            )}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Paid periods and their freeze: the term moves by the days of the freeze. */
export function PupilPeriods({ studentId }: { studentId: string }) {
  const data = useData(`manager/students/${studentId}/subscriptions`, (o) =>
    listManagerSubscriptions(studentId, o),
  );
  const subjects = useData(`pupil-subjects?${studentId}`, (o) =>
    listPupilSubjects({ studentId }, o),
  );
  if (!data.data?.length) return null;
  const name = (id: string) =>
    subjects.data?.items.find((s) => s.enrollmentId === id)?.subject ?? 'Занятия';
  return (
    <Section title="Оплаченные периоды">
      {data.data.map((x) => (
        <div key={x.id} className="record">
          <div className="line">
            <b>{name(x.enrollmentId)}</b>
            <Mark map={PERIOD_STATUS} code={x.status} />
            {x.freezeDaysUsed > 0 && (
              <Badge tone="neutral">заморожено дней: {x.freezeDaysUsed}</Badge>
            )}
          </div>
          <span>
            До {fmtDate(x.endsAt)}, осталось {x.remainingLessons} из {x.totalLessons}
            {x.frozenUntil && `, заморозка до ${fmtDate(x.frozenUntil)}`}
          </span>
          {x.status === 'ACTIVE' && (
            <Act
              label="Заморозить"
              button="Заморозить"
              run={(command, input) => {
                const body: FreezeManagerSubscriptionDto = {
                  startsOn: input.startsOn ?? '',
                  endsOn: input.endsOn ?? '',
                  reason: input.reason as FreezeManagerSubscriptionDto['reason'],
                  ...(input.comment ? { comment: input.comment } : {}),
                  ...(input.cancel ? { cancelConflictingLessons: true } : {}),
                };
                return command.run(
                  body,
                  (o) => freezeManagerSubscription(x.id, body, o),
                  'Период заморожен',
                );
              }}
            >
              <p>Не больше 30 дней за раз и 60 всего. Срок занятий сдвинется на эти дни.</p>
              <div className="form-row">
                <Input name="startsOn" label="Заморозить с" type="date" min={today()} required />
                <Input
                  name="endsOn"
                  label="Вернётся к занятиям"
                  type="date"
                  min={today()}
                  required
                />
              </div>
              <Select name="reason" label="Причина" options={options(FREEZE_REASON)} />
              <Area name="comment" label="Комментарий" maxLength={500} />
              <Check name="cancel" label="Отменить занятия, назначенные на эти дни" />
            </Act>
          )}
          {x.frozenUntil && (
            <Act
              label="Снять заморозку"
              button="Снять"
              run={(command) =>
                command.run(
                  x.id,
                  (o) => unfreezeManagerSubscription(x.id, {}, o),
                  'Заморозка снята',
                )
              }
            >
              <p>Занятия продолжатся с сегодняшнего дня.</p>
            </Act>
          )}
        </div>
      ))}
    </Section>
  );
}
