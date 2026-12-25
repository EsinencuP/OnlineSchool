import {
  archivePupil,
  createManagerStudent,
  createManagerStudentAccount,
  getManagerStudentCard,
  getPupilArchive,
  listContracts,
  listManagerStudents,
  listPupilSubjects,
  listStudentRepresentatives,
  resetManagerStudentPassword,
  restorePupil,
  updateManagerStudentContacts,
  type StudentAccountIssuedDto,
  type StudentCardDto,
  type StudentListItemDto,
} from '@online-school/api-contracts';
import { ArrowUp, ArrowUpDown, Hourglass, Plus, TriangleAlert } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useCommand } from '../../api/command';
import { useData } from '../../api/data';
import { Segmented, ShareBar } from '../../shared/analytics';
import { dayKey, fmtDate, fmtDateTime, fmtTime, plural, relative } from '../../shared/format';
import { dayName, useNow } from '../../shared/now';
import { Avatar, Badge, Bar, Empty, Notice, Panel, SubjectSign } from '../../shared/ui';
import { Act, Area, Form, Input } from '../form';
import { ARCHIVE_BLOCKER, PUPIL_STATUS } from '../labels';
import {
  copyText,
  Facts,
  Mark,
  openable,
  PageHead,
  SearchField,
  Section,
  StartSteps,
  useMore,
} from '../parts';
import { PupilContracts } from '../pupil/Contracts';
import { Representatives } from '../pupil/Family';
import { PupilPeriods, PupilPurchases } from '../pupil/Purchase';
import { PupilBalances, PupilSubjects } from '../pupil/Subjects';
import { Ready } from '../state';
import { query, useUrl } from '../url';
import { ContactLog } from './ContactLog';
import { useDashboard } from './data';

type Filter = NonNullable<Parameters<typeof listManagerStudents>[0]>;
type Tab = 'overview' | 'subjects' | 'family' | 'money' | 'talks';

type Sort = NonNullable<Filter['sort']>;
const FEW = 2;
const soon = (iso: string) => Date.parse(iso) - Date.now() < 7 * 86_400_000;

/** Question of the screen: how each pupil is doing and who needs the manager now. */
export function Students() {
  const url = useUrl();
  const counts = useDashboard().data?.students;
  const { limit, more } = useMore();
  const search = url.get('q').trim();
  const flag = (name: string) => (url.get(name) === '1' ? { [name]: true } : {});
  const params = query({
    limit,
    search: search.length > 1 ? search : '',
    status: url.get('status') as Filter['status'],
    sort: url.get('sort') as Sort,
    ...flag('hasOverdueTask'),
    ...flag('subscriptionExpiringSoon'),
  }) as Filter;
  const data = useData(`manager/students?${JSON.stringify(params)}`, (o) =>
    listManagerStudents(params, o),
  );
  const id = url.get('student');
  const chip = (name: string, icon: ReactNode, text: string) => (
    <button
      type="button"
      className="chip"
      aria-pressed={url.get(name) === '1'}
      onClick={() => url.set({ [name]: url.get(name) ? null : '1' })}
    >
      {icon} {text}
    </button>
  );
  const sorted = (url.get('sort') || 'name') as Sort;
  // The server sorts one way only: names from А, dates from the nearest one.
  const head = (key: Sort, text: string) => (
    <th scope="col" aria-sort={sorted === key ? 'ascending' : 'none'}>
      <button
        type="button"
        className="sort-btn"
        onClick={() => url.set({ sort: key === 'name' ? null : key })}
      >
        {text}
        {sorted === key ? (
          <ArrowUp size={14} aria-hidden="true" />
        ) : (
          <ArrowUpDown size={14} aria-hidden="true" className="muted" />
        )}
      </button>
    </th>
  );
  return (
    <>
      <PageHead
        title="Ученики"
        {...(counts
          ? {
              text: `Занимаются ${counts.active}, на заморозке ${counts.frozen}, готовятся начать ${counts.leads}`,
            }
          : {})}
      >
        <button type="button" className="btn btn-dark" onClick={() => url.set({ new: '1' })}>
          <Plus size={18} aria-hidden="true" /> Новый ученик
        </button>
      </PageHead>
      <section className="card section">
        <div className="toolbar">
          <SearchField />
          <select
            className="filter-select"
            aria-label="Состояние"
            value={url.get('status')}
            onChange={(e) => url.set({ status: e.target.value || null })}
          >
            <option value="">Любое состояние</option>
            {Object.entries(PUPIL_STATUS).map(([code, x]) => (
              <option key={code} value={code}>
                {x.text}
              </option>
            ))}
          </select>
          {chip(
            'hasOverdueTask',
            <TriangleAlert size={16} aria-hidden="true" />,
            'Просрочена задача',
          )}
          {chip(
            'subscriptionExpiringSoon',
            <Hourglass size={16} aria-hidden="true" />,
            'Скоро закончится период',
          )}
        </div>
        <Ready of={data} rows={8}>
          {({ items, nextCursor }) =>
            items.length ? (
              <>
                <div className="table-wrap">
                  <table className="data cards">
                    <thead>
                      <tr>
                        {head('name', 'Ученик')}
                        <th scope="col">Состояние</th>
                        {head('nextLesson', 'Ближайший урок')}
                        {head('subscriptionEnd', 'Оплачено до')}
                        <th scope="col">Уроков в периоде</th>
                        <th scope="col">Задачи</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((x) => (
                        <PupilRow
                          key={x.studentId}
                          of={x}
                          open={() => url.set({ student: x.studentId })}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
                {more(nextCursor)}
              </>
            ) : (
              <Empty mood="search" title="Никого нет" text="Измените поиск или фильтры." />
            )
          }
        </Ready>
      </section>
      {id && <PupilWindow key={id} id={id} onClose={() => url.set({ student: null, tab: null })} />}
      {url.get('new') && (
        <NewPupil
          onClose={() => url.set({ new: null })}
          onDone={(student) => url.set({ new: null, student })}
        />
      )}
    </>
  );
}

function PupilRow({ of: x, open }: { of: StudentListItemDto; open: () => void }) {
  const period = x.activeSubscription;
  return (
    <tr {...openable(open)}>
      <td className="cell-main">
        <span className="cell-person">
          <Avatar name={x.fullName} />
          <b>{x.fullName}</b>
        </span>
      </td>
      <td className="cell-act">
        <Mark map={PUPIL_STATUS} code={x.status} />
      </td>
      <td data-label="Ближайший урок" className="num">
        {x.nextLessonAt ? fmtDateTime(x.nextLessonAt) : <span className="muted">не назначен</span>}
      </td>
      <td data-label="Оплачено до" className="num">
        {!period?.endsAt ? (
          '—'
        ) : soon(period.endsAt) ? (
          <Badge tone="yellow" icon={<Hourglass />}>
            {fmtDate(period.endsAt)}
          </Badge>
        ) : (
          fmtDate(period.endsAt)
        )}
      </td>
      <td data-label="Уроков в периоде" className="num">
        {!period ? (
          '—'
        ) : period.remainingLessons <= FEW ? (
          <Badge tone={period.remainingLessons ? 'yellow' : 'coral'}>
            {lessons(period.remainingLessons)}
          </Badge>
        ) : (
          lessons(period.remainingLessons)
        )}
      </td>
      <td data-label="Задачи" className="num">
        {x.overdueTasksCount ? (
          <Badge tone="coral" icon={<TriangleAlert />}>
            {x.overdueTasksCount}{' '}
            {plural(x.overdueTasksCount, 'просрочена', 'просрочены', 'просрочено')}
          </Badge>
        ) : (
          x.openTasksCount || <span className="muted">нет</span>
        )}
      </td>
    </tr>
  );
}
const lessons = (n: number) => `${n} ${plural(n, 'урок', 'урока', 'уроков')}`;

function NewPupil({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const command = useCommand();
  return (
    <Panel title="Новый ученик" variant="modal" onClose={onClose}>
      <Notice tone="blue">
        Если семья только обратилась, <Link to="/manager/leads?new=1">создайте заявку</Link>:
        карточка появится из неё сама.
      </Notice>
      <Form
        command={command}
        button="Создать карточку"
        submit={async (input) => {
          const body = {
            fullName: input.fullName ?? '',
            ...(input.phone ? { phone: input.phone } : {}),
            ...(input.email ? { email: input.email } : {}),
            ...(input.guardianName ? { guardianName: input.guardianName } : {}),
            ...(input.managerNote ? { managerNote: input.managerNote } : {}),
          };
          const card = await command.run(
            body,
            (o) => createManagerStudent(body, o),
            'Карточка создана',
          );
          if (card) onDone(card.studentId);
        }}
      >
        <ContactFields named />
      </Form>
    </Panel>
  );
}

const TABS: [Tab, string][] = [
  ['overview', 'Обзор'],
  ['subjects', 'Предметы'],
  ['family', 'Семья'],
  ['money', 'Договоры и оплаты'],
  ['talks', 'Разговоры'],
];
function PupilWindow({ id, onClose }: { id: string; onClose: () => void }) {
  const url = useUrl();
  const tab = (url.get('tab') || 'overview') as Tab;
  const data = useData(`manager/students/${id}`, (o) => getManagerStudentCard(id, o));
  const x = data.data;
  return (
    <Panel
      title={x?.fullName ?? 'Ученик'}
      header={x && <Avatar name={x.fullName} size="lg" />}
      onClose={onClose}
    >
      <div className="toolbar">
        <Segmented<Tab>
          label="Раздел карточки"
          value={tab}
          onChange={(v) => url.set({ tab: v === 'overview' ? null : v })}
          options={TABS}
        />
        <span className="grow" />
        {x && <Mark map={PUPIL_STATUS} code={x.status} />}
      </div>
      {tab === 'overview' && <Ready of={data}>{(card) => <Overview of={card} />}</Ready>}
      {tab === 'subjects' && <PupilSubjects studentId={id} />}
      {tab === 'family' && <Representatives studentId={id} />}
      {tab === 'money' && (
        <>
          <PupilPurchases studentId={id} />
          <div className="window-cols">
            <PupilPeriods studentId={id} />
            <PupilContracts studentId={id} />
          </div>
        </>
      )}
      {tab === 'talks' && <ContactLog about={{ studentId: id }} />}
    </Panel>
  );
}

function ContactFields({ of, named }: { of?: StudentCardDto; named?: boolean }) {
  return (
    <>
      {named && (
        <Input name="fullName" label="Имя и фамилия" required minLength={2} maxLength={120} />
      )}
      <Input
        name="guardianName"
        label="Родитель"
        minLength={2}
        maxLength={120}
        defaultValue={of?.contacts.guardianName ?? ''}
      />
      <div className="form-row">
        <Input
          name="phone"
          label="Телефон"
          type="tel"
          placeholder="+373…"
          defaultValue={of?.contacts.phone ?? ''}
        />
        <Input name="email" label="Почта" type="email" defaultValue={of?.contacts.email ?? ''} />
      </div>
      <Area
        name="managerNote"
        label="Заметка"
        maxLength={2000}
        defaultValue={of?.managerNote ?? ''}
        hint="Видите только вы и руководитель"
      />
    </>
  );
}

function Overview({ of }: { of: StudentCardDto }) {
  const url = useUrl();
  const now = useNow();
  return (
    <>
      {of.status !== 'ARCHIVED' && <PathToLessons id={of.studentId} />}
      <div className="window-cols">
        <div className="stack">
          <PupilBalances
            studentId={of.studentId}
            edit={
              <button
                type="button"
                className="link back"
                onClick={() => url.set({ tab: 'subjects' })}
              >
                Предметы и преподаватели
              </button>
            }
          />
          <Section title="Ближайшие уроки">
            {of.upcomingLessons.length ? (
              <ul className="rows">
                {of.upcomingLessons.map((l) => (
                  <li key={l.id}>
                    <Link
                      className="row"
                      to={`/manager/schedule?day=${dayKey(l.startsAt)}&lesson=${l.id}`}
                    >
                      <SubjectSign name={l.subjectName} size={40} />
                      <span className="grow">
                        <b className="cap">
                          {dayName(l.startsAt, now)}, {fmtTime(l.startsAt)}
                        </b>
                        <span className="row-sub">
                          {l.subjectName}, {l.teacherName}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p>Назначенных уроков нет.</p>
            )}
            {of.status === 'ACTIVE' && (
              <Link className="btn btn-sm" to={`/manager/schedule?student=${of.studentId}&new=1`}>
                Назначить урок
              </Link>
            )}
          </Section>
          {of.openTasks.length > 0 && (
            <Section title="Открытые задачи">
              <ul className="rows">
                {of.openTasks.map((t) => (
                  <li key={t.id}>
                    <Link className="row" to={`/manager/tasks?task=${t.id}`}>
                      <span className="grow">
                        <b>{t.title}</b>
                        <span className={`row-sub${t.dueAt < now ? ' neg' : ''}`}>
                          {t.dueAt < now ? 'срок был' : 'срок'} {relative(t.dueAt, now)}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Section>
          )}
          <Learning of={of.learning} />
        </div>
        <div className="stack">
          <Contacts of={of} />
          <Account of={of} />
          <Archive id={of.studentId} />
        </div>
      </div>
    </>
  );
}

function Learning({ of }: { of: StudentCardDto['learning'] }) {
  const works = of.homeworkSubmitted + of.homeworkPending + of.homeworkOverdue;
  return (
    <Section title="Учёба">
      {of.skillsTotal > 0 ? (
        <div className="measure">
          <span>
            Применяет навыков{' '}
            <b className="num">
              {of.skillsMastered} из {of.skillsTotal}
            </b>
          </span>
          <Bar value={of.skillsMastered} max={of.skillsTotal} color="var(--teal)" />
        </div>
      ) : (
        <p>Навыки пока не отмечены.</p>
      )}
      {works > 0 && (
        <div className="measure">
          <span>Домашние работы</span>
          <ShareBar
            label="Домашние работы"
            parts={[
              { key: 'done', label: 'сдано', value: of.homeworkSubmitted, color: 'var(--teal)' },
              { key: 'wait', label: 'ждём', value: of.homeworkPending, color: 'var(--blue)' },
              {
                key: 'late',
                label: 'просрочено',
                value: of.homeworkOverdue,
                color: 'var(--coral)',
              },
            ]}
          />
        </div>
      )}
      <p>
        Последний отчёт: <b>{of.lastReportAt ? fmtDate(of.lastReportAt) : 'ещё не было'}</b>
      </p>
    </Section>
  );
}

function Contacts({ of }: { of: StudentCardDto }) {
  const { contacts } = of;
  const call = (phone: string) => <a href={`tel:${phone.replace(/[^+\d]/g, '')}`}>{phone}</a>;
  return (
    <Section title="Контакты">
      <Facts
        of={[
          ['Родитель', contacts.guardianName],
          ['Телефон', contacts.phone && call(contacts.phone)],
          ...(contacts.guardianPhone && contacts.guardianPhone !== contacts.phone
            ? ([['Телефон родителя', call(contacts.guardianPhone)]] as [string, ReactNode][])
            : []),
          ['Почта', contacts.email && <a href={`mailto:${contacts.email}`}>{contacts.email}</a>],
          ['Заметка', of.managerNote],
        ]}
      />
      <Act
        label="Изменить контакты"
        button="Сохранить"
        version={of.version}
        run={(command, input, _, version) => {
          const body = {
            version,
            phone: input.phone ?? null,
            email: input.email ?? null,
            managerNote: input.managerNote ?? null,
            ...((input.guardianName ?? '') !== (contacts.guardianName ?? '')
              ? { guardianName: input.guardianName ?? null }
              : {}),
          };
          return command.run(
            body,
            (o) => updateManagerStudentContacts(of.studentId, body, o),
            'Сохранено',
          );
        }}
      >
        <ContactFields of={of} />
      </Act>
    </Section>
  );
}

/** What is still missing before the first paid lesson; every step opens the place where it is done. */
function PathToLessons({ id }: { id: string }) {
  const url = useUrl();
  const family = useData(`students/${id}/representatives`, (o) =>
    listStudentRepresentatives(id, o),
  );
  const subjects = useData(`pupil-subjects?${id}`, (o) => listPupilSubjects({ studentId: id }, o));
  const contracts = useData(`contracts?student=${id}`, (o) => listContracts({ studentId: id }, o));
  if (!family.data || !subjects.data || !contracts.data) return null;
  const active = subjects.data.items.filter((s) => s.state === 'ACTIVE');
  const steps: [string, boolean, Tab][] = [
    ['Подтвердить представителя', family.data.items.some((x) => x.canSign), 'family'],
    ['Назначить преподавателя', active.some((s) => s.teachers.length), 'subjects'],
    [
      'Внести договор семьи с преподавателем',
      contracts.data.items.some((c) => c.kind === 'TEACHER_FAMILY' && c.status === 'ACTIVE'),
      'money',
    ],
    ['Получить и проверить оплату', active.some((s) => s.remainingLessons > 0), 'money'],
  ];
  const left = steps.filter(([, done]) => !done).length;
  if (!left) return null;
  return (
    <Section title={`До первого урока: ${left} ${plural(left, 'шаг', 'шага', 'шагов')}`}>
      <StartSteps
        of={steps.map(([text, done, tab]) => [
          done ? (
            text
          ) : (
            <button type="button" className="link" onClick={() => url.set({ tab })}>
              {text}
            </button>
          ),
          '',
          done,
        ])}
      />
    </Section>
  );
}

function Account({ of }: { of: StudentCardDto }) {
  const [issued, setIssued] = useState<StudentAccountIssuedDto>();
  return (
    <Section title="Кабинет ученика">
      <p>
        {of.hasAccount
          ? 'Ученик может входить в кабинет.'
          : 'Входа в кабинет ещё нет. Его создают после первой проверенной оплаты.'}
      </p>
      {of.hasAccount ? (
        <Act
          label="Новый временный пароль"
          button="Создать пароль"
          run={async (command) => {
            const result = await command.run(of.studentId, (o) =>
              resetManagerStudentPassword(of.studentId, {}, o),
            );
            if (result) setIssued(result);
            return result;
          }}
        >
          <p>Прежний пароль перестанет работать, ученик выйдет на всех устройствах.</p>
        </Act>
      ) : (
        of.status !== 'ARCHIVED' &&
        of.status !== 'LEAD' && (
          <Act
            label="Открыть кабинет"
            button="Создать вход"
            look="btn-dark btn-sm"
            run={async (command, input) => {
              const body = { loginEmail: input.loginEmail ?? '' };
              const result = await command.run(body, (o) =>
                createManagerStudentAccount(of.studentId, body, o),
              );
              if (result) setIssued(result);
              return result;
            }}
          >
            <Input
              name="loginEmail"
              label="Почта для входа"
              type="email"
              required
              defaultValue={of.contacts.email ?? ''}
            />
          </Act>
        )
      )}
      {issued && (
        <Panel title="Вход готов" variant="modal" onClose={() => setIssued(undefined)}>
          {issued.temporaryPassword ? (
            <>
              <p>
                Передайте пароль семье лично. Он показан один раз и действует до{' '}
                {fmtDateTime(issued.temporaryPasswordExpiresAt)}. При первом входе ученик заменит
                его своим.
              </p>
              <Facts of={[['Почта', issued.loginEmail]]} />
              <code className="secret">{issued.temporaryPassword}</code>
              <button
                type="button"
                className="btn btn-dark"
                onClick={() => void copyText(issued.temporaryPassword!)}
              >
                Скопировать пароль
              </button>
            </>
          ) : (
            <p>Пароль уже был показан. Если он потерян, создайте новый.</p>
          )}
        </Panel>
      )}
    </Section>
  );
}

function Archive({ id }: { id: string }) {
  const data = useData(`pupils/${id}/archive`, (o) => getPupilArchive(id, o));
  return (
    <Ready of={data} rows={1}>
      {(x) => (
        <Section title="Архив">
          {x.archivedAt ? (
            <>
              <p>В архиве с {fmtDate(x.archivedAt)}. История, уроки и документы сохранены.</p>
              <Act
                label="Вернуть из архива"
                button="Вернуть"
                look="btn-dark btn-sm"
                run={(command, input) => {
                  const body = { reason: input.reason ?? '' };
                  return command.run(body, (o) => restorePupil(id, body, o), 'Ученик возвращён');
                }}
              >
                <Area name="reason" label="Причина" required minLength={5} maxLength={500} />
              </Act>
            </>
          ) : x.blockers.length ? (
            <p>
              Перевести в архив пока нельзя: {x.blockers.map((b) => ARCHIVE_BLOCKER[b]).join(', ')}.
            </p>
          ) : (
            <Act
              label="Перевести в архив"
              button="Перевести"
              tone="btn-danger"
              run={(command, input) => {
                const body = { reason: input.reason ?? '' };
                return command.run(body, (o) => archivePupil(id, body, o), 'Ученик в архиве');
              }}
            >
              <p>Кабинет ученика закроется. История сохранится, ученика можно вернуть.</p>
              <Area name="reason" label="Причина" required minLength={5} maxLength={500} />
            </Act>
          )}
          {x.history.map((e) => (
            <div key={e.id} className="record">
              <span className="line">
                <Badge tone={e.kind === 'ARCHIVED' ? 'neutral' : 'teal'}>
                  {e.kind === 'ARCHIVED' ? 'В архив' : 'Возвращён'}
                </Badge>
                {e.reason}
              </span>
              <span className="muted">
                {fmtDate(e.at)}, {e.author}
              </span>
            </div>
          ))}
        </Section>
      )}
    </Ready>
  );
}
