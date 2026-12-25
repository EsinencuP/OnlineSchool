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
  type StaffAccessDto,
  type StaffCardDto,
  type StaffInvitationDto,
  type StaffItemDto,
  type TeacherOnboardingDto,
} from '@online-school/api-contracts';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../../api/data';
import { fmtDateTime, fmtDay, plural } from '../../shared/format';
import { Avatar, Badge, Panel } from '../../shared/ui';
import { Act, Area, Input, Select } from '../form';
import { ACCESS, label } from '../labels';
import { Facts, Section, StartSteps, type StepRow } from '../parts';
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
  const name = card.data?.fullName;
  return (
    <Panel title={name ?? 'Сотрудник'} header={name && <Avatar name={name} />} onClose={onClose}>
      <Ready of={card}>
        {(x) => (
          <div className="window-cols">
            <div className="stack">
              {kind === 'TEACHER' ? (
                <Admission id={id} startsOn={access.data?.startsOn ?? null} />
              ) : (
                <Portfolio of={x} managers={managers} />
              )}
            </div>
            <div className="stack">
              {x.teacherLoad && (
                <Section title="Нагрузка">
                  <Facts
                    of={[
                      ['Учеников', x.teacherLoad.activeStudents],
                      ['Уроков на 7 дней', x.teacherLoad.lessonsNext7Days],
                      ['Всего будущих уроков', x.teacherLoad.futureLessons],
                    ]}
                  />
                  <Link className="link" to={`/director/finance?teacher=${id}`}>
                    Комиссия за месяц
                  </Link>
                </Section>
              )}
              <Ready of={access}>
                {(a) => <Access of={a} kind={kind} id={id} onInvited={onInvited} />}
              </Ready>
              <Employment of={x} kind={kind} />
            </div>
          </div>
        )}
      </Ready>
    </Panel>
  );
}

function Access({
  of,
  kind,
  id,
  onInvited,
}: {
  of: StaffAccessDto;
  kind: Kind;
  id: string;
  onInvited: (x: StaffInvitationDto) => void;
}) {
  const state = label(ACCESS, of.state);
  return (
    <Section title="Вход в кабинет">
      <span className="line">
        <Badge tone={state.tone}>{state.text}</Badge>
        <span>{of.email}</span>
      </span>
      <Facts
        of={[
          ...(of.invitationExpiresAt
            ? ([['Приглашение до', fmtDateTime(of.invitationExpiresAt)]] as [string, string][])
            : []),
          ['Подключился', of.joinedAt && fmtDay(of.joinedAt)],
          ['Последний вход', of.lastSeenAt && fmtDateTime(of.lastSeenAt)],
          ...(kind === 'TEACHER'
            ? ([['Первый рабочий день', of.startsOn && fmtDay(of.startsOn)]] as [
                string,
                string | null,
              ][])
            : []),
        ]}
      />
      {of.canInvite && (
        <Act
          label="Новое приглашение"
          button="Создать"
          run={async (command, input) => {
            const body = input.email ? { email: input.email } : {};
            const result = await command.run(body, (o) => reinviteDirectorStaff(kind, id, body, o));
            if (result) onInvited(result);
            return result;
          }}
        >
          <p>Прежняя ссылка перестанет работать.</p>
          <Input name="email" label="Почта" type="email" placeholder={of.email} />
        </Act>
      )}
    </Section>
  );
}

/** Families and requests of a manager: nobody is left without a responsible person. */
function Portfolio({ of, managers }: { of: StaffCardDto; managers: StaffItemDto[] }) {
  const [whole, setWhole] = useState(false);
  const { clients, managerLoad: load, id } = of;
  if (!load) return null;
  const shown = whole ? clients : clients.slice(0, 12);
  return (
    <>
      <Section title="Нагрузка">
        <Facts
          of={[
            ['Учеников', load.students],
            ['Заявок', load.leads],
            ['Открытых задач', load.openTasks],
            ['Не взяты вовремя', load.openEscalations],
          ]}
        />
      </Section>
      <Section title={`Портфель: ${clients.length}`}>
        {clients.length ? (
          <ul className="names clients">
            {shown.map((c) => (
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
        {clients.length > shown.length && (
          <button type="button" className="link" onClick={() => setWhole(true)}>
            Показать всех
          </button>
        )}
        {(clients.length > 0 || load.openTasks > 0) && (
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
              Перейдут все ученики и заявки, а с ними {load.openTasks}{' '}
              {plural(load.openTasks, 'открытая задача', 'открытые задачи', 'открытых задач')}.
            </p>
            <Select
              name="managerId"
              label="Кому"
              required
              options={managers
                .filter((m) => m.id !== id)
                .map((m) => [m.id, `${m.fullName}, учеников: ${m.managerLoad?.students ?? 0}`])}
            />
            <Input name="comment" label="Комментарий" minLength={3} maxLength={500} />
          </Act>
        )}
        {of.handovers.length > 0 && (
          <details className="more">
            <summary>История передач</summary>
            <ol className="history">
              {of.handovers.map((h) => (
                <li key={h.handoverId} className="history-item">
                  <b>
                    {h.fromManagerName ?? 'Без менеджера'}, теперь {h.toManagerName}
                  </b>
                  <span className="muted">
                    {fmtDateTime(h.handedOverAt)}, задач: {h.movedTasks}
                  </span>
                  {h.comment && <p>{h.comment}</p>}
                </li>
              ))}
            </ol>
          </details>
        )}
      </Section>
    </>
  );
}

function Employment({ of, kind }: { of: StaffCardDto; kind: Kind }) {
  const busy = of.clients.length > 0 || Boolean(of.teacherLoad?.futureLessons);
  return (
    <Section title="Работа в академии">
      {of.statusHistory.length > 0 && (
        <ol className="history">
          {of.statusHistory.map((h) => (
            <li key={h.changedAt} className="history-item">
              <b>{h.action === 'REACTIVATED' ? 'Доступ включён' : 'Доступ отключён'}</b>
              <span className="muted">
                {fmtDay(h.changedAt)}, {h.byDirectorName}
              </span>
              <p>{h.reason}</p>
            </li>
          ))}
        </ol>
      )}
      {of.active && busy && (
        <p className="muted">
          {of.managerLoad
            ? 'Отключить можно после передачи портфеля: семьи не остаются без ответственного.'
            : 'Отключить можно, когда не останется будущих уроков.'}
        </p>
      )}
      {of.active && !busy && (
        <Act
          label="Отключить"
          button="Отключить доступ"
          tone="btn-danger"
          run={(command, input) => {
            const body = { reason: input.reason ?? '' };
            return command.run(
              body,
              (o) => deactivateDirectorStaff(kind, of.id, body, o),
              'Доступ отключён',
            );
          }}
        >
          <Area name="reason" label="Причина" required minLength={3} maxLength={500} />
        </Act>
      )}
      {!of.active && (
        <Act
          label="Включить снова"
          button="Включить"
          run={(command, input) => {
            const body = { reason: input.reason ?? '' };
            return command.run(
              body,
              (o) => reactivateDirectorStaff(kind, of.id, body, o),
              'Доступ включён',
            );
          }}
        >
          <Area name="reason" label="Причина" required minLength={3} maxLength={500} />
        </Act>
      )}
    </Section>
  );
}

const waits = (all: { state: string }[]) => all.some((x) => x.state === 'PENDING');

/** Everything that opens the first lesson: checked papers, contract, rules, key and the decision. */
function Admission({ id, startsOn }: { id: string; startsOn: string | null }) {
  const data = useData(`teachers/${id}/onboarding`, (o) => getTeacherOnboarding(id, o));
  return (
    <Ready of={data} rows={5}>
      {(x) => {
        const lacks = (code: TeacherOnboardingDto['missing'][number]) => x.missing.includes(code);
        const paper = (code: TeacherOnboardingDto['missing'][number], all: { state: string }[]) =>
          !lacks(code)
            ? 'Проверено'
            : waits(all)
              ? 'Ждёт вашей проверки'
              : 'Преподаватель ещё не прислал';
        const steps: StepRow[] = [
          [
            'Статус исполнителя',
            paper('EXECUTOR_STATUS', x.executorStatuses),
            !lacks('EXECUTOR_STATUS'),
            waits(x.executorStatuses),
          ],
          [
            'Счёт для оплаты уроков',
            paper('REQUISITES', x.requisites),
            !lacks('REQUISITES'),
            waits(x.requisites),
          ],
          ['Договор', lacks('CONTRACT') ? 'Ещё не подписан' : 'Действует', !lacks('CONTRACT')],
          ['Регламент', lacks('RULES') ? 'Ещё не принят' : 'Принят', !lacks('RULES')],
          [
            'Ключ входа',
            lacks('SECOND_FACTOR') ? 'Ещё не создан' : 'Создан',
            !lacks('SECOND_FACTOR'),
          ],
        ];
        return (
          <>
            <Section title="Допуск к урокам">
              {x.admitted ? (
                <span className="line">
                  <Badge tone="teal">Допущен</Badge>
                  <span>{x.admittedAt ? fmtDay(x.admittedAt) : 'до новых правил'}</span>
                </span>
              ) : (
                <StartSteps of={steps} />
              )}
              {!x.admitted && !x.missing.length && (
                <Act
                  label="Допустить к урокам"
                  button="Допустить"
                  look="btn-dark"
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
            {x.executorStatuses.length > 0 && (
              <Section title="Статус исполнителя">
                {x.executorStatuses.map((s) => (
                  <ExecutorStatusView key={s.id} of={s} teacherId={id}>
                    {s.state === 'PENDING' && (
                      <Decision
                        send={(command, body) =>
                          command.run(
                            body,
                            (o) => decideExecutorStatus(id, s.id, body, o),
                            'Записано',
                          )
                        }
                        checkDate
                      />
                    )}
                  </ExecutorStatusView>
                ))}
              </Section>
            )}
            {x.requisites.length > 0 && (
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
              </Section>
            )}
          </>
        );
      }}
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
