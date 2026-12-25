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
} from '@online-school/api-contracts';
import { Check as Tick, Circle, Search, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../../api/data';
import { Segmented } from '../../shared/analytics';
import { fmtDateTime, fmtDate, plural } from '../../shared/format';
import { Avatar, Badge, Empty, Panel } from '../../shared/ui';
import { Act, Area, Input } from '../form';
import { ARCHIVE_BLOCKER, PUPIL_STATUS, TASK_TYPE } from '../labels';
import { copyText, Facts, Mark, openable, PageHead, Section, useMore } from '../parts';
import { PupilContracts } from '../pupil/Contracts';
import { Representatives } from '../pupil/Family';
import { PupilPeriods, PupilPurchases } from '../pupil/Purchase';
import { PupilSubjects } from '../pupil/Subjects';
import { Ready } from '../state';
import { query, useUrl } from '../url';
import { ContactLog } from './ContactLog';

type Filter = NonNullable<Parameters<typeof listManagerStudents>[0]>;
type Tab = 'overview' | 'subjects' | 'family' | 'money' | 'talks';

/** Question of the screen: how each pupil is doing and who needs the manager now. */
export function Students() {
  const url = useUrl();
  const { limit, more } = useMore();
  const search = url.get('q').trim();
  const flag = (name: string) => (url.get(name) === '1' ? { [name]: true } : {});
  const params = query({
    limit,
    search: search.length > 1 ? search : '',
    status: url.get('status') as Filter['status'],
    sort: url.get('sort') as Filter['sort'],
    ...flag('hasOverdueTask'),
    ...flag('subscriptionExpiringSoon'),
  }) as Filter;
  const data = useData(`manager/students?${JSON.stringify(params)}`, (o) =>
    listManagerStudents(params, o),
  );
  const id = url.get('student');
  const chip = (name: string, text: string) => (
    <button
      type="button"
      className="chip"
      aria-pressed={url.get(name) === '1'}
      onClick={() => url.set({ [name]: url.get(name) ? null : '1' })}
    >
      {text}
    </button>
  );
  return (
    <div className="stack">
      <PageHead title="Ученики" text="Занятия, семья, договоры и оплаты каждого ученика.">
        <Act
          label="Новый ученик"
          button="Создать карточку"
          look="btn-dark"
          run={async (command, input) => {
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
            if (card) url.set({ student: card.studentId });
            return card;
          }}
        >
          <p>Если семья только обратилась, создайте заявку: карточка появится из неё сама.</p>
          <ContactFields named />
        </Act>
      </PageHead>
      <div className="toolbar">
        <select
          className="chip"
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
        {chip('hasOverdueTask', 'Есть просроченная задача')}
        {chip('subscriptionExpiringSoon', 'Скоро закончится период')}
        <span className="grow" />
        <Segmented<'name' | 'nextLesson' | 'subscriptionEnd'>
          label="Порядок"
          value={(url.get('sort') || 'name') as 'name'}
          onChange={(v) => url.set({ sort: v === 'name' ? null : v })}
          options={[
            ['name', 'По имени'],
            ['nextLesson', 'По уроку'],
            ['subscriptionEnd', 'По сроку'],
          ]}
        />
        <label className="filter-search">
          <Search size={14} aria-hidden="true" />
          <span className="sr-only">Поиск по имени или телефону</span>
          <input
            value={url.get('q')}
            placeholder="Имя или телефон"
            onChange={(e) => url.set({ q: e.target.value || null })}
          />
        </label>
      </div>
      <Ready of={data}>
        {({ items, nextCursor }) =>
          items.length ? (
            <>
              <div className="table-wrap boxed">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Ученик</th>
                      <th scope="col">Состояние</th>
                      <th scope="col">Оплачено до</th>
                      <th scope="col" className="r">
                        Осталось уроков
                      </th>
                      <th scope="col">Ближайший урок</th>
                      <th scope="col" className="r">
                        Задачи
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((x) => (
                      <tr key={x.studentId} {...openable(() => url.set({ student: x.studentId }))}>
                        <td>
                          <span className="cell-person">
                            <Avatar name={x.fullName} />
                            <b>{x.fullName}</b>
                          </span>
                        </td>
                        <td>
                          <Mark map={PUPIL_STATUS} code={x.status} />
                        </td>
                        <td className="num">
                          {x.activeSubscription?.endsAt
                            ? fmtDate(x.activeSubscription.endsAt)
                            : '—'}
                        </td>
                        <td className="r num">{x.activeSubscription?.remainingLessons ?? '—'}</td>
                        <td className="num">
                          {x.nextLessonAt ? fmtDateTime(x.nextLessonAt) : '—'}
                        </td>
                        <td className="r num">
                          {x.overdueTasksCount > 0 ? (
                            <span className="neg">
                              <TriangleAlert size={14} aria-hidden="true" /> {x.overdueTasksCount}{' '}
                              из {x.openTasksCount}
                            </span>
                          ) : (
                            x.openTasksCount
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
              <Empty title="Никого нет" text="Измените поиск или фильтры." />
            </section>
          )
        }
      </Ready>
      {id && <PupilWindow key={id} id={id} onClose={() => url.set({ student: null, tab: null })} />}
    </div>
  );
}

function PupilWindow({ id, onClose }: { id: string; onClose: () => void }) {
  const url = useUrl();
  const tab = (url.get('tab') || 'overview') as Tab;
  const data = useData(`manager/students/${id}`, (o) => getManagerStudentCard(id, o));
  return (
    <Panel
      title={data.data?.fullName ?? 'Ученик'}
      header={data.data && <Avatar name={data.data.fullName} size="lg" />}
      onClose={onClose}
    >
      <div className="toolbar">
        {data.data && <Mark map={PUPIL_STATUS} code={data.data.status} />}
        <Segmented<Tab>
          label="Раздел карточки"
          value={tab}
          onChange={(v) => url.set({ tab: v === 'overview' ? null : v })}
          options={[
            ['overview', 'Обзор'],
            ['subjects', 'Предметы'],
            ['family', 'Семья'],
            ['money', 'Договоры и оплаты'],
            ['talks', 'Разговоры'],
          ]}
        />
      </div>
      {tab === 'overview' && <Ready of={data}>{(x) => <Overview of={x} />}</Ready>}
      {tab === 'subjects' && <PupilSubjects studentId={id} />}
      {tab === 'family' && <Representatives studentId={id} />}
      {tab === 'money' && (
        <>
          <PupilContracts studentId={id} />
          <PupilPeriods studentId={id} />
          <PupilPurchases studentId={id} />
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
        <Input name="fullName" label="Имя и фамилия" required minLength={2} maxLength={200} />
      )}
      <Input
        name="guardianName"
        label="Родитель"
        maxLength={200}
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
  const { contacts, learning } = of;
  return (
    <>
      {of.status !== 'ARCHIVED' && <PathToLessons id={of.studentId} />}
      <Section title="Контакты">
        <Facts
          of={[
            ['Родитель', contacts.guardianName],
            [
              'Телефон',
              contacts.phone && (
                <a href={`tel:${contacts.phone.replace(/[^+\d]/g, '')}`}>{contacts.phone}</a>
              ),
            ],
            ['Почта', contacts.email && <a href={`mailto:${contacts.email}`}>{contacts.email}</a>],
            ['Заметка', of.managerNote],
          ]}
        />
        <Act
          label="Изменить контакты"
          button="Сохранить"
          run={(command, input) => {
            const body = {
              version: of.version,
              phone: input.phone ?? null,
              email: input.email ?? null,
              managerNote: input.managerNote ?? null,
              ...(input.guardianName ? { guardianName: input.guardianName } : {}),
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
      <Section title="Ближайшие уроки">
        {of.upcomingLessons.map((l) => (
          <div key={l.id} className="line">
            <b className="num">{fmtDateTime(l.startsAt)}</b>
            <span>
              {l.subjectName}, {l.teacherName}
            </span>
          </div>
        ))}
        {!of.upcomingLessons.length && <p>Назначенных уроков нет.</p>}
      </Section>
      <Section title="Открытые задачи">
        {of.openTasks.map((t) => (
          <div key={t.id} className="line">
            <Mark map={TASK_TYPE} code={t.type} />
            <Link className="link" to={`/manager/tasks?task=${t.id}`}>
              {t.title}
            </Link>
            <span className="muted">до {fmtDateTime(t.dueAt)}</span>
          </div>
        ))}
        {!of.openTasks.length && <p>Задач нет.</p>}
      </Section>
      <Section title="Учёба">
        <Facts
          of={[
            ['Освоено навыков', `${learning.skillsMastered} из ${learning.skillsTotal}`],
            [
              'Домашние работы',
              `сдано ${learning.homeworkSubmitted}, ждём ${learning.homeworkPending}`,
            ],
            [
              'Просрочены',
              learning.homeworkOverdue ? (
                <span className="neg">{learning.homeworkOverdue}</span>
              ) : (
                0
              ),
            ],
            ['Последний отчёт', learning.lastReportAt && fmtDate(learning.lastReportAt)],
          ]}
        />
      </Section>
      <Account of={of} />
      <Archive id={of.studentId} />
    </>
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
    <Section title={`До занятий: ${left} ${plural(left, 'шаг', 'шага', 'шагов')}`}>
      {steps.map(([text, done, tab]) => (
        <div key={text} className="line">
          {done ? (
            <Tick size={18} color="var(--teal-ink)" aria-label="Сделано" />
          ) : (
            <Circle size={18} aria-label="Не сделано" />
          )}
          {done ? (
            <span className="muted">{text}</span>
          ) : (
            <button type="button" className="link" onClick={() => url.set({ tab })}>
              {text}
            </button>
          )}
        </div>
      ))}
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
        of.status !== 'ARCHIVED' && (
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
