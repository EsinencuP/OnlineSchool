import {
  allocateFamilyReceipt,
  answerFamilyReceipt,
  escalateFamilyReceipt,
  getFamilyReceiptDocumentUrl,
  listFamilyReceipts,
  listPurchases,
  questionFamilyReceipt,
  revokeFamilyReceipt,
  verifyFamilyReceipt,
  type FamilyReceiptDto,
  type OpenQuestionDto,
} from '@online-school/api-contracts';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useCommand } from '../../api/command';
import { useData } from '../../api/data';
import { fmtDate, fmtMoney, plural } from '../../shared/format';
import { Notice } from '../../shared/ui';
import { Act, Area, Check, Input, Select } from '../form';
import { options, RECEIPT_QUESTION, RECEIPT_STATE } from '../labels';
import { Facts, Mark, openFile } from '../parts';
import { ProblemNote } from '../state';

/** One transfer of the family: what the receipt says, whom it went to and what to decide. */
export function Receipt({ of, director }: { of: FamilyReceiptDto; director?: boolean }) {
  const command = useCommand();
  const [seen, setSeen] = useState(false);
  const { id, state } = of;
  const open = of.questions.find((q) => !q.resolvedAt);
  const canAnswer = open && (director || !open.directorRequired);
  return (
    <article className="card section">
      <div className="card-head">
        <h3>Квитанция</h3>
        <Mark map={RECEIPT_STATE} code={state} />
      </div>
      <p className="receipt-sum">
        <b className="num">{fmtMoney(of.amount, of.currency)}</b> переведено {fmtDate(of.paidOn)}
      </p>
      {state === 'CHECKING' && <p>Откройте квитанцию и сверьте сумму, получателя, счёт и дату.</p>}
      <Facts
        of={[
          ['Кто платил', of.payer.name],
          ['Кому', `${of.beneficiaryName}, счёт …${of.accountEnd}`],
          ['Номер операции', of.bankOperationRef],
          ['Внёс', `${of.registeredBy}, ${fmtDate(of.registeredAt)}`],
          ...(of.verifiedAt
            ? ([['Проверил', `${of.verifiedBy}, ${fmtDate(of.verifiedAt)}`]] as [string, string][])
            : []),
          ...(of.rejectionReason
            ? ([['Почему отклонена', of.rejectionReason]] as [string, string][])
            : []),
          ...(Number(of.unallocated) > 0 && state === 'VERIFIED'
            ? ([['Не зачтено', fmtMoney(of.unallocated, of.currency)]] as [string, string][])
            : []),
        ]}
      />
      {of.similar > 0 && state === 'CHECKING' && <Similar of={of} director={director} />}
      {of.revocation && (
        <Notice tone="coral">
          Отозвана {fmtDate(of.revocation.revokedAt)}: {of.revocation.reason}. Закрыто занятий:{' '}
          {of.revocation.retiredLessons}, уже проведено: {of.revocation.usedLessons}.
        </Notice>
      )}
      {of.questions.map((q) => (
        <div key={q.id} className="paper">
          <span>
            <b>{RECEIPT_QUESTION[q.kind]}</b>: {q.note}
          </span>
          <span className="muted">
            {q.openedBy}, {fmtDate(q.openedAt)}
            {q.resolvedAt
              ? `. Ответ ${fmtDate(q.resolvedAt)}: ${q.resolution}`
              : q.directorRequired
                ? '. Решает руководитель'
                : ''}
          </span>
        </div>
      ))}
      <div className="steps">
        <button
          type="button"
          className={`btn btn-sm ${state === 'CHECKING' && !seen ? 'btn-dark' : 'btn-ghost'}`}
          onClick={() => {
            setSeen(true);
            void openFile((o) => getFamilyReceiptDocumentUrl(id, o));
          }}
        >
          Открыть квитанцию
        </button>
        {state === 'CHECKING' && (
          <Act
            label="Всё сходится"
            button="Подтвердить оплату"
            look={seen ? 'btn-dark btn-sm' : 'btn-ghost btn-sm'}
            run={(cmd) => cmd.run(id, (o) => verifyFamilyReceipt(id, o), 'Оплата проверена')}
          >
            <p>
              Если покупка оплачена полностью, занятия откроются сразу. Отозвать проверку сможет
              только руководитель.
            </p>
            <Check label="В квитанции те же сумма, получатель, счёт и дата" required />
            {of.similar > 0 && (
              <Check label="Это отдельный перевод, а не повтор уже внесённого" required />
            )}
          </Act>
        )}
        {(state === 'CHECKING' || state === 'VERIFIED') && (
          <Act
            label="Есть вопрос"
            button="Записать вопрос"
            run={(cmd, input) => {
              const body: OpenQuestionDto = {
                kind: input.kind as OpenQuestionDto['kind'],
                note: input.note ?? '',
              };
              return cmd.run(body, (o) => questionFamilyReceipt(id, body, o), 'Вопрос записан');
            }}
          >
            <Select name="kind" label="Что не так" options={options(RECEIPT_QUESTION)} />
            <Area name="note" label="Подробности" required minLength={5} maxLength={500} />
          </Act>
        )}
        {canAnswer && (
          <Act
            label="Ответить на вопрос"
            button="Записать ответ"
            look="btn-dark btn-sm"
            run={(cmd, input) => {
              const body = {
                result: input.result as 'CLEARED' | 'REJECTED',
                note: input.note ?? '',
              };
              return cmd.run(body, (o) => answerFamilyReceipt(id, body, o), 'Ответ записан');
            }}
          >
            <Select
              name="result"
              label="Решение"
              options={[
                ['CLEARED', 'Квитанция верная, проверять дальше'],
                ...(of.verifiedAt ? [] : [['REJECTED', 'Отклонить квитанцию'] as const]),
              ]}
            />
            <Area name="note" label="Почему" required minLength={5} maxLength={500} />
          </Act>
        )}
        {open && !open.directorRequired && !director && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={command.busy}
            onClick={() =>
              void command.run(id, (o) => escalateFamilyReceipt(id, o), 'Вопрос у руководителя')
            }
          >
            Передать руководителю
          </button>
        )}
        {state === 'VERIFIED' && Number(of.unallocated) > 0 && (
          <Act
            label="Зачесть остаток"
            button="Зачесть"
            run={(cmd, input) => {
              const body = { purchaseId: input.purchaseId ?? '', amount: input.amount ?? '' };
              return cmd.run(body, (o) => allocateFamilyReceipt(id, body, o), 'Остаток зачтён');
            }}
          >
            <Remainder of={of} />
          </Act>
        )}
        {director && of.verifiedAt && !of.revocation && (
          <Act
            label="Деньги не пришли"
            button="Отозвать подтверждение"
            tone="btn-danger"
            run={(cmd, input) => {
              const body = { reason: input.reason ?? '' };
              return cmd.run(
                body,
                (o) => revokeFamilyReceipt(id, body, o),
                'Подтверждение отозвано',
              );
            }}
          >
            <p>
              Неиспользованные занятия закроются. Проведённые уроки и комиссия по ним останутся, а
              менеджер получит задачу связаться с семьёй.
            </p>
            <Area name="reason" label="Причина" required minLength={5} maxLength={500} />
          </Act>
        )}
      </div>
      <ProblemNote error={command.error} />
    </article>
  );
}

const NEAR = 3 * 86_400_000;
/** The server only counts such transfers; the ones this person may see are found and named here. */
function Similar({ of, director }: { of: FamilyReceiptDto; director?: boolean | undefined }) {
  const checked = useData('family-receipts?VERIFIED&1', (o) =>
    listFamilyReceipts({ state: 'VERIFIED', page: 1 }, o),
  );
  const checking = useData('family-receipts?CHECKING&1', (o) =>
    listFamilyReceipts({ state: 'CHECKING', page: 1 }, o),
  );
  const found = [...(checking.data?.items ?? []), ...(checked.data?.items ?? [])].filter(
    (x) =>
      x.id !== of.id &&
      x.teacher.id === of.teacher.id &&
      x.amount === of.amount &&
      Math.abs(Date.parse(x.paidOn) - Date.parse(of.paidOn)) <= NEAR,
  );
  const page = director ? '/director/finance/payments' : '/manager/payments';
  return (
    <Notice tone="yellow">
      <p>
        Этому преподавателю за три дня внесли ещё {of.similar}{' '}
        {plural(of.similar, 'перевод', 'перевода', 'переводов')} на ту же сумму. Если платила та же
        семья, сверьте номер операции: это может быть повтор.
      </p>
      {found.map((x) => (
        <p key={x.id}>
          <Link className="link" to={`${page}?purchase=${x.allocations[0]?.purchaseId ?? ''}`}>
            {x.student.name}
          </Link>
          , {fmtDate(x.paidOn)}, операция {x.bankOperationRef ?? 'без номера'}
        </p>
      ))}
    </Notice>
  );
}

function Remainder({ of }: { of: FamilyReceiptDto }) {
  const params = { studentId: of.student.id, scope: 'OPEN' as const };
  const data = useData(`purchases?${JSON.stringify(params)}`, (o) => listPurchases(params, o));
  const fit = data.data?.items.filter((p) => p.teacher.id === of.teacher.id) ?? [];
  return (
    <>
      {data.data && !fit.length && (
        <Notice tone="yellow">
          Нет неоплаченной покупки у этого преподавателя. Сначала создайте её.
        </Notice>
      )}
      <Select
        name="purchaseId"
        label="На какую покупку"
        required
        options={fit.map(
          (p) => [p.id, `${p.subject.name}: осталось ${fmtMoney(p.due, p.currency)}`] as const,
        )}
      />
      <Input
        name="amount"
        label={`Сумма, ${of.currency === 'MDL' ? 'лей' : of.currency}`}
        required
        pattern="\d+(\.\d{1,2})?"
        inputMode="decimal"
        defaultValue={of.unallocated}
      />
    </>
  );
}
