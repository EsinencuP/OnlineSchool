import type { TeacherTodayLessonDto } from '@online-school/api-contracts';
import {
  ArrowRight,
  CircleCheck,
  ClipboardCheck,
  FileText,
  PenLine,
  Sparkles,
  TriangleAlert,
  VideoOff,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { dayKey, fmtDayLong, fmtTime, plural, relative } from '../../shared/format';
import { usePhone } from '../../shared/media';
import { useNow } from '../../shared/now';
import { subjectArt } from '../../shared/subjects';
import { Badge, Empty, type Tone } from '../../shared/ui';
import { addDays, dayColumns, dayLabel } from '../../shared/WeekGrid';
import { ProblemNote, Ready } from '../state';
import {
  enrollmentOf,
  useCheckpoints,
  useEnrollments,
  useHere,
  useHomework,
  useLesson,
  useWaiting,
  useWeek,
} from './data';
import { Context } from './Lesson';
import { Deadline, dayWord, when } from './parts';
import { StartLesson } from './Start';

/** Question of the page: what must I do now. First the lesson, then the three queues of work. */
export function TeacherHome() {
  const now = useNow();
  const phone = usePhone();
  const today = dayKey(now);
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const week = useWeek(days);
  const enrollments = useEnrollments();
  const lessons = week.data?.filter((x) => x.status !== 'CANCELLED') ?? [];
  const next = lessons.find((x) => x.endsAt > now);
  const enrollment = next && enrollmentOf(enrollments.data?.items, next);
  return (
    <>
      <Ready of={week} rows={3}>
        {() => (
          <div className="home-top">
            <div className="home-now">
              <NextLesson of={next} now={now} />
              <Results now={now} />
            </div>
            {!phone && next && enrollment && (
              <section className="card home-pupil">
                <h2>Перед уроком</h2>
                <Context of={enrollment} before={next.startsAt} />
              </section>
            )}
          </div>
        )}
      </Ready>
      <Queues />
      <Ready of={week} rows={2}>
        {() => <Days days={days} lessons={lessons} now={now} />}
      </Ready>
    </>
  );
}

function NextLesson({ of, now }: { of: TeacherTodayLessonDto | undefined; now: string }) {
  const { here } = useHere();
  const soon = of && dayKey(of.startsAt) === dayKey(now);
  const card = useLesson(soon ? of.lessonId : null);
  if (!of)
    return (
      <section className="next-hero squared tone-teal">
        <div>
          <p className="cap-first">{fmtDayLong(now)}</p>
          <h1>Уроков на неделю нет</h1>
          <Link className="btn btn-dark" to="/teacher/schedule">
            Отметить свободные часы
          </Link>
        </div>
        <img src="/mascot-rest.svg" alt="" />
      </section>
    );
  const running = of.startsAt <= now;
  return (
    <section className={`next-hero squared tone-${subjectArt(of.subjectName).tone}`}>
      <div>
        <p className="cap-first">{fmtDayLong(now)}</p>
        <h1>
          {running
            ? `Урок идёт до ${fmtTime(of.endsAt)}`
            : soon
              ? `Урок в ${fmtTime(of.startsAt)}`
              : `Урок ${when(of.startsAt, now)}`}{' '}
          {soon && !running && <span className="next-in">{relative(of.startsAt, now)}</span>}
        </h1>
        <p className="next-who">
          <span>
            <b>{of.studentName}</b>, {of.subjectName}
          </span>
          {of.kind === 'TRIAL' && (
            <Badge tone="violet" icon={<Sparkles />}>
              Пробный урок
            </Badge>
          )}
        </p>
        <div className="line">
          <StartLesson lesson={of} started={!!card.data?.actualStartedAt} now={now} />
          <Link
            className={`btn ${running ? 'btn-ghost next-open' : 'btn-dark'}`}
            to={here({ lesson: of.lessonId })}
          >
            Открыть урок
          </Link>
        </div>
      </div>
      <img src={subjectArt(of.subjectName).icon} alt="" />
    </section>
  );
}

// ---- what waits for the teacher ----

/** The results come first: they have a deadline of 24 hours. */
function Results({ now }: { now: string }) {
  const { here } = useHere();
  const waiting = useWaiting();
  if (!waiting.data?.length) return <ProblemNote error={waiting.error} />;
  return (
    <Queue
      tone="coral"
      Icon={ClipboardCheck}
      title="Внести результат"
      done="Все результаты внесены"
      to="/teacher/journal"
      of={waiting.data.map((x) => ({
        id: x.lessonId,
        title: x.studentName,
        about: <Deadline at={x.reportDeadlineAt} now={now} />,
        to: here({ lesson: x.lessonId }),
      }))}
    />
  );
}

const SHOWN = 3;
interface Work {
  id: string;
  title: string;
  about: ReactNode;
  to: string;
}

function Queues() {
  const waiting = useWaiting();
  const homework = useHomework();
  const checkpoints = useCheckpoints();
  const works = homework.data?.items
    .filter((x) => x.state === 'AWAITING_REVIEW')
    .sort((a, b) => (a.latestSubmittedAt ?? '').localeCompare(b.latestSubmittedAt ?? ''));
  const reviews = checkpoints.data?.items.filter((x) => x.state === 'PENDING').reverse();
  const problem = homework.error ?? checkpoints.error;
  if (waiting.data && works && reviews && !waiting.data.length && !works.length && !reviews.length)
    return (
      <section className="card">
        <Empty
          mood="done"
          title="Всё сделано"
          text="Результаты внесены, работы проверены, отчёты готовы."
        />
      </section>
    );
  return (
    <>
      <ProblemNote error={problem} />
      <div className="queues">
        <Queue
          tone="blue"
          Icon={PenLine}
          title="Проверить работы"
          done="Все работы проверены"
          to="/teacher/homework"
          of={works?.map((x) => ({
            id: x.deliveryId,
            title: x.studentName,
            about: x.title,
            to: `/teacher/homework?open=${x.deliveryId}`,
          }))}
        />
        <Queue
          tone="violet"
          Icon={FileText}
          title="Подвести итоги"
          done="Все отчёты готовы"
          to="/teacher/checkpoints"
          of={reviews?.map((x) => ({
            id: x.checkpointId,
            title: x.studentName,
            about: x.type === 'LESSON_4' ? 'Разбор навыков' : 'Отчёт для семьи',
            to: `/teacher/checkpoints?open=${x.checkpointId}`,
          }))}
        />
      </div>
    </>
  );
}

function Queue({
  tone,
  Icon,
  title,
  done,
  to,
  of,
}: {
  tone: Tone;
  Icon: LucideIcon;
  title: string;
  done: string;
  to: string;
  of: Work[] | undefined;
}) {
  if (of && !of.length)
    return (
      <section className="queue empty-queue">
        <h2>
          <CircleCheck size={22} aria-hidden="true" /> {done}
        </h2>
      </section>
    );
  return (
    <section className={`queue tone-${tone}`}>
      <h2>
        <Icon size={20} aria-hidden="true" /> {title}
        {of && <b className="queue-count num">{of.length}</b>}
      </h2>
      <ul>
        {of?.slice(0, SHOWN).map((x) => (
          <li key={x.id}>
            <Link className="queue-row" to={x.to}>
              <span className="grow">
                <b>{x.title}</b>
                <span className="queue-about">{x.about}</span>
              </span>
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
      {of && of.length > SHOWN && (
        <Link className="link" to={to}>
          Ещё {of.length - SHOWN}
        </Link>
      )}
    </section>
  );
}

// ---- seven days ----

function Days({
  days,
  lessons,
  now,
}: {
  days: string[];
  lessons: TeacherTodayLessonDto[];
  now: string;
}) {
  const { here } = useHere();
  const unlinked = lessons.filter((x) => x.meetLinkState === 'MISSING' && x.endsAt > now);
  return (
    <section className="card section">
      <div className="card-head">
        <h2>
          Семь дней: {lessons.length} {plural(lessons.length, 'урок', 'урока', 'уроков')}
        </h2>
        <Link className="link" to="/teacher/schedule">
          Всё расписание
        </Link>
      </div>
      <ol className="days">
        {dayColumns(days).map((x) => {
          const own = lessons.filter((l) => dayKey(l.startsAt) === x.day);
          return (
            <li
              key={x.key}
              className={[x.day === dayKey(now) && 'today', !own.length && 'free']
                .filter(Boolean)
                .join(' ')}
            >
              <Link
                className="day-name"
                to={`/teacher/schedule?day=${x.day}`}
                aria-label={dayLabel(x.day)}
              >
                {x.head}
              </Link>
              {own.map((l) => (
                <Link
                  key={l.lessonId}
                  to={here({ lesson: l.lessonId })}
                  className={`day-lesson tone-${subjectArt(l.subjectName).tone}${l.endsAt <= now ? ' past' : ''}${l.kind === 'TRIAL' ? ' trial' : ''}`}
                >
                  <b className="num">{fmtTime(l.startsAt)}</b>
                  <span>{l.studentName}</span>
                  {l.meetLinkState === 'MISSING' && l.endsAt > now && (
                    <VideoOff size={15} role="img" aria-label="нет ссылки на встречу" />
                  )}
                </Link>
              ))}
              {!own.length && <span className="muted small">Нет уроков</span>}
            </li>
          );
        })}
      </ol>
      {unlinked[0] && (
        <div className="notice tone-yellow" role="note">
          <TriangleAlert size={18} aria-hidden="true" />
          <div>
            Нет ссылки на встречу: {unlinked[0].studentName}, {dayWord(unlinked[0].startsAt, now)}
            {unlinked.length > 1 && ` и ещё ${unlinked.length - 1}`}. Напишите менеджеру заранее.
          </div>
        </div>
      )}
    </section>
  );
}
