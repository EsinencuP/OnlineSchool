import {
  claimManagerTask,
  getManagerTask,
  listManagerPendingContacts,
  listManagerTasks,
  resolveManagerTaskDispute,
  resolveManagerTaskGeneral,
  resolveManagerTaskReschedule,
  type ManagerTaskDetailDto,
  type ManagerTaskDto,
} from '@online-school/api-contracts';
import { TriangleAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useCommand } from '../../api/command';
import { useData } from '../../api/data';
import { Segmented } from '../../shared/analytics';
import { fmtDate, fmtDateTime, fmtMoney } from '../../shared/format';
import { Badge, Empty, Notice, Panel } from '../../shared/ui';
import { Act, Area, Check, Input } from '../form';
import { APPROVAL, CONTACT_RESULT, label, TASK_STATUS, TASK_TYPE } from '../labels';
import { Facts, localInput, Mark, openable, PageHead, Section, useMore } from '../parts';
import { ProblemNote, Ready } from '../state';
import { query, useUrl } from '../url';
import { ContactLog } from './ContactLog';

type Filter = NonNullable<Parameters<typeof listManagerTasks>[0]>;
type View = 'open' | 'contacts' | 'closed';
const TYPES = [
  'RESCHEDULE_REQUEST',
  'CHARGE_DISPUTE',
  'LEAD_FOLLOWUP',
  'ASSIGN_TEACHER',
  'SUBSCRIPTION_EXPIRING',
  'GENERAL',
];
/** Nobody took it in time: only the director can give it back. */
const gone = (x: ManagerTaskDto) => x.status === 'OPEN' && Boolean(x.escalatedAt);
const urgent = (x: ManagerTaskDto) =>
  x.status === 'OPEN' && (x.type === 'RESCHEDULE_REQUEST' || x.type === 'CHARGE_DISPUTE');

/** Question of the screen: what to do first and what it ended with. */
export function Tasks() {
  const url = useUrl();
  const view = (url.get('view') || 'open') as View;
  const id = url.get('task');
  return (
    <div className="stack">
      <PageHead title="Задачи" text="Возьмите задачу, поговорите с семьёй и запишите результат." />
      <div className="toolbar">
        <Segmented<View>
          label="Раздел"
          value={view}
          onChange={(v) => url.set({ view: v === 'open' ? null : v, overdue: null })}
          options={[
            ['open', 'Сделать'],
            ['contacts', 'Связаться'],
            ['closed', 'Закрытые'],
          ]}
        />
        {view !== 'contacts' && (
          <select
            className="chip"
            aria-label="Вид задачи"
            value={url.get('type')}
            onChange={(e) => url.set({ type: e.target.value || null })}
          >
            <option value="">Все виды</option>
            {TYPES.map((code) => (
              <option key={code} value={code}>
                {label(TASK_TYPE, code).text}
              </option>
            ))}
          </select>
        )}
        {view === 'open' && (
          <button
            type="button"
            className="chip"
            aria-pressed={url.get('overdue') === '1'}
            onClick={() => url.set({ overdue: url.get('overdue') ? null : '1' })}
          >
            Просрочены
          </button>
        )}
      </div>
      {view === 'contacts' ? <Contacts /> : <Queue closed={view === 'closed'} />}
      {id && <TaskWindow key={id} id={id} onClose={() => url.set({ task: null })} />}
    </div>
  );
}

function Queue({ closed }: { closed: boolean }) {
  const url = useUrl();
  const { limit, more } = useMore();
  const params = query({
    limit,
    status: closed ? 'RESOLVED,REJECTED' : 'OPEN,IN_PROGRESS',
    type: url.get('type'),
    ...(!closed && url.get('overdue') === '1' ? { overdue: true } : {}),
  }) as Filter;
  const data = useData(`manager/tasks?${JSON.stringify(params)}`, (o) =>
    listManagerTasks(params, o),
  );
  return (
    <Ready of={data}>
      {({ items, nextCursor }) =>
        items.length ? (
          <>
            <div className="table-wrap boxed">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Задача</th>
                    <th scope="col">Семья</th>
                    <th scope="col">Срок</th>
                    <th scope="col">Состояние</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((x) => (
                    <tr key={x.taskId} {...openable(() => url.set({ task: x.taskId }))}>
                      <td>
                        <span className="line">
                          <Mark map={TASK_TYPE} code={x.type} />
                          {urgent(x) && <Badge tone="coral">срочно</Badge>}
                        </span>
                        <div>{summary(x)}</div>
                      </td>
                      <td>
                        <b>{x.studentName}</b>
                      </td>
                      <td className="num">
                        {x.isOverdue ? (
                          <span className="neg">
                            <TriangleAlert size={14} aria-hidden="true" /> {fmtDateTime(x.dueAt)}
                          </span>
                        ) : (
                          fmtDateTime(x.dueAt)
                        )}
                      </td>
                      <td>
                        <Mark map={TASK_STATUS} code={x.status} />
                        {(x.approvalStatus !== 'NONE' || gone(x)) && (
                          <div className="muted">у руководителя</div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {more(nextCursor)}
          </>
        ) : (
          <section className="card">
            <Empty
              title={closed ? 'Закрытых задач нет' : 'Всё сделано'}
              text={closed ? 'Здесь останется история.' : 'Новые задачи появятся здесь.'}
            />
          </section>
        )
      }
    </Ready>
  );
}

function summary({ payload: p }: ManagerTaskDto): string {
  switch (p.kind) {
    case 'RESCHEDULE_REQUEST':
      return `Урок ${fmtDateTime(p.currentStartsAt)}${p.studentComment ? `. ${p.studentComment}` : ''}`;
    case 'CHARGE_DISPUTE':
      return p.studentComment;
    case 'SUBSCRIPTION_EXPIRING':
      return `Оплачено до ${fmtDate(p.endsAt)}`;
    case 'GENERAL':
      return p.text;
    default:
      return 'Заявка ждёт следующего шага';
  }
}

function Contacts() {
  const url = useUrl();
  const data = useData('manager/contacts/pending', (o) => listManagerPendingContacts(o));
  return (
    <Ready of={data}>
      {({ items }) =>
        items.length ? (
          <div className="table-wrap boxed">
            <table>
              <thead>
                <tr>
                  <th scope="col">Кому</th>
                  <th scope="col">О чём</th>
                  <th scope="col">Срок</th>
                  <th scope="col">Последний разговор</th>
                </tr>
              </thead>
              <tbody>
                {items.map((x) => (
                  <tr key={x.taskId} {...openable(() => url.set({ task: x.taskId }))}>
                    <td>
                      <b>{x.subjectName}</b>
                      {x.subjectKind === 'LEAD' && <div className="muted">заявка</div>}
                    </td>
                    <td>{x.title}</td>
                    <td className={`num${x.overdue ? ' neg' : ''}`}>{fmtDateTime(x.dueAt)}</td>
                    <td>
                      {x.lastContact
                        ? `${fmtDateTime(x.lastContact.occurredAt)}, ${label(CONTACT_RESULT, x.lastContact.result).text.toLowerCase()}`
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <section className="card">
            <Empty title="Звонить некому" text="Все семьи получили ответ." />
          </section>
        )
      }
    </Ready>
  );
}

function TaskWindow({ id, onClose }: { id: string; onClose: () => void }) {
  const data = useData(`manager/tasks/${id}`, (o) => getManagerTask(id, o));
  return (
    <Panel title={data.data?.studentName ?? 'Задача'} onClose={onClose}>
      <Ready of={data}>
        {(x) => (
          <>
            <Section title={label(TASK_TYPE, x.type).text}>
              <span className="line">
                <Mark map={TASK_STATUS} code={x.status} />
                <span className={x.isOverdue ? 'neg' : 'muted'}>до {fmtDateTime(x.dueAt)}</span>
              </span>
              <Payload of={x} />
              <Link
                className="link"
                to={
                  x.leadId
                    ? `/manager/leads?lead=${x.leadId}`
                    : `/manager/students?student=${x.studentId}`
                }
              >
                {x.leadId ? 'Открыть заявку' : 'Открыть карточку ученика'}
              </Link>
            </Section>
            <Section title="Результат">
              <Decision of={x} />
            </Section>
            {x.leadId ? (
              <ContactLog about={{ leadId: x.leadId }} taskId={x.taskId} />
            ) : (
              x.studentId && <ContactLog about={{ studentId: x.studentId }} taskId={x.taskId} />
            )}
          </>
        )}
      </Ready>
    </Panel>
  );
}

function Payload({ of }: { of: ManagerTaskDetailDto }) {
  const p = of.payload;
  if (p.kind === 'RESCHEDULE_REQUEST')
    return (
      <Facts
        of={[
          ['Урок сейчас', fmtDateTime(p.currentStartsAt)],
          ['Причина', p.studentComment],
          ['Удобный день', p.preferredDate && fmtDate(p.preferredDate)],
          [
            'Удобное время',
            p.preferredWindows.length
              ? p.preferredWindows
                  .map((w) => `${fmtDateTime(w.from)} – ${fmtDateTime(w.to)}`)
                  .join('; ')
              : null,
          ],
        ]}
      />
    );
  if (p.kind === 'CHARGE_DISPUTE')
    return (
      <Facts
        of={[
          ['Что не так', p.studentComment],
          ['Списано занятий', p.chargedLessons],
          ['На сумму', p.chargedAmount && p.currency && fmtMoney(p.chargedAmount, p.currency)],
        ]}
      />
    );
  return <p>{summary(of)}</p>;
}

function Decision({ of }: { of: ManagerTaskDetailDto }) {
  const claim = useCommand();
  const { version, taskId: id, payload: p } = of;
  if (of.status === 'RESOLVED' || of.status === 'REJECTED') {
    const { note, reason } = (of.resolution ?? {}) as { note?: string; reason?: string };
    return <p>{note ?? reason ?? 'Задача закрыта.'}</p>;
  }
  if (of.leadId)
    return <p>Задача закроется сама, когда вы сделаете следующий шаг в карточке заявки.</p>;
  if (gone(of))
    return <p>Задача ушла руководителю: её не взяли вовремя. Он может вернуть её вам.</p>;
  if (of.status === 'OPEN')
    return (
      <>
        {urgent(of) && (
          <Notice tone="coral">Срочная задача: без ответа она уйдёт руководителю.</Notice>
        )}
        <button
          type="button"
          className="btn btn-dark"
          disabled={claim.busy}
          onClick={() =>
            void claim.run({ version }, (o) => claimManagerTask(id, { version }, o), 'Задача у вас')
          }
        >
          Взять в работу
        </button>
        <ProblemNote error={claim.error} />
      </>
    );
  if (of.approvalStatus !== 'NONE' && of.approvalStatus !== 'MANUAL_FINANCE_REVIEW')
    return <p>{APPROVAL[of.approvalStatus]}</p>;
  if (p.kind === 'RESCHEDULE_REQUEST')
    return (
      <div className="steps">
        <Act
          label="Перенести урок"
          look="btn-dark btn-sm"
          run={(command, input) => {
            const body = {
              version,
              decision: 'APPROVE' as const,
              newStartsAt: new Date(input.newStartsAt ?? '').toISOString(),
              ...(input.reason ? { reason: input.reason } : {}),
              ...(input.overrideLateRule ? { overrideLateRule: true } : {}),
            };
            return command.run(
              body,
              (o) => resolveManagerTaskReschedule(id, body, o),
              'Решение записано',
            );
          }}
        >
          <Input
            name="newStartsAt"
            label="Новое время"
            type="datetime-local"
            required
            min={localInput(new Date())}
            defaultValue={p.preferredWindows[0] && localInput(new Date(p.preferredWindows[0].from))}
          />
          <Input name="reason" label="Комментарий" minLength={3} maxLength={500} />
          <Check name="overrideLateRule" label="Поздняя просьба: перенести в виде исключения" />
        </Act>
        <Refuse
          label="Отказать"
          run={(command, reason) => {
            const body = { version, decision: 'DECLINE' as const, reason };
            return command.run(
              body,
              (o) => resolveManagerTaskReschedule(id, body, o),
              'Семья узнает об отказе',
            );
          }}
        />
      </div>
    );
  if (p.kind === 'CHARGE_DISPUTE') {
    const send = (
      command: ReturnType<typeof useCommand>,
      decision: 'ACCEPT' | 'REJECT' | 'ESCALATE',
      reason: string,
      refundLessons?: number,
    ) => {
      const body = { version, decision, reason, ...(refundLessons ? { refundLessons } : {}) };
      return command.run(
        body,
        (o) => resolveManagerTaskDispute(id, body, o),
        decision === 'REJECT' ? 'Семья узнает об отказе' : 'Передано руководителю',
      );
    };
    return (
      <>
        {of.approvalStatus !== 'NONE' && <p>{APPROVAL[of.approvalStatus]}</p>}
        <div className="steps">
          {p.chargedLessons > 0 && (
            <Act
              label="Семья права"
              button="Предложить возврат"
              look="btn-dark btn-sm"
              run={(command, input) =>
                send(command, 'ACCEPT', input.reason ?? '', Number(input.refundLessons))
              }
            >
              <p>Возврат занятия подтверждает руководитель.</p>
              <Input
                name="refundLessons"
                label="Вернуть занятий"
                type="number"
                required
                min={1}
                max={p.chargedLessons}
                defaultValue={p.chargedLessons}
              />
              <Area name="reason" label="Почему" required minLength={3} maxLength={1000} />
            </Act>
          )}
          <Refuse
            label="Списано верно"
            run={(command, reason) => send(command, 'REJECT', reason)}
          />
          {of.approvalStatus === 'NONE' && (
            <Refuse
              label="Нужен руководитель"
              button="Передать"
              run={(command, reason) => send(command, 'ESCALATE', reason)}
            />
          )}
        </div>
      </>
    );
  }
  if (p.kind !== 'GENERAL') return <p>Продлите занятия в карточке ученика.</p>;
  return (
    <Act
      label="Записать результат"
      button="Закрыть задачу"
      look="btn-dark btn-sm"
      run={(command, input) => {
        const body = { version, note: input.note ?? '' };
        return command.run(body, (o) => resolveManagerTaskGeneral(id, body, o), 'Задача закрыта');
      }}
    >
      <Area name="note" label="Что сделано" required minLength={3} maxLength={500} />
    </Act>
  );
}

function Refuse({
  label: text,
  button = text,
  run,
}: {
  label: string;
  button?: string;
  run: (command: ReturnType<typeof useCommand>, reason: string) => Promise<unknown>;
}) {
  return (
    <Act label={text} button={button} run={(command, input) => run(command, input.reason ?? '')}>
      <Area name="reason" label="Почему" required minLength={3} maxLength={500} />
    </Act>
  );
}
