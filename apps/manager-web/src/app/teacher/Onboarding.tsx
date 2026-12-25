import {
  acceptTeacherRules,
  confirmOwnRequisites,
  getOwnOnboarding,
  getTeacherContractDocumentUrl,
  getTeacherRulesUrl,
  listTeacherContracts,
  submitOwnExecutorStatus,
  submitOwnRequisites,
  type ContractDto,
  type TeacherOnboardingDto,
  type TeacherRulesDto,
} from '@online-school/api-contracts';
import { Check as Tick, FileText } from 'lucide-react';
import type { ReactNode } from 'react';
import { useData } from '../../api/data';
import { fmtDate } from '../../shared/format';
import { Badge } from '../../shared/ui';
import { Act, Check, Input } from '../form';
import { ADMISSION, CONTRACT_KIND, CONTRACT_STATUS, LOCALE } from '../labels';
import { Mark, openFile, PageHead } from '../parts';
import { Ready } from '../state';
import { ExecutorStatusView, RequisitesView } from './Papers';

type Need = TeacherOnboardingDto['missing'][number];

/** Only what is missing asks for a click; a paper in order can still be replaced. */
const look = (of: TeacherOnboardingDto, need: Need) =>
  of.missing.includes(need) ? 'btn-dark' : 'btn-ghost';

/** One paper of the four: its number turns into a tick when the academy has everything. */
function Paper({
  n,
  need,
  of,
  title,
  children,
}: {
  n: number;
  need: Need;
  of: TeacherOnboardingDto;
  title: string;
  children: ReactNode;
}) {
  const ready = !of.missing.includes(need);
  return (
    <section className={`card section paper-step${ready ? ' ready' : ''}`}>
      <div className="paper-head">
        <i aria-hidden="true">{ready ? <Tick size={20} strokeWidth={3} /> : n}</i>
        <h2>{title}</h2>
        <span className={ready ? 'muted small' : 'small neg'}>
          {ready ? 'готово' : 'не хватает'}
        </span>
      </div>
      {children}
    </section>
  );
}

/** Question of the screen: what is left for the teacher before the first lesson. */
export function TeacherPapers() {
  const data = useData('teacher/onboarding', (o) => getOwnOnboarding(o));
  const contracts = useData('teacher/contracts', (o) => listTeacherContracts({}, o));
  return (
    <>
      <PageHead title="Мои документы" />
      <Ready of={data} rows={6}>
        {(x) => (
          <>
            <section className={`tile tone-${x.admitted ? 'teal' : 'yellow'} admission`}>
              <h2>{x.admitted ? 'Вы допущены к урокам' : 'Допуск ещё не открыт'}</h2>
              <p>
                {x.admitted
                  ? 'Менеджер может назначать вам учеников.'
                  : x.missing.length
                    ? `Не хватает: ${x.missing.map((m) => ADMISSION[m] ?? m).join(', ')}.`
                    : 'Всё готово, решение за руководителем.'}
              </p>
            </section>
            <div className="papers">
              <Paper n={1} need="EXECUTOR_STATUS" of={x} title="Статус исполнителя">
                {x.executorStatuses.map((s) => (
                  <ExecutorStatusView key={s.id} of={s} />
                ))}
                {x.executorStatuses.every((s) => s.state !== 'PENDING') && (
                  <Act
                    label={x.executorStatuses.length ? 'Отправить новые данные' : 'Заполнить'}
                    button="Отправить на проверку"
                    look={look(x, 'EXECUTOR_STATUS')}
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
              </Paper>
              <Paper n={2} need="REQUISITES" of={x} title="Счёт, на который платит семья">
                {x.requisites.map((r) => (
                  <RequisitesView key={r.id} of={r}>
                    {r.state === 'PENDING' && !r.teacherConfirmedAt && (
                      <Act
                        label="Это мой счёт"
                        button="Подтверждаю"
                        look="btn-dark"
                        run={(command) =>
                          command.run(
                            r.id,
                            (o) => confirmOwnRequisites(r.id, o),
                            'Счёт подтверждён',
                          )
                        }
                      >
                        <p>
                          Счёт внёс сотрудник академии. Сверьте каждую цифру: на него будут
                          приходить деньги за ваши уроки.
                        </p>
                      </Act>
                    )}
                  </RequisitesView>
                ))}
                {x.requisites.every((r) => r.state !== 'PENDING') && (
                  <Act
                    label={x.requisites.length ? 'Сменить счёт' : 'Указать счёт'}
                    button="Отправить на проверку"
                    look={look(x, 'REQUISITES')}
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
              </Paper>
              <Paper n={3} need="CONTRACT" of={x} title="Договор с академией">
                {!x.contractId && (
                  <p>Подписанный договор заносит руководитель. Отправлять его здесь не нужно.</p>
                )}
                <Contracts
                  of={contracts.data?.items.filter((c) => c.kind === 'TEACHER_OPERATOR') ?? []}
                />
              </Paper>
              <Paper n={4} need="RULES" of={x} title="Регламент преподавателя">
                {x.rules.map((r) => (
                  <Rules key={r.revisionId} of={r} />
                ))}
                {!x.rules.length && (
                  <p className="muted">Академия ещё не опубликовала регламент.</p>
                )}
              </Paper>
            </div>
            <Families of={contracts.data?.items.filter((c) => c.kind === 'TEACHER_FAMILY') ?? []} />
          </>
        )}
      </Ready>
    </>
  );
}

function Families({ of }: { of: ContractDto[] }) {
  if (!of.length) return null;
  return (
    <section className="card section">
      <h2>Договоры с семьями</h2>
      <Contracts of={of} />
    </section>
  );
}

function Contracts({ of }: { of: ContractDto[] }) {
  return (
    <ul className="rows contracts">
      {of.map((x) => (
        <li key={x.id} className="row">
          <span className="flag tone-blue">
            <FileText size={19} aria-hidden="true" />
          </span>
          <span className="grow">
            <b>{x.student?.fullName ?? CONTRACT_KIND[x.kind]}</b>
            <span className="row-sub">
              Подписан {fmtDate(x.signedOn)}
              {x.representative && `, ${x.representative.fullName}`}
              {x.endedAt && `, действовал до ${fmtDate(x.endedAt)}`}
            </span>
          </span>
          {x.status !== 'ACTIVE' && <Mark map={CONTRACT_STATUS} code={x.status} />}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => void openFile((o) => getTeacherContractDocumentUrl(x.id, o))}
          >
            Открыть
          </button>
        </li>
      ))}
    </ul>
  );
}

function Rules({ of }: { of: TeacherRulesDto }) {
  return (
    <article className="paper">
      <div className="line">
        <Badge tone={of.acceptedAt ? 'teal' : 'yellow'}>
          {of.acceptedAt ? `Принят ${fmtDate(of.acceptedAt)}` : 'Ждёт вас'}
        </Badge>
        <span>
          Редакция {of.revision}, {LOCALE[of.locale]}
        </span>
      </div>
      {of.hasDocument && (
        <button
          type="button"
          className="btn btn-ghost btn-sm back"
          onClick={() => void openFile((o) => getTeacherRulesUrl(of.revisionId, o))}
        >
          Открыть текст
        </button>
      )}
      {!of.acceptedAt && (
        <Act
          label="Принять"
          button="Принимаю"
          look="btn-dark"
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
