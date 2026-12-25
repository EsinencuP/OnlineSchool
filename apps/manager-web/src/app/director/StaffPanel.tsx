import {
  admitTeacher,
  deactivateDirectorStaff,
  decideExecutorStatus,
  decideRequisites,
  getDirectorStaffAccess,
  getDirectorStaffCard,
  getTeacherOnboarding,
  handOverDirectorPortfolio,
  reactivateDirectorStaff,
  reinviteDirectorStaff,
  startDirectorTeacher,
  type StaffInvitationDto,
  type StaffItemDto,
} from '@online-school/api-contracts';
import { useData } from '../../api/data';
import { fmtDateTime, fmtDay, plural } from '../../shared/format';
import { Badge, Panel } from '../../shared/ui';
import { Act, Area, Input, Select } from '../form';
import { ACCESS, ADMISSION, label } from '../labels';
import { Facts, Section } from '../parts';
import { Ready } from '../state';
import { MoveClient } from './MoveClient';
import { ExecutorStatusView, RequisitesView } from '../teacher/Papers';

type Kind = 'MANAGER' | 'TEACHER';

export function StaffPanel({
  kind,
  id,
  managers,
  onClose,
  onInvited,
}: {
  kind: Kind;
  id: string;
  managers: StaffItemDto[];
  onClose: () => void;
  onInvited: (x: StaffInvitationDto) => void;
}) {
  const card = useData(`director/staff/${kind}/${id}`, (o) => getDirectorStaffCard(kind, id, o));
  const access = useData(`director/staff/${kind}/${id}/access`, (o) =>
    getDirectorStaffAccess(kind, id, o),
  );
  return (
    <Panel title={card.data?.fullName ?? 'Сотрудник'} onClose={onClose}>
      <Ready of={access}>
        {(x) => (
          <Section title="Доступ в кабинет">
            <div className="line">
              <Badge tone={label(ACCESS, x.state).tone}>{label(ACCESS, x.state).text}</Badge>
              <span>{x.email}</span>
            </div>
            <Facts
              of={[
                [
                  'Приглашение до',
                  x.invitationExpiresAt ? fmtDateTime(x.invitationExpiresAt) : null,
                ],
                ['Подключился', x.joinedAt ? fmtDay(x.joinedAt) : null],
                ['Заходил последний раз', x.lastSeenAt ? fmtDateTime(x.lastSeenAt) : null],
                ...(kind === 'TEACHER'
                  ? [['Первый рабочий день', x.startsOn ? fmtDay(x.startsOn) : null] as const]
                  : []),
              ].map(([name, value]) => [name as string, value])}
            />
            {x.canInvite && (
              <Act
                label="Новое приглашение"
                button="Создать"
                run={async (command, input) => {
                  const body = input.email ? { email: input.email } : {};
                  const result = await command.run(body, (o) =>
                    reinviteDirectorStaff(kind, id, body, o),
                  );
                  if (result) onInvited(result);
                  return result;
                }}
              >
                <p>Прежняя ссылка перестанет работать.</p>
                <Input name="email" label="Почта" type="email" placeholder={x.email} />
              </Act>
            )}
          </Section>
        )}
      </Ready>
      {kind === 'TEACHER' && <Admission id={id} startsOn={access.data?.startsOn ?? null} />}
      <Ready of={card}>
        {(x) => (
          <>
            {x.managerLoad && (
              <Section title={`Портфель: ${x.clients.length}`}>
                {x.clients.length ? (
                  <ul className="names clients">
                    {x.clients.map((c) => (
                      <li key={c.id}>
                        {c.name}
                        {c.kind === 'LEAD' && <Badge tone="yellow">заявка</Badge>}
                        <MoveClient of={c} from={id} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted">Нет ни учеников, ни заявок.</p>
                )}
                {(x.clients.length > 0 || x.managerLoad.openTasks > 0) && (
                  <Act
                    label="Передать портфель"
                    button="Передать всё"
                    look="btn-dark btn-sm"
                    run={(command, input) => {
                      const body = {
                        managerId: input.managerId ?? '',
                        ...(input.comment ? { comment: input.comment } : {}),
                      };
                      return command.run(
                        body,
                        (o) => handOverDirectorPortfolio(id, body, o),
                        'Портфель передан',
                      );
                    }}
                  >
                    <p>
                      Перейдут все ученики и заявки, а с ними {x.managerLoad.openTasks}{' '}
                      {plural(
                        x.managerLoad.openTasks,
                        'открытая задача',
                        'открытые задачи',
                        'открытых задач',
                      )}
                      .
                    </p>
                    <Select
                      name="managerId"
                      label="Кому"
                      required
                      options={managers
                        .filter((m) => m.id !== id)
                        .map((m) => [
                          m.id,
                          `${m.fullName}, учеников: ${m.managerLoad?.students ?? 0}`,
                        ])}
                    />
                    <Input name="comment" label="Комментарий" minLength={3} maxLength={500} />
                  </Act>
                )}
              </Section>
            )}
            <Section title="Работа в академии">
              {x.statusHistory.map((h) => (
                <div key={h.changedAt} className="line">
                  <Badge tone={h.action === 'REACTIVATED' ? 'teal' : 'neutral'}>
                    {h.action === 'REACTIVATED' ? 'Включён' : 'Отключён'}
                  </Badge>
                  <span>
                    {fmtDay(h.changedAt)}, {h.byDirectorName}: {h.reason}
                  </span>
                </div>
              ))}
              {x.active ? (
                <>
                  {x.clients.length > 0 || x.teacherLoad?.futureLessons ? (
                    <p className="muted">
                      {x.managerLoad
                        ? 'Отключить можно после передачи портфеля: ученики не остаются без ответственного.'
                        : `Отключить можно, когда не останется будущих уроков. Сейчас их ${x.teacherLoad?.futureLessons}.`}
                    </p>
                  ) : (
                    <Act
                      label="Отключить"
                      button="Отключить доступ"
                      tone="btn-danger"
                      run={(command, input) => {
                        const body = { reason: input.reason ?? '' };
                        return command.run(
                          body,
                          (o) => deactivateDirectorStaff(kind, id, body, o),
                          'Доступ отключён',
                        );
                      }}
                    >
                      <Area name="reason" label="Причина" required minLength={3} maxLength={500} />
                    </Act>
                  )}
                </>
              ) : (
                <Act
                  label="Включить снова"
                  button="Включить"
                  run={(command, input) => {
                    const body = { reason: input.reason ?? '' };
                    return command.run(
                      body,
                      (o) => reactivateDirectorStaff(kind, id, body, o),
                      'Доступ включён',
                    );
                  }}
                >
                  <Area name="reason" label="Причина" required minLength={3} maxLength={500} />
                </Act>
              )}
            </Section>
          </>
        )}
      </Ready>
    </Panel>
  );
}

/** Everything that opens the first lesson: checked papers, contract, rules, key and the decision. */
function Admission({ id, startsOn }: { id: string; startsOn: string | null }) {
  const data = useData(`teachers/${id}/onboarding`, (o) => getTeacherOnboarding(id, o));
  return (
    <Ready of={data}>
      {(x) => (
        <>
          <Section title="Допуск к урокам">
            {x.admitted ? (
              <div className="line">
                <Badge tone="teal">Допущен</Badge>
                <span>{x.admittedAt ? fmtDay(x.admittedAt) : 'до новых правил'}</span>
              </div>
            ) : x.missing.length ? (
              <p>Не хватает: {x.missing.map((m) => ADMISSION[m] ?? m).join(', ')}.</p>
            ) : (
              <Act
                label="Допустить к урокам"
                button="Допустить"
                look="btn-dark btn-sm"
                run={(command, input) => {
                  const body = input.note ? { note: input.note } : {};
                  return command.run(
                    body,
                    (o) => admitTeacher(id, body, o),
                    'Преподаватель допущен',
                  );
                }}
              >
                <Input name="note" label="Комментарий" maxLength={500} />
              </Act>
            )}
            {!startsOn && x.admitted && (
              <Act
                label="Записать первый рабочий день"
                button="Записать"
                run={(command, input) => {
                  const body = { startsOn: input.startsOn ?? '', basis: input.basis ?? '' };
                  return command.run(
                    body,
                    (o) => startDirectorTeacher(id, body, o),
                    'Дата записана',
                  );
                }}
              >
                <p>От этой даты считается стаж. Исправить её потом нельзя.</p>
                <Input name="startsOn" label="Дата" type="date" required />
                <Input name="basis" label="Основание" required minLength={5} maxLength={500} />
              </Act>
            )}
          </Section>
          <Section title="Статус исполнителя">
            {x.executorStatuses.map((s) => (
              <ExecutorStatusView key={s.id} of={s} teacherId={id}>
                {s.state === 'PENDING' && (
                  <Decision
                    send={(command, body) =>
                      command.run(body, (o) => decideExecutorStatus(id, s.id, body, o), 'Записано')
                    }
                    checkDate
                  />
                )}
              </ExecutorStatusView>
            ))}
            {!x.executorStatuses.length && <p className="muted">Преподаватель ещё не прислал.</p>}
          </Section>
          <Section title="Счёт для оплаты уроков">
            {x.requisites.map((r) => (
              <RequisitesView key={r.id} of={r}>
                {r.state === 'PENDING' && (
                  <Decision
                    blocked={
                      r.teacherConfirmedAt
                        ? undefined
                        : 'Счёт внёс сотрудник. Подтвердить его можно после того, как преподаватель сам согласится с ним в своём кабинете.'
                    }
                    send={(command, { decision, reason }) => {
                      const body = { decision, ...(reason ? { reason } : {}) };
                      return command.run(
                        body,
                        (o) => decideRequisites(id, r.id, body, o),
                        'Записано',
                      );
                    }}
                  />
                )}
              </RequisitesView>
            ))}
            {!x.requisites.length && <p className="muted">Преподаватель ещё не прислал.</p>}
          </Section>
        </>
      )}
    </Ready>
  );
}

type Verdict = { decision: 'VERIFIED' | 'REJECTED'; reason?: string; checkDueOn?: string };
function Decision({
  send,
  checkDate,
  blocked,
}: {
  send: (
    command: Parameters<Parameters<typeof Act>[0]['run']>[0],
    body: Verdict,
  ) => Promise<unknown>;
  checkDate?: boolean;
  blocked?: string | undefined;
}) {
  return (
    <>
      {blocked && <p className="muted">{blocked}</p>}
      <div className="form-actions">
        {!blocked && (
          <Act
            label="Подтвердить"
            look="btn-dark btn-sm"
            run={(command, input) =>
              send(command, {
                decision: 'VERIFIED',
                ...(input.checkDueOn ? { checkDueOn: input.checkDueOn } : {}),
              })
            }
          >
            {checkDate && <Input name="checkDueOn" label="Проверить снова" type="date" required />}
          </Act>
        )}
        <Act
          label="Отклонить"
          tone="btn-danger"
          run={(command, input) =>
            send(command, { decision: 'REJECTED', reason: input.reason ?? '' })
          }
        >
          <Area name="reason" label="Что исправить" required minLength={5} maxLength={500} />
        </Act>
      </div>
    </>
  );
}
