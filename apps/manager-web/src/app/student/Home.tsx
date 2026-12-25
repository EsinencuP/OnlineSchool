import { getAcademy, type StudentMeResponseDto } from '@online-school/api-contracts';
import { ArrowRight, FileText, Phone } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useData } from '../../api/data';
import {
  dayKey,
  fmtDate,
  fmtDay,
  fmtTime,
  fmtWeekday,
  plural,
  relative,
} from '../../shared/format';
import { subjectArt } from '../../shared/subjects';
import { dayName, useNow } from '../../shared/now';
import { Empty, SubjectSign } from '../../shared/ui';
import { addDays } from '../../shared/WeekGrid';
import { hoursText } from '../labels';
import { Ready } from '../state';
import {
  byDue,
  currentSkill,
  LEVELS,
  needsWork,
  useHomework,
  useReports,
  useSkillMaps,
  useSubjects,
  useUpcoming,
  usePlanned,
} from './data';
import { HomeworkBadge, Join, LevelStrip, LevelSteps } from './parts';

/** Questions of the page: when is the lesson, how to join, what to do before it, where am I now. */
export function StudentHome({ me }: { me: StudentMeResponseDto | undefined }) {
  const now = useNow();
  const reports = useReports();
  const fresh = reports.data?.items.find((x) => x.isNew);
  return (
    <>
      <NextLesson name={me?.displayName.split(' ')[0]} now={now} />
      {fresh && (
        <Link to="/student/reports" className="row tone-violet report-ready">
          <FileText size={22} aria-hidden="true" />
          <span className="grow">
            <b>Готов отчёт: {fresh.subjectName}</b>
            <span className="row-sub">{fresh.teacherName}: итоги восьми уроков</span>
          </span>
          <ArrowRight size={20} aria-hidden="true" />
        </Link>
      )}
      <div className="cols-half">
        <Todo now={now} />
        <Progress />
      </div>
      <Week now={now} />
      <Subjects />
      {me?.managerContacts && <Help of={me.managerContacts} />}
    </>
  );
}

function NextLesson({ name, now }: { name: string | undefined; now: string }) {
  const lessons = useUpcoming();
  return (
    <Ready of={lessons} rows={2}>
      {({ items }) => {
        const next = items.find((x) => x.status === 'SCHEDULED');
        const hello = `Привет${name ? `, ${name}` : ''}!`;
        if (!next)
          return (
            <section className="next-lesson squared tone-blue">
              <div>
                <h1>{hello}</h1>
                <p>Ближайших уроков пока нет. Менеджер напишет, когда расписание обновится.</p>
              </div>
              <img className="next-art" src="/mascot-rest.svg" alt="" />
            </section>
          );
        const { icon, tone } = subjectArt(next.subjectName);
        const going = next.scheduledAt <= now;
        return (
          <section className={`next-lesson squared tone-${tone}`} aria-label="Ближайший урок">
            <div>
              <h1>{hello}</h1>
              <p className="next-when">
                {going ? (
                  <span className="next-main">Урок идёт</span>
                ) : (
                  <>
                    <span className="next-main">
                      Урок {dayName(next.scheduledAt, now)} в {fmtTime(next.scheduledAt)}
                    </span>
                    <span className="next-in">{relative(next.scheduledAt, now)}</span>
                  </>
                )}
              </p>
              <p>
                <b>{next.subjectName}</b>, {next.teacherName}
              </p>
              <Join lesson={next} now={now} />
            </div>
            <img className="next-art" src={icon} alt="" />
          </section>
        );
      }}
    </Ready>
  );
}

function Todo({ now }: { now: string }) {
  const homework = useHomework();
  return (
    <section className="card section">
      <div className="card-head">
        <h2>Что сделать</h2>
        <Link to="/student/homework" className="link small">
          Все задания
        </Link>
      </div>
      <Ready of={homework} rows={3}>
        {({ items }) => {
          const todo = items.filter(needsWork).sort(byDue);
          if (!todo.length)
            return <Empty mood="done" title="Всё сделано" text="Новых заданий пока нет." />;
          return (
            <ul className="rows">
              {todo.slice(0, 4).map((x) => (
                <li key={x.homeworkId}>
                  <Link to={`/student/homework?open=${x.homeworkId}`} className="row">
                    <SubjectSign name={x.subjectName} />
                    <span className="grow">
                      <b>{x.title}</b>
                      <HomeworkBadge of={x} now={now} />
                    </span>
                    <ArrowRight size={18} aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          );
        }}
      </Ready>
    </section>
  );
}

function Progress() {
  const maps = useSkillMaps();
  return (
    <section className="card section">
      <div className="card-head">
        <h2>Путь знаний</h2>
        <Link to="/student/path" className="link small">
          Открыть карту
        </Link>
      </div>
      <Ready of={maps} rows={3}>
        {(all) => {
          const skills = all.flatMap((x) => x.skills);
          if (!skills.length)
            return (
              <Empty
                mood="idea"
                title="Карта появится скоро"
                text="После первых уроков преподаватель отметит здесь твои навыки."
              />
            );
          const count = { NOT_STUDIED: 0, FAMILIARIZING: 0, PRACTICING: 0, APPLYING: 0 };
          for (const x of skills) count[x.status] += 1;
          return (
            <>
              <LevelStrip count={count} />
              <h3>Сейчас изучаешь</h3>
              <ul className="rows">
                {all.map((x) => {
                  const now = currentSkill(x.skills);
                  return now ? (
                    <li key={x.subjectId}>
                      <Link to={`/student/path?subject=${x.subjectId}`} className="row">
                        <SubjectSign name={x.subjectName} />
                        <span className="grow">
                          <b>{now.name}</b>
                          <span className="row-sub level-line">
                            <LevelSteps level={now.status} /> {LEVELS[now.status].name}
                          </span>
                        </span>
                        <ArrowRight size={18} aria-hidden="true" />
                      </Link>
                    </li>
                  ) : null;
                })}
              </ul>
            </>
          );
        }}
      </Ready>
    </section>
  );
}

function Week({ now }: { now: string }) {
  const lessons = useUpcoming();
  const days = Array.from({ length: 7 }, (_, i) => addDays(dayKey(now), i));
  return (
    <section className="card section">
      <div className="card-head">
        <h2>Ближайшие семь дней</h2>
        <Link to="/student/lessons" className="link small">
          Всё расписание
        </Link>
      </div>
      <Ready of={lessons} rows={1}>
        {({ items }) => (
          <ol className="week-strip">
            {days.map((day, i) => {
              const own = items.filter((x) => dayKey(x.scheduledAt) === day);
              return (
                <li key={day} className={i === 0 ? 'today' : own.length ? '' : 'free'}>
                  <span className="cap">
                    {i === 0
                      ? 'сегодня'
                      : `${fmtWeekday(`${day}T12:00:00Z`)}, ${fmtDay(`${day}T12:00:00Z`)}`}
                  </span>
                  {own.map((x) => (
                    <span
                      key={x.lessonId}
                      className={`strip-lesson tone-${subjectArt(x.subjectName).tone}`}
                    >
                      <b className="num">{fmtTime(x.scheduledAt)}</b>
                      {x.subjectName}
                    </span>
                  ))}
                  {!own.length && <span className="muted small">уроков нет</span>}
                </li>
              );
            })}
          </ol>
        )}
      </Ready>
    </section>
  );
}

function Subjects() {
  const subjects = useSubjects();
  const planned = usePlanned();
  return (
    <Ready of={subjects} rows={1}>
      {({ items }) =>
        !!items.length && (
          <section className="section" aria-label="Мои предметы">
            <h2>Мои предметы</h2>
            <div className="grid-3">
              {items.map((x) => {
                const { tone, icon } = subjectArt(x.subjectName);
                const plan = x.subscriptions[0];
                const left = plan?.paidLessonsRemaining ?? null;
                return (
                  <Link
                    key={x.subjectId}
                    to={`/student/plan?subject=${x.subjectId}`}
                    className={`tile subject-tile tone-${tone}`}
                  >
                    <b>{x.subjectName}</b>
                    <span className="subject-left">
                      <span className="kpi-value">{left ?? '—'}</span>
                      {left === null
                        ? 'период не открыт'
                        : `${plural(left, 'урок', 'урока', 'уроков')} осталось`}
                    </span>
                    <span className="small">
                      {x.displayStatus === 'FROZEN' && plan?.frozenUntil
                        ? `заморожен до ${fmtDate(plan.frozenUntil)}`
                        : [
                            left && planned(x.subjectName),
                            plan?.validUntil && `до ${fmtDate(plan.validUntil)}`,
                          ]
                            .filter(Boolean)
                            .join(', ')}
                    </span>
                    <img src={icon} alt="" />
                  </Link>
                );
              })}
            </div>
          </section>
        )
      }
    </Ready>
  );
}

export function Help({ of }: { of: NonNullable<StudentMeResponseDto['managerContacts']> }) {
  const academy = useData('academy', (o) => getAcademy(o));
  return (
    <section className="card help">
      <img src="/mascot-question.svg" alt="" />
      <div>
        <h2>Нужна помощь?</h2>
        <p>
          Перенос, оплата, ссылка на урок: напиши менеджеру
          {of.displayName ? `. Твой менеджер ${of.displayName}` : ''}.
        </p>
        {!!academy.data?.hours.length && (
          <p className="muted small">Отвечаем: {hoursText(academy.data.hours)}.</p>
        )}
      </div>
      <div className="actions">
        {of.telegram && (
          <a className="btn btn-accent" href={of.telegram} target="_blank" rel="noreferrer">
            Telegram
          </a>
        )}
        {of.whatsapp && (
          <a className="btn btn-accent" href={of.whatsapp} target="_blank" rel="noreferrer">
            WhatsApp
          </a>
        )}
        {of.phoneE164 && (
          <a className="btn btn-ghost" href={`tel:${of.phoneE164}`}>
            <Phone size={17} /> {of.phoneE164}
          </a>
        )}
      </div>
    </section>
  );
}
