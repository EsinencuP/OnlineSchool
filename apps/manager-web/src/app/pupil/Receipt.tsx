import {
  allocateFamilyReceipt,
  answerFamilyReceipt,
  escalateFamilyReceipt,
  getFamilyReceiptDocumentUrl,
  listPurchases,
  questionFamilyReceipt,
  revokeFamilyReceipt,
  verifyFamilyReceipt,
  type FamilyReceiptDto,
  type OpenQuestionDto,
} from '@online-school/api-contracts';
import { useCommand } from '../../api/command';
import { useData } from '../../api/data';
import { fmtDate, fmtMoney, plural } from '../../shared/format';
import { Notice } from '../../shared/ui';
import { Act, Area, Input, Select } from '../form';
import { options, RECEIPT_QUESTION, RECEIPT_STATE } from '../labels';
import { Facts, Mark, openFile } from '../parts';
import { ProblemNote } from '../state';

/** One transfer of the family: what the receipt says, whom it went to and what to decide. */
export function Receipt({ of, director }: { of: FamilyReceiptDto; director?: boolean }) {
  const command = useCommand();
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
      {of.similar > 0 && state === 'CHECKING' && (
        <Notice tone="yellow">
          Есть {of.similar}{' '}
          {plural(of.similar, 'похожий перевод', 'похожих перевода', 'похожих переводов')} на ту же
          сумму. Сверьте дату и номер операции: это может быть повтор.
        </Notice>
      )}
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
          className={`btn btn-sm${state === 'CHECKING' ? '' : ' btn-ghost'}`}
          onClick={() => void openFile((o) => getFamilyReceiptDocumentUrl(id, o))}
        >
          Открыть квитанцию
        </button>
        {state === 'CHECKING' && (
          <button
            type="button"
            className="btn btn-dark btn-sm"
            disabled={command.busy}
            onClick={() =>
              void command.run(id, (o) => verifyFamilyReceipt(id, o), 'Оплата проверена')
            }
          >
            Всё сходится
          </button>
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
