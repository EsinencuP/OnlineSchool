import {
  acceptDirectorEscalation,
  directorApproveDispute,
  directorApproveRequest,
  directorApproveScheduleException,
  directorDeclineRequest,
  getDirectorDecision,
  getDirectorEscalation,
  getDirectorLessonOutcomeDispute,
  handBackDirectorEscalation,
  listPurchases,
  resolveDirectorLessonOutcomeDispute,
  type DecisionDetailDto,
  type EscalationDto,
  type LessonDisputeReviewDto,
  type ResolveLessonDisputeDto,
} from '@online-school/api-contracts';
import { ArrowRight } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useCommand } from '../../api/command';
import { useData } from '../../api/data';
import { Segmented } from '../../shared/analytics';
import {
  fmtDateTime,
  fmtMoney,
  fromSchoolInput,
  plural,
  relative,
  schoolInput,
} from '../../shared/format';
import { useNow } from '../../shared/now';
import { Avatar, Badge, Empty, Notice, Panel } from '../../shared/ui';
import { Act, Area, Form, Input, Select } from '../form';
import { ESCALATION, label, TASK_STATUS, TASK_TYPE } from '../labels';
import { bani, fromBani } from '../commission';
import { Facts, Mark, openable, PageHead, Section, useMore } from '../parts';
import { ProblemNote, Ready } from '../state';
import { useUrl } from '../url';
import { useDirector, useEscalations, useStaff } from './data';
import { MoveClient } from './MoveClient';
import { Queue, useWaiting, whyHere, type Group } from './queue';

type View = 'wait' | 'accepted' | 'closed';
const GROUPS: [Group, string][] = [
  ['tasks', 'Задачи менеджеров'],
  ['lessons', 'Уроки'],
  ['money', 'Деньги'],
  ['people', 'Люди'],
];

/** Question of the page: what stands still until I answer. */
export function Decisions() {
  const url = useUrl();
  const view = (url.get('view') || 'wait') as View;
  const waiting = useWaiting();
  const [kind, id] = url.get('open').split(':');
  const close = () => url.set({ open: null });
  return (
    <>
      <PageHead title="Решения" text="Вопросы, которые не может закрыть никто, кроме вас." />
      <section className="card section">
        <Segmented<View>
          label="Состояние"
          value={view}
          onChange={(v) => url.set({ view: v === 'wait' ? null : v, group: null })}
          options={[
            ['wait', 'Ждут решения', waiting.loading ? undefined : waiting.jobs.length],
            ['accepted', 'Задачи у меня'],
            ['closed', 'Закрытые задачи'],
          ]}
        />
        {view === 'wait' ? (
          <Waiting of={waiting} />
        ) : (
          <Tasks state={view === 'accepted' ? 'ACCEPTED' : 'CLOSED'} />
        )}
      </section>
      {id && kind === 'task' && <TaskWindow id={id} onClose={close} />}
      {id && kind === 'lesson' && <LessonWindow id={id} onClose={close} />}
      {id && isDecision(kind) && <DecisionWindow kind={kind} id={id} onClose={close} />}
    </>
  );
}

function Waiting({ of }: { of: ReturnType<typeof useWaiting> }) {
  const url = useUrl();
  const me = useDirector();
  const group = url.get('group');
  const shown = of.jobs.filter((x) => !group || x.group === group);
  const pending = me.data?.pending;
  const former = pending ? pending.payment + pending.distribution + pending.temporaryAccess : 0;
  return (
    <>
      {of.jobs.length > 1 && (
        <div className="chips" role="group" aria-label="О чём вопрос">
          <button
            type="button"
            className={`chip${group ? '' : ' active'}`}
            aria-pressed={!group}
            onClick={() => url.set({ group: null })}
          >
            Все
          </button>
          {GROUPS.map(([key, text]) => {
            const count = of.jobs.filter((x) => x.group === key).length;
            if (!count) return null;
            return (
              <button
                key={key}
                type="button"
                className={`chip${group === key ? ' active' : ''}`}
                aria-pressed={group === key}
                onClick={() => url.set({ group: group === key ? null : key })}
              >
                {text} <span className="n">{count}</span>
              </button>
            );
          })}
        </div>
      )}
      <Queue of={of} jobs={shown} />
      {former > 0 && (
        <Notice tone="yellow">
          Ещё {former} {plural(former, 'запрос создан', 'запроса созданы', 'запросов создано')} по
          прежним правилам, когда деньги принимала академия. По нынешним правилам решать их здесь
          нельзя.
        </Notice>
      )}
    </>
  );
}

/** Tasks that came from the managers: taken by the director or already finished. */
function Tasks({ state }: { state: 'ACCEPTED' | 'CLOSED' }) {
  const url = useUrl();
  const { limit, more } = useMore();
  const data = useEscalations(state, limit);
  return (
    <Ready of={data}>
      {({ items, nextCursor }) =>
        items.length ? (
          <>
            <div className="table-wrap">
              <table className="data cards">
                <thead>
                  <tr>
                    <th scope="col">Семья</th>
                    <th scope="col">Задача</th>
                    <th scope="col">Почему у вас</th>
                    <th scope="col">Передана</th>
                    <th scope="col">Состояние</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((x) => (
                    <tr
                      key={x.escalationId}
                      {...openable(() => url.set({ open: `task:${x.escalationId}` }))}
                    >
                      <td className="cell-main">
                        <span className="cell-person">
                          <Avatar name={x.studentName ?? x.leadName ?? 'Семья'} />
                          <span>
                            <b>{x.studentName ?? x.leadName ?? 'Семья'}</b>
                            <span className="sub">{x.primaryManagerName ?? 'без менеджера'}</span>
                          </span>
                        </span>
                      </td>
                      <td data-label="Задача">{label(TASK_TYPE, x.taskType).text}</td>
                      <td data-label="Почему у вас">{whyHere(x)}</td>
                      <td data-label="Передана" className="num">
                        {fmtDateTime(x.escalatedAt)}
                      </td>
                      <td className="cell-act">
                        <Mark map={TASK_STATUS} code={x.taskStatus} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {more(nextCursor)}
          </>
        ) : (
          <Empty
            title={state === 'ACCEPTED' ? 'У вас нет задач менеджеров' : 'Закрытых задач пока нет'}
            text={
              state === 'ACCEPTED'
                ? 'Здесь будут задачи, которые вы взяли на себя.'
                : 'Сюда попадут переданные вам задачи с результатом.'
            }
          />
        )
      }
    </Ready>
  );
}

function TaskWindow({ id, onClose }: { id: string; onClose: () => void }) {
  const now = useNow();
  const data = useData(`director/escalations/${id}`, (o) => getDirectorEscalation(id, o));
  const name = data.data?.studentName ?? data.data?.leadName;
  return (
    <Panel title={name ?? 'Задача'} header={name && <Avatar name={name} />} onClose={onClose}>
      <Ready of={data}>
        {(x) => (
          <div className="window-cols">
            <Section title={label(TASK_TYPE, x.taskType).text}>
              <p>{x.title}</p>
              <span className="line">
                <Mark map={ESCALATION} code={x.state} />
                <span className="muted">передана {relative(x.escalatedAt, now)}</span>
              </span>
              <Facts
                of={[
                  ['Почему у вас', whyHere(x)],
                  ['Менеджер', x.primaryManagerName],
                  ['Нужно было взять до', fmtDateTime(x.acceptDueAt)],
                  ...(x.acceptedAt
                    ? ([['Приняли', `${x.acceptedByName}, ${fmtDateTime(x.acceptedAt)}`]] as [
                        string,
                        string,
                      ][])
                    : []),
                  ['Задача', <Mark key="status" map={TASK_STATUS} code={x.taskStatus} />],
                ]}
              />
            </Section>
            <Section title={x.state === 'CLOSED' ? 'Результат' : 'Что сделать'}>
              <TaskSteps of={x} />
            </Section>
          </div>
        )}
      </Ready>
    </Panel>
  );
}

function TaskSteps({ of }: { of: EscalationDto }) {
  const back = useCommand();
  const id = of.escalationId;
  const client = of.studentId
    ? ({ id: of.studentId, kind: 'STUDENT' } as const)
    : of.leadId
      ? ({ id: of.leadId, kind: 'LEAD' } as const)
      : null;
  if (of.state === 'CLOSED') return <p>Задача закрыта, результат записал менеджер.</p>;
  const away = of.managerStatus !== 'AVAILABLE' && of.taskStatus !== 'IN_PROGRESS';
  const move = client && (
    <MoveClient
      of={client}
      from={of.primaryManagerId}
      look={away ? 'btn-dark btn-sm' : 'btn-ghost btn-sm'}
    />
  );
  if (of.taskStatus === 'IN_PROGRESS')
    return (
      <>
        <p>Задача у менеджера. Она закроется, когда появится результат.</p>
        {move}
      </>
    );
  return (
    <>
      <p>
        {away
          ? 'Менеджер этой семьи сейчас не отвечает. Сначала передайте семью тому, кто на смене, потом поручите задачу.'
          : 'Менеджер этой семьи на смене и получит задачу сразу в работу.'}
      </p>
      <ProblemNote error={back.error} />
      <div className="steps">
        {away && move}
        <button
          type="button"
          className={`btn btn-sm ${away ? 'btn-ghost' : 'btn-dark'}`}
          disabled={back.busy}
          onClick={() =>
            void back.run(id, (o) => handBackDirectorEscalation(id, {}, o), 'Задача у менеджера')
          }
        >
          Поручить менеджеру
        </button>
        {!away && move}
        {of.state === 'OPEN' && (
          <Act
            label="Беру на себя"
            button="Принять"
            run={(command) =>
              command.run(id, (o) => acceptDirectorEscalation(id, {}, o), 'Задача принята')
            }
          >
            <Notice tone="blue">
              Вы отвечаете за задачу. Чтобы записать результат, поручите её потом менеджеру.
            </Notice>
          </Act>
        )}
      </div>
    </>
  );
}

// ---- requests of the managers ----

type Kind = 'SCHEDULE_EXCEPTION' | 'DISPUTE' | 'REFUND_REQUEST';
const TITLE: Record<Kind, string> = {
  SCHEDULE_EXCEPTION: 'Изменить урок в обход правил',
  DISPUTE: 'Вернуть списанное занятие',
  REFUND_REQUEST: 'Семья просит вернуть деньги',
};
const isDecision = (kind: string | undefined): kind is Kind => Boolean(kind && kind in TITLE);

function DecisionWindow({ kind, id, onClose }: { kind: Kind; id: string; onClose: () => void }) {
  const data = useData(`director/decisions/${kind}/${id}`, (o) => getDirectorDecision(kind, id, o));
  const name = data.data?.studentName;
  // After the answer the request leaves the queue and cannot be opened again.
  const gone = data.error?.status === 404;
  return (
    <Panel title={name ?? TITLE[kind]} header={name && <Avatar name={name} />} onClose={onClose}>
      {gone ? (
        <Empty mood="done" title="Решение принято" text="Этот вопрос больше не ждёт вас." />
      ) : (
        <Ready of={data}>
          {(x) => (
            <div className="window-cols">
              <Section title={TITLE[kind]}>
                <Reason of={x} kind={kind} />
              </Section>
              <Section title="Решение">
                <Answer of={x} kind={kind} onDone={onClose} />
              </Section>
            </div>
          )}
        </Ready>
      )}
    </Panel>
  );
}

/** The API describes facts of a request as a free object: read only what is really there. */
const text = (x: DecisionDetailDto, name: string) => {
  const value = (x.facts as Record<string, unknown>)[name];
  return typeof value === 'string' && value ? value : null;
};
const count = (x: DecisionDetailDto, name: string) => {
  const value = (x.facts as Record<string, unknown>)[name];
  return typeof value === 'number' ? value : null;
};
const INITIATOR: Record<string, string> = {
  STUDENT: 'семья',
  TEACHER: 'преподаватель',
  ACADEMY: 'академия',
};

function Reason({ of, kind }: { of: DecisionDetailDto; kind: Kind }) {
  const asked: [string, ReactNode] = [
    'Спрашивает',
    `${of.requestedBy ?? 'менеджер'}, ${fmtDateTime(of.requestedAt)}`,
  ];
  if (kind === 'SCHEDULE_EXCEPTION') {
    const [was, will] = [text(of, 'lessonStartsAt'), text(of, 'newStartsAt')];
    const moved = text(of, 'action') !== 'CANCEL';
    const chargeable = (of.facts as { chargeable?: boolean | null }).chargeable;
    const who = text(of, 'initiator');
    return (
      <>
        {moved && was && will ? (
          <div className="move-line">
            <span>
              <small>Сейчас</small>
              <b className="num">{fmtDateTime(was)}</b>
            </span>
            <ArrowRight size={20} aria-label="перенести на" />
            <span className="to">
              <small>Просят</small>
              <b className="num">{fmtDateTime(will)}</b>
            </span>
          </div>
        ) : (
          <p>
            Отменить урок <b className="num">{was && fmtDateTime(was)}</b>
            {chargeable !== null && chargeable !== undefined
              ? chargeable
                ? ', занятие спишется'
                : ', занятие останется у семьи'
              : ''}
            .
          </p>
        )}
        <Facts
          of={[
            ['Причина', text(of, 'reason')],
            ['Кто просит', who && (INITIATOR[who] ?? null)],
            asked,
          ]}
        />
      </>
    );
  }
  if (kind === 'DISPUTE') {
    const lessons = count(of, 'lessons');
    return (
      <Facts
        of={[
          ['Почему спорят', text(of, 'reason')],
          ['Списано', lessons && `${lessons} ${plural(lessons, 'занятие', 'занятия', 'занятий')}`],
          ['На сумму', of.amount && of.currency && fmtMoney(of.amount, of.currency)],
          asked,
        ]}
      />
    );
  }
  return <Refund of={of} asked={asked} />;
}

/** The request has only the sums of the purchase; who teaches and what is left is in the purchase. */
function Refund({ of, asked }: { of: DecisionDetailDto; asked: [string, ReactNode] }) {
  const { studentId } = of;
  const purchases = useData(studentId ? `purchases?of=${studentId}` : null, (o) =>
    listPurchases({ studentId: studentId!, page: 1 }, o),
  );
  const bought = purchases.data?.items.find((x) => x.id === text(of, 'subscriptionId'));
  const price = text(of, 'subscriptionPrice');
  const paid = text(of, 'confirmedPaid');
  const lessons = count(of, 'lessonCount');
  const money = (sum: string) => fmtMoney(sum, bought?.currency ?? 'MDL');
  const many = (n: number) => `${n} ${plural(n, 'занятие', 'занятия', 'занятий')}`;
  return (
    <Facts
      of={[
        ['Почему', text(of, 'reason')],
        ...(bought
          ? ([
              ['Вернёт деньги', bought.teacher.name],
              ['Предмет', bought.subject.name],
              [
                'Не использовано',
                `${many(bought.remaining)} из ${bought.opened}, по ${money(bought.lessonPrice)}`,
              ],
              [
                'Стоимость этих занятий',
                <span key="left">
                  <b>{money(fromBani(bought.remaining * bani(bought.lessonPrice)))}</b>{' '}
                  <span className="muted">до расчёта менеджера</span>
                </span>,
              ],
            ] as [string, ReactNode][])
          : []),
        ['Покупка', lessons && `${many(lessons)}${price ? ` за ${money(price)}` : ''}`],
        ['Подтверждено оплат', paid && money(paid)],
        asked,
      ]}
    />
  );
}

const STOPPED: Record<string, string> = {
  STALE: 'Урок уже изменился или прошёл, этот запрос больше не действует. Менеджер создаст новый.',
  MANUAL_FINANCE_REVIEW:
    'Спор не о целом занятии, вернуть его одной кнопкой нельзя. Разберите его с менеджером по материалам семьи.',
};

function Answer({ of, kind, onDone }: { of: DecisionDetailDto; kind: Kind; onDone: () => void }) {
  const approve = useCommand();
  if (!of.ready)
    return (
      <Notice tone="yellow">
        {STOPPED[of.blockedBy ?? ''] ?? 'Сейчас это решить нельзя. Уточните у менеджера.'}
      </Notice>
    );
  const send = async (result: Promise<unknown>) => {
    if (await result) onDone();
  };
  if (kind === 'REFUND_REQUEST')
    return (
      <>
        <p>
          Деньги семье возвращает преподаватель. Ваше согласие только разрешает посчитать сумму
          возврата.
        </p>
        <div className="steps">
          <Act
            label="Разрешить расчёт возврата"
            button="Разрешить"
            look="btn-dark btn-sm"
            run={async (command, input) => {
              const body = input.note ? { note: input.note } : {};
              const result = await command.run(
                body,
                (o) => directorApproveRequest(of.id, body, o),
                'Расчёт возврата разрешён',
              );
              if (result) onDone();
              return result;
            }}
          >
            <Input name="note" label="Комментарий менеджеру" maxLength={500} />
          </Act>
          <Act
            label="Отказать"
            tone="btn-danger"
            run={async (command, input) => {
              const body = { reason: input.reason ?? '' };
              const result = await command.run(
                body,
                (o) => directorDeclineRequest(of.id, body, o),
                'Отказ записан',
              );
              if (result) onDone();
              return result;
            }}
          >
            <Area name="reason" label="Причина" required minLength={3} maxLength={500} />
          </Act>
        </div>
      </>
    );
  const exception = kind === 'SCHEDULE_EXCEPTION';
  return (
    <>
      <p>
        {exception
          ? 'Разрешение не меняет расписание само. Менеджер повторит это же изменение, и оно применится.'
          : 'Занятие вернётся семье, а комиссия за него отменится.'}
      </p>
      <ProblemNote error={approve.error} />
      <button
        type="button"
        className="btn btn-dark back"
        disabled={approve.busy}
        onClick={() =>
          void send(
            exception
              ? approve.run(
                  of.id,
                  (o) => directorApproveScheduleException(of.id, {}, o),
                  'Изменение разрешено',
                )
              : approve.run(
                  of.id,
                  (o) =>
                    directorApproveDispute(of.id, { version: count(of, 'taskVersion') ?? 0 }, o),
                  'Занятие вернулось семье',
                ),
          )
        }
      >
        {exception ? 'Разрешить изменение' : 'Вернуть занятие'}
      </button>
      <p className="muted">
        {exception
          ? 'Кнопки отказа здесь пока нет. Если вы против, скажите об этом менеджеру: без разрешения урок останется как был.'
          : 'Кнопки отказа здесь пока нет. Если вы против, скажите об этом менеджеру: он закроет спор с объяснением для семьи.'}
      </p>
    </>
  );
}

// ---- a lesson that two sides describe differently ----

function LessonWindow({ id, onClose }: { id: string; onClose: () => void }) {
  const data = useData(`director/lesson-dispute/${id}`, (o) =>
    getDirectorLessonOutcomeDispute(id, o),
  );
  const waiting = useWaiting()
    .jobs.find((x) => x.id === id)
    ?.title.split(':')[0];
  const staff = useStaff().data?.items;
  // The answer takes the lesson out of the queue, the window keeps its name.
  const [opened] = useState(waiting);
  const name = waiting ?? opened;
  return (
    <Panel title={name ?? 'Спорный урок'} header={name && <Avatar name={name} />} onClose={onClose}>
      <Ready of={data}>
        {(x) => (
          <div className="window-cols">
            <Section title="Состоялся ли урок">
              <Facts
                of={[
                  [
                    'По расписанию',
                    `${fmtDateTime(x.scheduledAt)}, ${Math.round((Date.parse(x.scheduledEndAt) - Date.parse(x.scheduledAt)) / 60_000)} минут`,
                  ],
                  ['Преподаватель', staff?.find((s) => s.id === x.teacherId)?.fullName],
                  ['Преподаватель начал', x.actualStartedAt && fmtDateTime(x.actualStartedAt)],
                  ['Возражение', x.reportNote],
                  ['Записано', fmtDateTime(x.reportedAt)],
                ]}
              />
              <p className="muted">
                До вашего решения занятие не списывается и комиссия не начисляется.
              </p>
            </Section>
            <Section title={x.decision ? 'Решение принято' : 'Решение'}>
              {x.decision ? <Decided of={x} /> : <Resolve key={x.reportId} of={x} />}
            </Section>
          </div>
        )}
      </Ready>
    </Panel>
  );
}

function Decided({ of }: { of: LessonDisputeReviewDto }) {
  const conducted = of.decision?.result === 'CONDUCTED';
  return (
    <>
      <span className="line">
        <Badge tone={conducted ? 'teal' : 'neutral'}>
          {conducted ? 'Урок состоялся' : 'Урока не было'}
        </Badge>
        <span className="muted">{of.decision && fmtDateTime(of.decision.decidedAt)}</span>
      </span>
      <Facts
        of={[
          ['Почему', of.decisionReason],
          ['На чём основано', of.decisionEvidenceReference],
        ]}
      />
    </>
  );
}

function Resolve({ of }: { of: LessonDisputeReviewDto }) {
  const command = useCommand();
  // Nothing is chosen in advance: the answer costs money to one of the sides.
  const [result, setResult] = useState<ResolveLessonDisputeDto['result'] | ''>('');
  const conducted = result === 'CONDUCTED';
  const planned = Math.round((Date.parse(of.scheduledEndAt) - Date.parse(of.scheduledAt)) / 60_000);
  return (
    <>
      <Segmented<ResolveLessonDisputeDto['result'] | ''>
        label="Что было на самом деле"
        value={result}
        onChange={setResult}
        options={[
          ['CONDUCTED', 'Урок состоялся'],
          ['NOT_CONDUCTED', 'Урока не было'],
        ]}
      />
      {result ? (
        answer(result)
      ) : (
        <p className="muted">
          Сначала выберите, что было. От этого зависит, спишется ли занятие у семьи.
        </p>
      )}
    </>
  );
  function answer(result: ResolveLessonDisputeDto['result']) {
    return (
      <>
        <p>
          {conducted
            ? 'Занятие спишется у семьи, преподаватель будет должен за него комиссию.'
            : 'Занятие останется у семьи.'}
        </p>
        <Form
          key={result}
          command={command}
          button={conducted ? 'Записать: состоялся' : 'Записать: не было'}
          submit={(input) => {
            const body: ResolveLessonDisputeDto = {
              reportId: of.reportId,
              result,
              evidenceReference: input.evidence ?? '',
              reason: input.reason ?? '',
              ...(conducted
                ? {
                    durationMin: Number(input.duration),
                    ...(input.startedAt
                      ? { actualStartedAt: fromSchoolInput(input.startedAt) }
                      : {}),
                  }
                : { cause: input.cause as 'OTHER' }),
            };
            return command.run(
              body,
              (o) => resolveDirectorLessonOutcomeDispute(of.lessonId, body, o),
              'Решение записано',
            );
          }}
        >
          {conducted ? (
            <div className="form-row">
              {!of.actualStartedAt && (
                <Input
                  name="startedAt"
                  label="Когда начался"
                  type="datetime-local"
                  hint="Исправьте, если начался не по расписанию"
                  defaultValue={schoolInput(of.scheduledAt)}
                  required
                />
              )}
              <Input
                name="duration"
                label="Сколько минут шёл"
                type="number"
                min={1}
                max={480}
                hint={`По расписанию ${planned}`}
                required
              />
            </div>
          ) : (
            <Select
              name="cause"
              label="Из-за чего"
              options={[
                ['TEACHER_FAULT', 'По вине преподавателя'],
                ['OTHER', 'Другая причина'],
              ]}
            />
          )}
          <Input
            name="evidence"
            label="На чём основано решение"
            hint="Например: запись комнаты Meet, переписка от 24 декабря"
            required
            maxLength={200}
          />
          <Area name="reason" label="Объяснение" required minLength={5} maxLength={500} />
        </Form>
      </>
    );
  }
}
