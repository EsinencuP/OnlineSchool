import {
  createTeacherCandidate,
  decideTeacherCandidate,
  inviteDirectorStaff,
  listDirectorStaff,
  listSubjects,
  listTeacherCandidates,
  recordCandidateStep,
  type CandidateDto,
  type StaffInvitationDto,
  type StaffItemDto,
} from '@online-school/api-contracts';
import { Search } from 'lucide-react';
import { useState } from 'react';
import { useData } from '../../api/data';
import { Segmented, SortTh, useSort } from '../../shared/analytics';
import { fmtDay } from '../../shared/format';
import { Avatar, Badge, Empty, Panel } from '../../shared/ui';
import { Act, Area, Input, Select, type Values } from '../form';
import { AVAILABILITY, CANDIDATE, CANDIDATE_STEP, label } from '../labels';
import { copyText, Facts, openable, PageHead, Section } from '../parts';
import { Ready } from '../state';
import { useUrl } from '../url';
import { StaffPanel } from './StaffPanel';

type Tab = 'managers' | 'teachers' | 'candidates';

/** Question of the screen: who works, with what load, and who is on the way in or out. */
export function Team() {
  const url = useUrl();
  const tab = (url.get('tab') || 'managers') as Tab;
  const staff = useData('director/staff', (o) => listDirectorStaff(undefined, o));
  const [invitation, setInvitation] = useState<StaffInvitationDto>();
  const match = (name: string) => name.toLowerCase().includes(url.get('q').trim().toLowerCase());
  const [kind, id] = url.get('person').split(':');
  const close = () => url.set({ person: null });

  return (
    <div className="stack">
      <PageHead title="Команда" text="Нагрузка, доступ и путь от кандидата до работы.">
        <InviteForm onInvited={setInvitation} />
      </PageHead>
      <div className="toolbar">
        <Segmented<Tab>
          label="Раздел"
          value={tab}
          onChange={(v) => url.set({ tab: v === 'managers' ? null : v, person: null })}
          options={[
            ['managers', 'Менеджеры'],
            ['teachers', 'Преподаватели'],
            ['candidates', 'Кандидаты'],
          ]}
        />
        <span className="grow" />
        <label className="filter-search">
          <Search size={14} aria-hidden="true" />
          <span className="sr-only">Поиск по имени</span>
          <input
            value={url.get('q')}
            placeholder="Поиск по имени"
            onChange={(e) => url.set({ q: e.target.value || null })}
          />
        </label>
      </div>
      {tab === 'candidates' ? (
        <Candidates match={match} onInvited={setInvitation} />
      ) : (
        <Ready of={staff}>
          {({ items }) => (
            <People
              kind={tab === 'managers' ? 'MANAGER' : 'TEACHER'}
              rows={items.filter((x) => match(x.fullName))}
              open={(x) => url.set({ person: `${x.kind}:${x.id}` })}
            />
          )}
        </Ready>
      )}
      {id && (kind === 'MANAGER' || kind === 'TEACHER') && (
        <StaffPanel
          kind={kind}
          id={id}
          managers={(staff.data?.items ?? []).filter((x) => x.kind === 'MANAGER' && x.active)}
          onClose={close}
          onInvited={setInvitation}
        />
      )}
      {invitation && (
        <InvitationLink invitation={invitation} onClose={() => setInvitation(undefined)} />
      )}
    </div>
  );
}

function InviteForm({ onInvited }: { onInvited: (x: StaffInvitationDto) => void }) {
  return (
    <Act
      label="Пригласить менеджера"
      button="Создать приглашение"
      look="btn-dark"
      run={async (command, input) => {
        const body = {
          kind: 'MANAGER' as const,
          fullName: input.fullName ?? '',
          email: input.email ?? '',
          ...(input.phone ? { phone: input.phone } : {}),
        };
        const result = await command.run(body, (o) => inviteDirectorStaff(body, o));
        if (result) onInvited(result);
        return result;
      }}
    >
      <Input name="fullName" label="Имя и фамилия" required minLength={2} maxLength={200} />
      <Input name="email" label="Почта" type="email" required />
      <Input name="phone" label="Телефон" type="tel" placeholder="+373…" />
    </Act>
  );
}

function InvitationLink({
  invitation,
  onClose,
}: {
  invitation: StaffInvitationDto;
  onClose: () => void;
}) {
  const link = invitation.token
    ? `${window.location.origin}/invite#${encodeURIComponent(invitation.token)}`
    : null;
  return (
    <Panel title="Приглашение готово" variant="modal" onClose={onClose}>
      {link ? (
        <>
          <p>
            Передайте ссылку лично тому, кого пригласили ({invitation.email}). Она показана один раз
            и действует 72 часа.
          </p>
          <code className="secret">{link}</code>
          <button type="button" className="btn btn-dark" onClick={() => void copyText(link)}>
            Скопировать ссылку
          </button>
        </>
      ) : (
        <p>
          Приглашение уже создано раньше, а ссылка показывается один раз. Если она потеряна,
          создайте новое приглашение в карточке сотрудника.
        </p>
      )}
    </Panel>
  );
}

const COLUMNS = {
  MANAGER: [
    ['students', 'Ученики'],
    ['leads', 'Заявки'],
    ['openTasks', 'Открытые задачи'],
    ['openEscalations', 'Не приняты вовремя'],
  ],
  TEACHER: [
    ['activeStudents', 'Ученики'],
    ['lessonsNext7Days', 'Уроки за 7 дней'],
    ['futureLessons', 'Все будущие уроки'],
  ],
} as const;
const load = (x: StaffItemDto, key: string): number =>
  ({ ...x.managerLoad, ...x.teacherLoad })[key as 'students'] ?? 0;

function People({
  kind,
  rows,
  open,
}: {
  kind: 'MANAGER' | 'TEACHER';
  rows: StaffItemDto[];
  open: (x: StaffItemDto) => void;
}) {
  const columns = COLUMNS[kind];
  const { sorted, sort, toggle } = useSort<StaffItemDto, string>(
    rows.filter((x) => x.kind === kind),
    { key: 'name', dir: 'asc' },
    (x, key) => (key === 'name' ? x.fullName : load(x, key)),
  );
  if (!sorted.length)
    return (
      <section className="card">
        <Empty title="Никого нет" text="Измените поиск или пригласите сотрудника." />
      </section>
    );
  return (
    <div className="table-wrap boxed">
      <table>
        <thead>
          <tr>
            <SortTh k="name" sort={sort} onSort={toggle}>
              {kind === 'MANAGER' ? 'Менеджер' : 'Преподаватель'}
            </SortTh>
            <th scope="col">Состояние</th>
            {columns.map(([key, title]) => (
              <SortTh key={key} k={key} sort={sort} onSort={toggle} align="r">
                {title}
              </SortTh>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((x) => {
            const status = !x.active
              ? { text: 'Отключён', tone: 'neutral' as const }
              : x.managerLoad
                ? label(AVAILABILITY, x.managerLoad.availability)
                : { text: 'Работает', tone: 'teal' as const };
            return (
              <tr key={x.id} {...openable(() => open(x))}>
                <td>
                  <span className="cell-person">
                    <Avatar name={x.fullName} />
                    <b>{x.fullName}</b>
                  </span>
                </td>
                <td>
                  <Badge tone={status.tone}>{status.text}</Badge>
                </td>
                {columns.map(([key]) => (
                  <td key={key} className="r num">
                    {key === 'openEscalations' && load(x, key) ? (
                      <span className="neg">{load(x, key)}</span>
                    ) : (
                      load(x, key)
                    )}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Candidates({
  match,
  onInvited,
}: {
  match: (name: string) => boolean;
  onInvited: (x: StaffInvitationDto) => void;
}) {
  const list = useData('teacher-candidates', (o) => listTeacherCandidates(undefined, o));
  const url = useUrl();
  const opened = list.data?.items.find((x) => x.id === url.get('candidate'));
  return (
    <>
      <CandidateForm />
      <Ready of={list}>
        {({ items }) => {
          const rows = items.filter((x) => match(x.fullName));
          return rows.length ? (
            <div className="table-wrap boxed">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Кандидат</th>
                    <th scope="col">Предметы</th>
                    <th scope="col">Пройдено</th>
                    <th scope="col">Решение</th>
                    <th scope="col">Ведёт</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((x) => (
                    <tr key={x.id} {...openable(() => url.set({ candidate: x.id }))}>
                      <td>
                        <b>{x.fullName}</b>
                      </td>
                      <td>{x.subjects.map((s) => s.name).join(', ')}</td>
                      <td className="num">{passed(x)} из 3</td>
                      <td>
                        <Badge tone={label(CANDIDATE, x.status).tone}>
                          {label(CANDIDATE, x.status).text}
                        </Badge>
                      </td>
                      <td>{x.responsibleName}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <section className="card">
              <Empty title="Кандидатов нет" text="Добавьте человека, который хочет преподавать." />
            </section>
          );
        }}
      </Ready>
      {opened && (
        <CandidatePanel
          of={opened}
          onClose={() => url.set({ candidate: null })}
          onInvited={onInvited}
        />
      )}
    </>
  );
}

/** The last result of each step counts, like on the server. */
const passed = (x: CandidateDto) =>
  Object.keys(CANDIDATE_STEP).filter((step) => {
    const all = x.steps.filter((s) => s.step === step);
    return all.sort((a, b) => a.heldAt.localeCompare(b.heldAt)).at(-1)?.passed;
  }).length;

function CandidateForm() {
  const options = useData('subjects', (o) => listSubjects(o));
  return (
    <Act
      label="Добавить кандидата"
      button="Добавить"
      run={(command, input, form) => {
        const body = {
          fullName: input.fullName ?? '',
          email: input.email ?? '',
          ...(input.phone ? { phone: input.phone } : {}),
          ...(input.experience ? { experience: input.experience } : {}),
          subjectIds: new FormData(form).getAll('subject').map(String),
        };
        return command.run(body, (o) => createTeacherCandidate(body, o), 'Кандидат добавлен');
      }}
    >
      <div className="form-row">
        <Input name="fullName" label="Имя и фамилия" required minLength={2} maxLength={200} />
        <Input name="email" label="Почта" type="email" required />
      </div>
      <Input name="phone" label="Телефон" type="tel" placeholder="+373…" />
      <fieldset className="checks">
        <legend>Предметы</legend>
        {options.data?.items
          .filter((x) => !x.closedAt)
          .map((x) => (
            <label className="check" key={x.id}>
              <input type="checkbox" name="subject" value={x.id} />
              <span>{x.name}</span>
            </label>
          ))}
      </fieldset>
      <Area name="experience" label="Опыт" maxLength={2000} />
    </Act>
  );
}

export function CandidatePanel({
  of,
  onClose,
  onInvited,
}: {
  of: CandidateDto;
  onClose: () => void;
  onInvited?: (x: StaffInvitationDto) => void;
}) {
  const decide = (decision: 'ACCEPTED' | 'REJECTED', input: Values) => ({
    decision,
    ...(input.reason ? { reason: input.reason } : {}),
  });
  return (
    <Panel title={of.fullName} onClose={onClose}>
      <Section title="О кандидате">
        <Facts
          of={[
            ['Почта', of.email],
            ['Телефон', of.phone],
            ['Предметы', of.subjects.map((x) => x.name).join(', ')],
            ['Опыт', of.experience],
            ['Решение', of.decisionReason],
          ]}
        />
      </Section>
      <Section title={`Шаги: пройдено ${passed(of)} из 3`}>
        {of.steps.map((x) => (
          <div key={x.step + x.heldAt} className="line">
            <Badge tone={x.passed ? 'teal' : 'coral'}>{x.passed ? 'Пройден' : 'Не пройден'}</Badge>
            <span>
              <b>{CANDIDATE_STEP[x.step]}</b>, {fmtDay(x.heldAt)}. {x.note}
            </span>
          </div>
        ))}
        {of.status === 'OPEN' && (
          <Act
            label="Записать итог шага"
            button="Записать"
            run={(command, input) => {
              const body = {
                step: input.step as 'DOCUMENTS',
                passed: input.passed === 'yes',
                note: input.note ?? '',
                heldAt: new Date(input.heldAt ?? '').toISOString(),
              };
              return command.run(body, (o) => recordCandidateStep(of.id, body, o), 'Итог записан');
            }}
          >
            <Select name="step" label="Шаг" options={Object.entries(CANDIDATE_STEP)} />
            <Select
              name="passed"
              label="Итог"
              options={[
                ['yes', 'Пройден'],
                ['no', 'Не пройден'],
              ]}
            />
            <Input name="heldAt" label="Когда прошёл" type="datetime-local" required />
            <Area name="note" label="Вывод" required minLength={5} maxLength={1000} />
          </Act>
        )}
      </Section>
      {onInvited && of.status === 'OPEN' && (
        <Section title="Решение руководителя">
          <div className="form-actions">
            <Act
              label="Принять"
              button="Принять кандидата"
              look="btn-dark btn-sm"
              run={(command, input) => {
                const body = decide('ACCEPTED', input);
                return command.run(body, (o) => decideTeacherCandidate(of.id, body, o), 'Принят');
              }}
            >
              <Area name="reason" label="Комментарий" maxLength={500} />
            </Act>
            <Act
              label="Отказать"
              button="Отказать"
              tone="btn-danger"
              run={(command, input) => {
                const body = decide('REJECTED', input);
                return command.run(
                  body,
                  (o) => decideTeacherCandidate(of.id, body, o),
                  'Отказ записан',
                );
              }}
            >
              <Area name="reason" label="Причина" required minLength={5} maxLength={500} />
            </Act>
          </div>
        </Section>
      )}
      {onInvited && of.status === 'ACCEPTED' && !of.teacherId && (
        <Section title="Кабинет преподавателя">
          <Act
            label="Пригласить в кабинет"
            button="Создать приглашение"
            look="btn-dark btn-sm"
            run={async (command) => {
              const body = {
                kind: 'TEACHER' as const,
                fullName: of.fullName,
                email: of.email,
                ...(of.phone ? { phone: of.phone } : {}),
                candidateId: of.id,
              };
              const result = await command.run(body, (o) => inviteDirectorStaff(body, o));
              if (result) onInvited(result);
              return result;
            }}
          >
            <p>Приглашение уйдёт на {of.email}. Дальше преподаватель сам заполнит документы.</p>
          </Act>
        </Section>
      )}
    </Panel>
  );
}
