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
import { Link, useNavigate } from 'react-router-dom';
import { useCommand } from '../../api/command';
import { useData } from '../../api/data';
import { Segmented } from '../../shared/analytics';
import { dayKey, fmtDate, fmtDateTime, fmtMoney, relative } from '../../shared/format';
import { useNow } from '../../shared/now';
import { Avatar, Badge, Empty, Notice, Panel } from '../../shared/ui';
import { addDays } from '../../shared/WeekGrid';
import { Act, Area, Check, Input } from '../form';
import { APPROVAL, CONTACT_RESULT, label, TASK_STATUS, TASK_TYPE } from '../labels';
import { Facts, Mark, openable, PageHead, Section, useMore } from '../parts';
import { ProblemNote, Ready } from '../state';
import { query, useUrl } from '../url';
import { CallFamily, CallOnDemand, ContactLog } from './ContactLog';
import { escalated, taskLink, taskText, urgent, useSchedule, type TaskFilter } from './data';
import { lessonState } from './Lesson';
import { pickedTime, TimePick } from './TimePick';

type View = 'open' | 'contacts' | 'closed';
const TYPES = [
  'RESCHEDULE_REQUEST',
  'CHARGE_DISPUTE',
  'LEAD_FOLLOWUP',
  'ASSIGN_TEACHER',
  'SUBSCRIPTION_EXPIRING',
  'GENERAL',
];

/** Question of the screen: what to do first and what it ended with. */
export function Tasks() {
  const url = useUrl();
  const view = (url.get('view') || 'open') as View;
  const id = url.get('task');
  return (
    <>
      <PageHead title="Задачи" />
      <section className="card section">
        <div className="toolbar">
          <Segmented<View>
            label="Раздел"
            value={view}
            onChange={(v) => url.set({ view: v === 'open' ? null : v, overdue: null })}
            options={[
              ['open', 'Сделать'],
              ['contacts', 'Позвонить'],
              ['closed', 'Закрытые'],
            ]}
          />
          <span className="grow" />
          {view === 'open' && (
            <button
              type="button"
              className="chip"
              aria-pressed={url.get('overdue') === '1'}
              onClick={() => url.set({ overdue: url.get('overdue') ? null : '1' })}
            >
              <TriangleAlert size={16} aria-hidden="true" /> Просрочены
            </button>
          )}
          {view !== 'contacts' && (
            <select
              className="filter-select"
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
        </div>
        {view === 'contacts' ? <Contacts /> : <Queue closed={view === 'closed'} />}
      </section>
      {id && <TaskWindow key={id} id={id} onClose={() => url.set({ task: null })} />}
    </>
  );
}

/** Work is planned by days: what is late, what is for today, what can wait. */
function byTerm(items: ManagerTaskDto[], now: string) {
  const today = dayKey(now);
  const mine = items.filter((x) => !atDirector(x));
  const groups: [string, ManagerTaskDto[]][] = [
    ['Просрочены', mine.filter((x) => x.isOverdue)],
    ['Сегодня', mine.filter((x) => !x.isOverdue && dayKey(x.dueAt) === today)],
    ['Дальше', mine.filter((x) => !x.isOverdue && dayKey(x.dueAt) > today)],
    ['Решает руководитель', items.filter(atDirector)],
  ];
  return groups.filter(([, list]) => list.length);
}
const atDirector = (x: ManagerTaskDto) => x.approvalStatus !== 'NONE' || escalated(x);

function Queue({ closed }: { closed: boolean }) {
  const url = useUrl();
  const now = useNow();
  const claim = useCommand();
  const { limit, more } = useMore(50);
  const params = query({
    limit,
    status: closed ? 'RESOLVED,REJECTED' : 'OPEN,IN_PROGRESS',
    type: url.get('type'),
    ...(!closed && url.get('overdue') === '1' ? { overdue: true } : {}),
  }) as TaskFilter;
  const data = useData(`manager/tasks?${JSON.stringify(params)}`, (o) =>
    listManagerTasks(params, o),
  );
  const navigate = useNavigate();
  // A task about a request is done in the request itself, its own window would only repeat it.
  const open = (x: ManagerTaskDto) =>
    x.leadId && !closed ? navigate(taskLink(x)) : url.set({ task: x.taskId });
  const take = async (x: ManagerTaskDto) => {
    const body = { version: x.version };
    await claim.run([x.taskId, body], (o) => claimManagerTask(x.taskId, body, o), 'Задача у вас');
  };
  return (
    <>
      <ProblemNote error={claim.error} />
      <Ready of={data} rows={8}>
        {({ items, nextCursor }) =>
          items.length ? (
            <>
              <div className="table-wrap">
                <table className="data cards">
                  <thead>
                    <tr>
                      <th scope="col">Семья</th>
                      <th scope="col">Что сделать</th>
                      <th scope="col">{closed ? 'Срок был' : 'Срок'}</th>
                      <th scope="col">Состояние</th>
                    </tr>
                  </thead>
                  {(closed ? [['', items] as const] : byTerm(items, now)).map(([name, list]) => (
                    <tbody key={name}>
                      {name && (
                        <tr className="group-row">
                          <th colSpan={4} scope="rowgroup">
                            {name} <span className="num">{list.length}</span>
                          </th>
                        </tr>
                      )}
                      {list.map((x) => (
                        <tr key={x.taskId} {...openable(() => open(x))}>
                          <td className="cell-main">
                            <span className="cell-person">
                              <Avatar name={x.studentName} />
                              <b>{x.studentName}</b>
                            </span>
                          </td>
                          <td className="cell-wide">
                            <span className="line">
                              <Mark map={TASK_TYPE} code={x.type} />
                              {urgent(x) && !atDirector(x) && <Badge tone="coral">срочно</Badge>}
                            </span>
                            {taskText(x) && <span className="cell-text">{taskText(x)}</span>}
                          </td>
                          <td data-label="Срок">
                            <span className={x.isOverdue ? 'neg' : ''}>
                              {closed ? fmtDateTime(x.dueAt) : relative(x.dueAt, now)}
                              {!closed && (
                                <span className="muted small"> {fmtDateTime(x.dueAt)}</span>
                              )}
                            </span>
                          </td>
                          <td className="cell-act">
                            {x.leadId && !closed ? (
                              <span className="link">К заявке</span>
                            ) : x.status === 'OPEN' && !escalated(x) ? (
                              <button
                                type="button"
                                className="btn btn-sm"
                                disabled={claim.busy}
                                aria-label={`Взять в работу: ${x.studentName}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void take(x);
                                }}
                              >
                                Взять
                              </button>
                            ) : (
                              <Mark map={TASK_STATUS} code={x.status} />
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  ))}
                </table>
              </div>
              {more(nextCursor)}
            </>
          ) : (
            <Empty
              mood={closed ? 'search' : 'done'}
              title={closed ? 'Закрытых задач нет' : 'Всё сделано'}
              text={closed ? 'Здесь останется история.' : 'Новые задачи появятся здесь.'}
            />
          )
        }
      </Ready>
    </>
  );
}

function Contacts() {
  const url = useUrl();
  const navigate = useNavigate();
  const now = useNow();
  const data = useData('manager/contacts/pending', (o) => listManagerPendingContacts(o));
  return (
    <Ready of={data} rows={6}>
      {({ items }) =>
        items.length ? (
          <div className="table-wrap">
            <table className="data cards">
              <thead>
                <tr>
                  <th scope="col">Кому</th>
                  <th scope="col">О чём</th>
                  <th scope="col">Срок</th>
                  <th scope="col">Последний разговор</th>
                  <th scope="col">Телефон</th>
                </tr>
              </thead>
              <tbody>
                {items.map((x) => (
                  <tr
                    key={x.taskId}
                    {...openable(() =>
                      x.subjectKind === 'LEAD'
                        ? navigate(`/manager/leads?lead=${x.subjectId}`)
                        : url.set({ task: x.taskId }),
                    )}
                  >
                    <td className="cell-main">
                      <span className="cell-person">
                        <Avatar name={x.subjectName} />
                        <span>
                          <b>{x.subjectName}</b>
                          {x.subjectKind === 'LEAD' && <span className="sub">заявка</span>}
                        </span>
                      </span>
                    </td>
                    <td className="cell-wide">
                      <Mark map={TASK_TYPE} code={x.taskType} />
                    </td>
                    <td data-label="Срок" className={x.overdue ? 'neg' : ''}>
                      {relative(x.dueAt, now)}
                    </td>
                    <td data-label="Последний разговор">
                      {x.lastContact ? (
                        <>
                          {label(CONTACT_RESULT, x.lastContact.result).text}
                          <span className="muted small">
                            {' '}
                            {relative(x.lastContact.occurredAt, now)}
                          </span>
                        </>
                      ) : (
                        <span className="muted">ещё не говорили</span>
                      )}
                    </td>
                    <td
                      className="cell-act"
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => e.stopPropagation()}
                    >
                      <CallOnDemand
                        name={x.subjectName}
                        {...(x.subjectKind === 'LEAD'
                          ? { leadId: x.subjectId }
                          : { studentId: x.subjectId })}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty mood="done" title="Звонить некому" text="Все семьи получили ответ." />
        )
      }
    </Ready>
  );
}

function TaskWindow({ id, onClose }: { id: string; onClose: () => void }) {
  const now = useNow();
  const data = useData(`manager/tasks/${id}`, (o) => getManagerTask(id, o));
  const name = data.data?.studentName;
  return (
    <Panel title={name ?? 'Задача'} header={name && <Avatar name={name} />} onClose={onClose}>
      <Ready of={data} rows={5}>
        {(x) => (
          <div className="window-cols">
            <div className="stack">
              <Section title={label(TASK_TYPE, x.type).text}>
                <span className="line">
                  <Mark map={TASK_STATUS} code={x.status} />
                  <span className={x.isOverdue ? 'neg' : 'muted'}>
                    {x.isOverdue ? 'срок был' : 'срок'} {fmtDateTime(x.dueAt)},{' '}
                    {relative(x.dueAt, now)}
                  </span>
                </span>
                <Payload of={x} />
                {!isClosed(x) &&
                  (x.leadId ? (
                    <CallFamily leadId={x.leadId} />
                  ) : (
                    x.studentId && <CallFamily studentId={x.studentId} />
                  ))}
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
              <Section title={isClosed(x) ? 'Результат' : 'Решение'}>
                <Decision of={x} />
              </Section>
            </div>
            {x.leadId ? (
              <ContactLog about={{ leadId: x.leadId }} taskId={x.taskId} />
            ) : (
              x.studentId && <ContactLog about={{ studentId: x.studentId }} taskId={x.taskId} />
            )}
          </div>
        )}
      </Ready>
    </Panel>
  );
}
const isClosed = (x: ManagerTaskDto) => x.status === 'RESOLVED' || x.status === 'REJECTED';

/** Free time of the teacher of the lesson that the family wants to move. */
type MoveRequest = Extract<ManagerTaskDto['payload'], { kind: 'RESCHEDULE_REQUEST' }>;
function NewTime({ of: p }: { of: MoveRequest }) {
  const day = dayKey(p.currentStartsAt);
  const lesson = useSchedule(day).data?.find((x) => x.lessonId === p.lessonId);
  const from = p.preferredWindows[0]?.from;
  if (!lesson) return <TimePick teacherId="" minutes={60} />;
  return (
    <TimePick
      teacherId={lesson.teacherId}
      minutes={(Date.parse(lesson.endsAt) - Date.parse(lesson.startsAt)) / 60_000}
      day={p.preferredDate ?? (from && dayKey(from))}
    />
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
  if (p.kind === 'CHARGE_DISPUTE') return <Disputed of={of} payload={p} />;
  return <p>{taskText(of)}</p>;
}

/** The task knows only the number of the lesson; its day and teacher are in the schedule. */
function Disputed({
  of,
  payload: p,
}: {
  of: ManagerTaskDetailDto;
  payload: Extract<ManagerTaskDto['payload'], { kind: 'CHARGE_DISPUTE' }>;
}) {
  const until = dayKey(of.createdAt);
  const lessons = useSchedule(addDays(until, -29), until);
  const lesson = lessons.data?.find((x) => x.lessonId === p.lessonId);
  const unknown = lessons.data ? 'раньше последних 30 дней' : '…';
  return (
    <>
      <Facts
        of={[
          ['Урок', lesson ? fmtDateTime(lesson.startsAt) : unknown],
          ...(lesson
            ? ([
                ['Преподаватель', lesson.teacherName],
                ['Отмечен как', lessonState(lesson, lesson.endsAt).text.toLowerCase()],
              ] as [string, string][])
            : []),
          ['Что не так', p.studentComment],
          ['Списано занятий', p.chargedLessons],
          ['На сумму', p.chargedAmount && p.currency && fmtMoney(p.chargedAmount, p.currency)],
        ]}
      />
      {lesson && (
        <Link
          className="link"
          to={`/manager/schedule?day=${dayKey(lesson.startsAt)}&lesson=${lesson.lessonId}`}
        >
          Открыть урок в расписании
        </Link>
      )}
    </>
  );
}

function Decision({ of }: { of: ManagerTaskDetailDto }) {
  const claim = useCommand();
  const { version, taskId: id, payload: p } = of;
  if (isClosed(of)) {
    const { note, reason } = (of.resolution ?? {}) as { note?: string; reason?: string };
    return <p>{note ?? reason ?? 'Задача закрыта.'}</p>;
  }
  if (of.leadId)
    return <p>Задача закроется сама, когда вы сделаете следующий шаг в карточке заявки.</p>;
  if (escalated(of))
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
          version={of.version}
          run={(command, input, _, version) => {
            const body = {
              version,
              decision: 'APPROVE' as const,
              newStartsAt: pickedTime(input),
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
          <NewTime of={p} />
          <Input name="reason" label="Комментарий" minLength={3} maxLength={500} />
          <Check name="overrideLateRule" label="Поздняя просьба: перенести в виде исключения" />
        </Act>
        <Refuse
          label="Отказать"
          version={of.version}
          run={(command, reason, version) => {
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
      version: number,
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
              version={of.version}
              run={(command, input, _, version) =>
                send(command, version, 'ACCEPT', input.reason ?? '', Number(input.refundLessons))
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
            version={of.version}
            run={(command, reason, version) => send(command, version, 'REJECT', reason)}
          />
          {of.approvalStatus === 'NONE' && (
            <Refuse
              label="Нужен руководитель"
              button="Передать"
              version={of.version}
              run={(command, reason, version) => send(command, version, 'ESCALATE', reason)}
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
      version={of.version}
      run={(command, input, _, version) => {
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
  version,
  run,
}: {
  label: string;
  button?: string;
  version: number;
  run: (
    command: ReturnType<typeof useCommand>,
    reason: string,
    version: number,
  ) => Promise<unknown>;
}) {
  return (
    <Act
      label={text}
      button={button}
      version={version}
      run={(command, input, _, seen) => run(command, input.reason ?? '', seen)}
    >
      <Area name="reason" label="Почему" required minLength={3} maxLength={500} />
    </Act>
  );
}
