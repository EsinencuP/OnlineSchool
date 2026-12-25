import {
  createTeacherCandidate,
  decideTeacherCandidate,
  inviteDirectorStaff,
  listSubjects,
  recordCandidateStep,
  type CandidateDto,
  type ManagerLoadDto,
  type StaffInvitationDto,
  type StaffItemDto,
  type TeacherLoadDto,
} from '@online-school/api-contracts';
import { Circle, CircleCheck, CircleX } from 'lucide-react';
import { useState } from 'react';
import { useData } from '../../api/data';
import { Segmented, SortTh, useSort } from '../../shared/analytics';
import { fmtDateTime, fromSchoolInput } from '../../shared/format';
import { Avatar, Badge, Bar, Empty, Panel } from '../../shared/ui';
import { Act, Area, Input, Select, type Values } from '../form';
import { AVAILABILITY, CANDIDATE, CANDIDATE_STEP } from '../labels';
import { copyText, Facts, Mark, openable, PageHead, SearchField, Section } from '../parts';
import { Ready } from '../state';
import { useUrl } from '../url';
import {
  managersOf,
  paperWork,
  passed,
  stepResult,
  STEPS,
  teachersOf,
  useCandidates,
  useOnboarding,
  useStaff,
} from './data';
import { StaffPanel } from './StaffPanel';

type Tab = 'managers' | 'teachers' | 'candidates';

/** Question of the page: who works, with what load, and who is on the way in or out. */
export function Team() {
  const url = useUrl();
  const tab = (url.get('tab') || 'managers') as Tab;
  const staff = useStaff();
  const candidates = useCandidates();
  const [invitation, setInvitation] = useState<StaffInvitationDto>();
  const match = (name: string) => name.toLowerCase().includes(url.get('q').trim().toLowerCase());
  const [kind, id] = url.get('person').split(':');
  const people = staff.data?.items ?? [];
  const working = (all: StaffItemDto[]) => all.filter((x) => x.active).length;
  return (
    <>
      <PageHead title="Команда" text="Нагрузка, доступ и путь от кандидата до работы.">
        {tab === 'managers' && <InviteForm onInvited={setInvitation} />}
        {tab === 'candidates' && <CandidateForm />}
      </PageHead>
      <section className="card section">
        <div className="toolbar">
          <Segmented<Tab>
            label="Раздел"
            value={tab}
            onChange={(v) => url.set({ tab: v === 'managers' ? null : v, person: null })}
            options={[
              ['managers', 'Менеджеры', staff.data && working(managersOf(people))],
              ['teachers', 'Преподаватели', staff.data && working(teachersOf(people))],
              [
                'candidates',
                'Кандидаты',
                candidates.data?.items.filter((x) => x.status === 'OPEN').length,
              ],
            ]}
          />
          <span className="grow" />
          <SearchField text="Поиск по имени" />
        </div>
        {tab === 'candidates' ? (
          <Candidates match={match} onInvited={setInvitation} />
        ) : (
          <Ready of={staff}>
            {({ items }) => {
              const rows = items.filter((x) => match(x.fullName));
              const open = (x: StaffItemDto) => url.set({ person: `${x.kind}:${x.id}` });
              return tab === 'managers' ? (
                <Managers rows={managersOf(rows)} open={open} />
              ) : (
                <Teachers rows={teachersOf(rows)} all={items} open={open} />
              );
            }}
          </Ready>
        )}
      </section>
      {id && (kind === 'MANAGER' || kind === 'TEACHER') && (
        <StaffPanel
          kind={kind}
          id={id}
          managers={managersOf(people).filter((x) => x.active)}
          onClose={() => url.set({ person: null })}
          onInvited={setInvitation}
        />
      )}
      {invitation && (
        <InvitationLink invitation={invitation} onClose={() => setInvitation(undefined)} />
      )}
    </>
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

const Nobody = () => (
  <Empty mood="search" title="Никого нет" text="Измените поиск или пригласите сотрудника." />
);

/** A number with its bar: the longest bar in the column is the most loaded person. */
function Load({ value, max, color }: { value: number; max: number; color: string }) {
  return (
    <span className="load">
      <b className="num">{value}</b>
      <Bar value={value} max={max} color={color} />
    </span>
  );
}

type ManagerColumn = 'name' | keyof Omit<ManagerLoadDto, 'availability'>;
const managerValue = (x: StaffItemDto, key: ManagerColumn) =>
  key === 'name' ? x.fullName : (x.managerLoad?.[key] ?? 0);
function Managers({ rows, open }: { rows: StaffItemDto[]; open: (x: StaffItemDto) => void }) {
  const { sorted, sort, toggle } = useSort(
    rows,
    { key: 'name' as ManagerColumn, dir: 'asc' },
    managerValue,
  );
  if (!rows.length) return <Nobody />;
  const max = (key: ManagerColumn) => Math.max(...rows.map((x) => Number(managerValue(x, key))));
  return (
    <div className="table-wrap">
      <table className="data cards">
        <thead>
          <tr>
            <SortTh k="name" sort={sort} onSort={toggle}>
              Менеджер
            </SortTh>
            <SortTh k="students" sort={sort} onSort={toggle}>
              Ученики
            </SortTh>
            <SortTh k="leads" sort={sort} onSort={toggle}>
              Заявки
            </SortTh>
            <SortTh k="openTasks" sort={sort} onSort={toggle}>
              Открытые задачи
            </SortTh>
            <SortTh k="openEscalations" sort={sort} onSort={toggle}>
              Не взяты вовремя
            </SortTh>
            <th scope="col">Сейчас</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((x) => (
            <tr key={x.id} {...openable(() => open(x))}>
              <td className="cell-main">
                <span className="cell-person">
                  <Avatar name={x.fullName} />
                  <b>{x.fullName}</b>
                </span>
              </td>
              <td data-label="Ученики">
                <Load
                  value={x.managerLoad?.students ?? 0}
                  max={max('students')}
                  color="var(--blue)"
                />
              </td>
              <td data-label="Заявки">
                <Load value={x.managerLoad?.leads ?? 0} max={max('leads')} color="var(--yellow)" />
              </td>
              <td data-label="Открытые задачи">
                <Load
                  value={x.managerLoad?.openTasks ?? 0}
                  max={max('openTasks')}
                  color="var(--violet)"
                />
              </td>
              <td data-label="Не взяты вовремя" className="num">
                {x.managerLoad?.openEscalations ? (
                  <Badge tone="coral">{x.managerLoad.openEscalations}</Badge>
                ) : (
                  <span className="muted">нет</span>
                )}
              </td>
              <td className="cell-act">
                {x.active && x.managerLoad ? (
                  <Mark map={AVAILABILITY} code={x.managerLoad.availability} />
                ) : (
                  <Badge tone="neutral">Отключён</Badge>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type TeacherColumn = 'name' | keyof TeacherLoadDto;
const teacherValue = (x: StaffItemDto, key: TeacherColumn) =>
  key === 'name' ? x.fullName : (x.teacherLoad?.[key] ?? 0);
function Teachers({
  rows,
  all,
  open,
}: {
  rows: StaffItemDto[];
  all: StaffItemDto[];
  open: (x: StaffItemDto) => void;
}) {
  const papers = useOnboarding(all);
  const { sorted, sort, toggle } = useSort(
    rows,
    { key: 'name' as TeacherColumn, dir: 'asc' },
    teacherValue,
  );
  if (!rows.length) return <Nobody />;
  const max = (key: TeacherColumn) => Math.max(...rows.map((x) => Number(teacherValue(x, key))));
  const state = (x: StaffItemDto) => {
    if (!x.active) return <Badge tone="neutral">Отключён</Badge>;
    const own = papers.data?.find((p) => p.id === x.id);
    if (!own) return <span className="muted">—</span>;
    const { check, admit } = paperWork(own);
    if (check) return <Badge tone="yellow">Проверить документы</Badge>;
    if (admit) return <Badge tone="blue">Можно допустить</Badge>;
    return own.admitted ? (
      <Badge tone="teal">Ведёт уроки</Badge>
    ) : (
      <Badge tone="neutral">Собирает документы</Badge>
    );
  };
  return (
    <div className="table-wrap">
      <table className="data cards">
        <thead>
          <tr>
            <SortTh k="name" sort={sort} onSort={toggle}>
              Преподаватель
            </SortTh>
            <SortTh k="activeStudents" sort={sort} onSort={toggle}>
              Ученики
            </SortTh>
            <SortTh k="lessonsNext7Days" sort={sort} onSort={toggle}>
              Уроки на 7 дней
            </SortTh>
            <SortTh k="futureLessons" sort={sort} onSort={toggle}>
              Все будущие уроки
            </SortTh>
            <th scope="col">Состояние</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((x) => (
            <tr key={x.id} {...openable(() => open(x))}>
              <td className="cell-main">
                <span className="cell-person">
                  <Avatar name={x.fullName} />
                  <b>{x.fullName}</b>
                </span>
              </td>
              <td data-label="Ученики">
                <Load
                  value={x.teacherLoad?.activeStudents ?? 0}
                  max={max('activeStudents')}
                  color="var(--blue)"
                />
              </td>
              <td data-label="Уроки на 7 дней">
                <Load
                  value={x.teacherLoad?.lessonsNext7Days ?? 0}
                  max={max('lessonsNext7Days')}
                  color="var(--teal)"
                />
              </td>
              <td data-label="Все будущие уроки" className="num">
                {x.teacherLoad?.futureLessons ?? 0}
              </td>
              <td className="cell-act">{state(x)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The three steps of a candidate: passed, failed or still ahead. */
function StepMarks({ of }: { of: CandidateDto }) {
  return (
    <span className="line">
      {STEPS.map((step) => {
        const result = stepResult(of, step);
        const [tone, word] = !result
          ? (['neutral', 'впереди'] as const)
          : result.passed
            ? (['teal', 'пройден'] as const)
            : (['coral', 'не пройден'] as const);
        const Icon = !result ? Circle : result.passed ? CircleCheck : CircleX;
        return (
          <Badge key={step} tone={tone} icon={<Icon />}>
            {CANDIDATE_STEP[step]}
            <span className="sr-only">, {word}</span>
          </Badge>
        );
      })}
    </span>
  );
}

function Candidates({
  match,
  onInvited,
}: {
  match: (name: string) => boolean;
  onInvited: (x: StaffInvitationDto) => void;
}) {
  const list = useCandidates();
  const url = useUrl();
  const opened = list.data?.items.find((x) => x.id === url.get('candidate'));
  return (
    <>
      <Ready of={list}>
        {({ items }) => {
          const rows = items.filter((x) => match(x.fullName));
          return rows.length ? (
            <div className="table-wrap">
              <table className="data cards">
                <thead>
                  <tr>
                    <th scope="col">Кандидат</th>
                    <th scope="col">Шаги</th>
                    <th scope="col">Ведёт</th>
                    <th scope="col">Решение</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((x) => (
                    <tr key={x.id} {...openable(() => url.set({ candidate: x.id }))}>
                      <td className="cell-main">
                        <span className="cell-person">
                          <Avatar name={x.fullName} />
                          <span>
                            <b>{x.fullName}</b>
                            <span className="sub">{x.subjects.map((s) => s.name).join(', ')}</span>
                          </span>
                        </span>
                      </td>
                      <td className="cell-wide">
                        <StepMarks of={x} />
                      </td>
                      <td data-label="Ведёт">{x.responsibleName}</td>
                      <td className="cell-act">
                        <Mark map={CANDIDATE} code={x.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              mood="search"
              title="Кандидатов нет"
              text="Добавьте человека, который хочет преподавать."
            />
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

function CandidateForm() {
  const options = useData('subjects', (o) => listSubjects(o));
  return (
    <Act
      label="Добавить кандидата"
      button="Добавить"
      look="btn-dark"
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
  const ready = passed(of) === STEPS.length;
  return (
    <Panel title={of.fullName} header={<Avatar name={of.fullName} />} onClose={onClose}>
      <div className="window-cols">
        <div className="stack">
          <Section title={`Шаги: пройдено ${passed(of)} из ${STEPS.length}`}>
            <StepMarks of={of} />
            {of.steps.length > 0 && (
              <ol className="history">
                {of.steps.map((x) => (
                  <li key={x.step + x.heldAt} className="history-item">
                    <b>
                      {CANDIDATE_STEP[x.step]}: {x.passed ? 'пройден' : 'не пройден'}
                    </b>
                    <span className="muted">{fmtDateTime(x.heldAt)}</span>
                    <p>{x.note}</p>
                  </li>
                ))}
              </ol>
            )}
            {of.status === 'OPEN' && <StepForm of={of} />}
          </Section>
          {onInvited && of.status === 'OPEN' && (
            <Section title="Решение руководителя">
              {!ready && <p className="muted">Принять можно, когда пройдены все шаги.</p>}
              <Verdict of={of} ready={ready} />
            </Section>
          )}
          {onInvited && of.status === 'ACCEPTED' && !of.teacherId && (
            <Section title="Кабинет преподавателя">
              <TeacherInvite of={of} onInvited={onInvited} />
            </Section>
          )}
        </div>
        <Section title="О кандидате">
          <span className="line">
            <Mark map={CANDIDATE} code={of.status} />
          </span>
          <Facts
            of={[
              ['Предметы', of.subjects.map((x) => x.name).join(', ')],
              ['Почта', of.email],
              ['Телефон', of.phone],
              ['Опыт', of.experience],
              ['Ведёт', of.responsibleName],
              ...(of.decidedAt
                ? ([['Решение', of.decisionReason ?? fmtDateTime(of.decidedAt)]] as [
                    string,
                    string,
                  ][])
                : []),
            ]}
          />
        </Section>
      </div>
    </Panel>
  );
}

function StepForm({ of }: { of: CandidateDto }) {
  const next = STEPS.find((step) => !stepResult(of, step)?.passed);
  return (
    <Act
      label="Записать итог шага"
      button="Записать"
      run={(command, input) => {
        const body = {
          step: input.step as 'DOCUMENTS',
          passed: input.passed === 'yes',
          note: input.note ?? '',
          heldAt: fromSchoolInput(input.heldAt ?? ''),
        };
        return command.run(body, (o) => recordCandidateStep(of.id, body, o), 'Итог записан');
      }}
    >
      <div className="form-row">
        <Select
          name="step"
          label="Шаг"
          defaultValue={next}
          options={Object.entries(CANDIDATE_STEP)}
        />
        <Select
          name="passed"
          label="Итог"
          options={[
            ['yes', 'Пройден'],
            ['no', 'Не пройден'],
          ]}
        />
      </div>
      <Input name="heldAt" label="Когда прошёл" type="datetime-local" required />
      <Area name="note" label="Вывод" required minLength={5} maxLength={1000} />
    </Act>
  );
}

function Verdict({ of, ready }: { of: CandidateDto; ready: boolean }) {
  const body = (decision: 'ACCEPTED' | 'REJECTED', input: Values) => ({
    decision,
    ...(input.reason ? { reason: input.reason } : {}),
  });
  return (
    <div className="steps">
      <Act
        label="Принять"
        button="Принять кандидата"
        look="btn-dark btn-sm"
        disabled={!ready}
        run={(command, input) => {
          const next = body('ACCEPTED', input);
          return command.run(
            next,
            (o) => decideTeacherCandidate(of.id, next, o),
            'Кандидат принят',
          );
        }}
      >
        <Area name="reason" label="Комментарий" maxLength={500} />
      </Act>
      <Act
        label="Отказать"
        button="Отказать"
        tone="btn-danger"
        run={(command, input) => {
          const next = body('REJECTED', input);
          return command.run(next, (o) => decideTeacherCandidate(of.id, next, o), 'Отказ записан');
        }}
      >
        <Area name="reason" label="Причина" required minLength={5} maxLength={500} />
      </Act>
    </div>
  );
}

function TeacherInvite({
  of,
  onInvited,
}: {
  of: CandidateDto;
  onInvited: (x: StaffInvitationDto) => void;
}) {
  return (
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
  );
}
