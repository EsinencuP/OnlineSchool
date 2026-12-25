import {
  acceptDirectorEscalation,
  handBackDirectorEscalation,
  listDirectorEscalations,
  type EscalationDto,
} from '@online-school/api-contracts';
import { useData } from '../../api/data';
import { Segmented } from '../../shared/analytics';
import { fmtDateTime } from '../../shared/format';
import { Empty, Notice, Panel } from '../../shared/ui';
import { Act } from '../form';
import { AVAILABILITY, ESCALATION, label, TASK_STATUS, TASK_TYPE } from '../labels';
import { Facts, Mark, openable, PageHead, Section, useMore } from '../parts';
import { Ready } from '../state';
import { useUrl } from '../url';
import { MoveClient } from './MoveClient';

type State = EscalationDto['state'];
const why = (x: EscalationDto) =>
  x.reason === 'ACCEPT_TIMEOUT'
    ? 'Менеджер не взял задачу вовремя'
    : x.managerStatus === 'UNASSIGNED'
      ? 'У семьи нет менеджера'
      : `Менеджер: ${label(AVAILABILITY, x.managerStatus).text.toLowerCase()}`;

/** Question of the screen: which urgent tasks are left without a person. */
export function Escalations() {
  const url = useUrl();
  const { limit, more } = useMore();
  const state = (url.get('state') || 'OPEN') as State;
  const data = useData(`director/escalations?${state}&${limit}`, (o) =>
    listDirectorEscalations({ state, limit }, o),
  );
  const opened = data.data?.items.find((x) => x.escalationId === url.get('task'));
  return (
    <div className="stack">
      <PageHead
        title="Переданные задачи"
        text="Срочные задачи, которые менеджер не взял вовремя или не мог взять."
      />
      <div className="toolbar">
        <Segmented<State>
          label="Состояние"
          value={state}
          onChange={(v) => url.set({ state: v === 'OPEN' ? null : v, task: null })}
          options={[
            ['OPEN', 'Ждут решения'],
            ['ACCEPTED', 'Приняты'],
            ['CLOSED', 'Закрыты'],
          ]}
        />
      </div>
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
                      <th scope="col">Почему у вас</th>
                      <th scope="col">Передана</th>
                      <th scope="col">Состояние</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((x) => (
                      <tr
                        key={x.escalationId}
                        {...openable(() => url.set({ task: x.escalationId }))}
                      >
                        <td>
                          <Mark map={TASK_TYPE} code={x.taskType} />
                          <div>{x.title}</div>
                        </td>
                        <td>
                          <b>{x.studentName ?? x.leadName ?? '—'}</b>
                          <div className="muted">{x.primaryManagerName ?? 'без менеджера'}</div>
                        </td>
                        <td>{why(x)}</td>
                        <td className="num">{fmtDateTime(x.escalatedAt)}</td>
                        <td>
                          <Mark map={ESCALATION} code={x.state} />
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
                title={state === 'OPEN' ? 'Все задачи у менеджеров' : 'Здесь пусто'}
                text="Срочная задача появится здесь, если её никто не возьмёт."
              />
            </section>
          )
        }
      </Ready>
      {opened && <EscalationWindow of={opened} onClose={() => url.set({ task: null })} />}
    </div>
  );
}

function EscalationWindow({ of, onClose }: { of: EscalationDto; onClose: () => void }) {
  const client = of.studentId
    ? ({ id: of.studentId, kind: 'STUDENT' } as const)
    : of.leadId
      ? ({ id: of.leadId, kind: 'LEAD' } as const)
      : null;
  return (
    <Panel title={of.title} onClose={onClose}>
      <Section title={of.studentName ?? of.leadName ?? 'Семья'}>
        <span className="line">
          <Mark map={TASK_TYPE} code={of.taskType} />
          <Mark map={ESCALATION} code={of.state} />
        </span>
        <Facts
          of={[
            ['Почему у вас', why(of)],
            ['Менеджер', of.primaryManagerName],
            ['Нужно было взять до', fmtDateTime(of.acceptDueAt)],
            ['Передана вам', fmtDateTime(of.escalatedAt)],
            ['Приняли', of.acceptedAt && `${of.acceptedByName}, ${fmtDateTime(of.acceptedAt)}`],
            ['Задача', <Mark key="status" map={TASK_STATUS} code={of.taskStatus} />],
          ]}
        />
      </Section>
      {of.state !== 'CLOSED' && (
        <Section title="Что сделать">
          {of.taskStatus === 'IN_PROGRESS' ? (
            <p>Задача у менеджера. Она закроется, когда появится результат.</p>
          ) : (
            <>
              <p>
                Верните задачу менеджеру, который сейчас на смене. Если он не на связи, сначала
                передайте семью другому.
              </p>
              <Act
                label="Поручить менеджеру"
                button="Поручить"
                look="btn-dark btn-sm"
                run={(command) =>
                  command.run(
                    of.escalationId,
                    (o) => handBackDirectorEscalation(of.escalationId, {}, o),
                    'Задача у менеджера',
                  )
                }
              >
                <p>Менеджер этой семьи получит задачу сразу в работу.</p>
              </Act>
              {of.state === 'OPEN' && (
                <Act
                  label="Беру на себя"
                  button="Принять"
                  run={(command) =>
                    command.run(
                      of.escalationId,
                      (o) => acceptDirectorEscalation(of.escalationId, {}, o),
                      'Задача принята',
                    )
                  }
                >
                  <Notice tone="blue">
                    Вы отвечаете за задачу. Чтобы записать результат, поручите её потом менеджеру.
                  </Notice>
                </Act>
              )}
            </>
          )}
          {client && <MoveClient of={client} from={of.primaryManagerId} look="btn-ghost btn-sm" />}
        </Section>
      )}
    </Panel>
  );
}
