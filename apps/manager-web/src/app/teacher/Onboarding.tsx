import {
  acceptTeacherRules,
  confirmOwnRequisites,
  getOwnOnboarding,
  getTeacherRulesUrl,
  submitOwnExecutorStatus,
  submitOwnRequisites,
  type TeacherRulesDto,
} from '@online-school/api-contracts';
import { useData } from '../../api/data';
import { fmtDay } from '../../shared/format';
import { Badge } from '../../shared/ui';
import { Act, Check, Input } from '../form';
import { ADMISSION, LOCALE } from '../labels';
import { openFile, PageHead, Section } from '../parts';
import { Ready } from '../state';
import { ExecutorStatusView, RequisitesView } from './Papers';

/** Question of the screen: what is left for the teacher before the first lesson. */
export function TeacherPapers() {
  const data = useData('teacher/onboarding', (o) => getOwnOnboarding(o));
  return (
    <div className="stack">
      <PageHead title="Мои документы" text="Всё, что нужно для допуска к урокам и оплаты." />
      <Ready of={data}>
        {(x) => (
          <>
            <section className={`card tile-${x.admitted ? 'teal' : 'yellow'} line`}>
              <Badge tone={x.admitted ? 'teal' : 'yellow'}>
                {x.admitted ? 'Вы допущены к урокам' : 'Допуск ещё не открыт'}
              </Badge>
              <span>
                {x.admitted
                  ? 'Менеджер может назначать вам учеников.'
                  : x.missing.length
                    ? `Не хватает: ${x.missing.map((m) => ADMISSION[m] ?? m).join(', ')}.`
                    : 'Всё готово, решение за руководителем.'}
              </span>
            </section>
            <Section title="1. Статус исполнителя">
              {x.executorStatuses.map((s) => (
                <ExecutorStatusView key={s.id} of={s} />
              ))}
              {x.executorStatuses.every((s) => s.state !== 'PENDING') && (
                <Act
                  label={x.executorStatuses.length ? 'Отправить новые данные' : 'Заполнить'}
                  button="Отправить на проверку"
                  look="btn-dark btn-sm"
                  run={(command, input) => {
                    const body = {
                      legalForm: input.legalForm ?? '',
                      activity: input.activity ?? '',
                      ...(input.number ? { registrationNumber: input.number } : {}),
                    };
                    return command.run(
                      body,
                      (o) => submitOwnExecutorStatus(body, o),
                      'Отправлено на проверку',
                    );
                  }}
                >
                  <Input
                    name="legalForm"
                    label="Как вы оформлены"
                    placeholder="Например, индивидуальный предприниматель"
                    required
                    minLength={2}
                    maxLength={100}
                  />
                  <Input
                    name="activity"
                    label="Вид деятельности"
                    required
                    minLength={2}
                    maxLength={200}
                  />
                  <Input
                    name="number"
                    label="Номер регистрации"
                    hint="Подтверждающий документ передайте менеджеру: он приложит файл."
                  />
                </Act>
              )}
            </Section>
            <Section title="2. Счёт, на который платит семья">
              {x.requisites.map((r) => (
                <RequisitesView key={r.id} of={r}>
                  {r.state === 'PENDING' && !r.teacherConfirmedAt && (
                    <Act
                      label="Это мой счёт"
                      button="Подтверждаю"
                      look="btn-dark btn-sm"
                      run={(command) =>
                        command.run(r.id, (o) => confirmOwnRequisites(r.id, o), 'Счёт подтверждён')
                      }
                    >
                      <p>
                        Счёт внёс сотрудник академии. Сверьте каждую цифру: на него будут приходить
                        деньги за ваши уроки.
                      </p>
                    </Act>
                  )}
                </RequisitesView>
              ))}
              {x.requisites.every((r) => r.state !== 'PENDING') && (
                <Act
                  label={x.requisites.length ? 'Сменить счёт' : 'Указать счёт'}
                  button="Отправить на проверку"
                  look="btn-dark btn-sm"
                  run={(command, input) => {
                    const body = {
                      beneficiaryName: input.beneficiaryName ?? '',
                      accountNumber: (input.accountNumber ?? '').replace(/\s/g, ''),
                      bankName: input.bankName ?? '',
                    };
                    return command.run(
                      body,
                      (o) => submitOwnRequisites(body, o),
                      'Отправлено на проверку',
                    );
                  }}
                >
                  <Input name="beneficiaryName" label="Получатель" required minLength={2} />
                  <Input
                    name="accountNumber"
                    label="IBAN"
                    placeholder="MD…"
                    required
                    autoComplete="off"
                  />
                  <Input name="bankName" label="Банк" required minLength={2} />
                </Act>
              )}
            </Section>
            <Section title="3. Договор с академией">
              <p>
                {x.contractId
                  ? 'Договор действует.'
                  : 'Подписанный договор заносит руководитель. Отправлять его здесь не нужно.'}
              </p>
            </Section>
            <Section title="4. Регламент преподавателя">
              {x.rules.map((r) => (
                <Rules key={r.revisionId} of={r} />
              ))}
              {!x.rules.length && <p className="muted">Академия ещё не опубликовала регламент.</p>}
            </Section>
          </>
        )}
      </Ready>
    </div>
  );
}

function Rules({ of }: { of: TeacherRulesDto }) {
  return (
    <article className="paper">
      <div className="line">
        <Badge tone={of.acceptedAt ? 'teal' : 'yellow'}>
          {of.acceptedAt ? `Принят ${fmtDay(of.acceptedAt)}` : 'Ждёт вас'}
        </Badge>
        <span>
          Редакция {of.revision}, {LOCALE[of.locale]}
        </span>
      </div>
      {of.hasDocument && (
        <button
          type="button"
          className="link"
          onClick={() => void openFile((o) => getTeacherRulesUrl(of.revisionId, o))}
        >
          Открыть текст
        </button>
      )}
      {!of.acceptedAt && (
        <Act
          label="Принять"
          button="Принимаю"
          look="btn-dark btn-sm"
          run={(command, _, form) => {
            const body = {
              marks: new FormData(form).getAll('mark').map(String),
              ...(of.textSha256 ? { textSha256: of.textSha256 } : {}),
            };
            return command.run(
              body,
              (o) => acceptTeacherRules(of.revisionId, body, o),
              'Регламент принят',
            );
          }}
        >
          {of.marks.map((mark) => (
            <Check
              key={mark}
              name="mark"
              value={mark}
              label={mark}
              required={of.requiredMarks.includes(mark)}
            />
          ))}
          <p className="muted">Мы сохраним дату, редакцию и отпечаток текста.</p>
        </Act>
      )}
    </article>
  );
}
