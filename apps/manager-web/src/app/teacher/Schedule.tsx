import {
  getTeacherAvailability,
  getTeacherScheduleRequests,
  getTeacherToday,
  manageTeacherAvailability,
  type TeacherAvailabilityWindowDto,
  type TeacherTodayLessonDto,
} from '@online-school/api-contracts';
import {
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Hourglass,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { useState } from 'react';
import { read } from '../../api/client';
import { useCommand } from '../../api/command';
import { useData } from '../../api/data';
import type { Problem } from '../../api/errors';
import { notify } from '../../api/toasts';
import {
  dayKey,
  fmtDateTime,
  fmtDay,
  fmtTime,
  hourOf,
  plural,
  schoolIso,
} from '../../shared/format';
import { usePhone } from '../../shared/media';
import { useNow } from '../../shared/now';
import { subjectArt } from '../../shared/subjects';
import { Badge, Empty, Panel } from '../../shared/ui';
import { addDays, dayColumns, dayLabel, WeekGrid, type GridItem } from '../../shared/WeekGrid';
import { Input, Select } from '../form';
import { PageHead } from '../parts';
import { ProblemNote, Ready } from '../state';
import { useUrl } from '../url';
import { useFreeHours, useHere, useSteps, useWaiting, useWeek } from './data';
import { subtract, type Piece } from './hours';
import { span, when } from './parts';

const noon = (day: string) => `${day}T10:00:00Z`;
const mondayOf = (day: string) =>
  addDays(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7));

/** Question of the page: when I teach and when I am free. */
export function TeacherSchedule() {
  const { get, set } = useUrl();
  const now = useNow();
  const phone = usePhone();
  const today = dayKey(now);
  const asked = /^\d{4}-\d{2}-\d{2}$/.test(get('day')) ? get('day') : today;
  const monday = mondayOf(asked);
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const week = useWeek(days);
  const free = useFreeHours(days);
  const waiting = useWaiting();
  const { open } = useHere();
  const [adding, setAdding] = useState(false);
  const show = (day: string) => set({ day: day === today ? null : day });
  const needs = new Set(waiting.data?.map((x) => x.lessonId));
  const lessons = week.data ?? [];
  const windows = free.data?.windows.filter((x) => !x.cancelledAt) ?? [];

  // One subject is the same on every lesson and says nothing.
  const several = new Set(lessons.map((x) => x.subjectName)).size > 1;
  const items = lessons.map((x): GridItem => {
    const missing = needs.has(x.lessonId);
    const past = x.endsAt <= now;
    const state =
      x.status === 'CANCELLED'
        ? past
          ? 'не состоялся'
          : 'отменён'
        : missing
          ? 'нужен результат'
          : past
            ? 'прошёл'
            : x.kind === 'TRIAL'
              ? 'пробный урок'
              : 'впереди';
    return {
      id: x.lessonId,
      startsAt: x.startsAt,
      endsAt: x.endsAt,
      title: x.studentName,
      subtitle: several ? x.subjectName : '',
      background: missing
        ? 'var(--coral-tint)'
        : past
          ? 'var(--teal-tile)'
          : `var(--${subjectArt(x.subjectName).tone}-tile)`,
      cancelled: x.status === 'CANCELLED',
      trial: x.kind === 'TRIAL',
      alert: missing,
      label: `${x.studentName}, ${x.subjectName}, ${fmtDateTime(x.startsAt)}, ${state}`,
    };
  });
  const shade = (i: number) =>
    windows
      .filter((x) => dayKey(x.startsAt) === days[i])
      .map((x) => ({
        from: hourOf(x.startsAt),
        to: dayKey(x.endsAt) === days[i] ? hourOf(x.endsAt) : 24,
      }));

  return (
    <>
      <PageHead title="Расписание">
        <div className="month-nav">
          <button
            type="button"
            className="icon-btn"
            aria-label="Предыдущая неделя"
            onClick={() => show(addDays(monday, -7))}
          >
            <ChevronLeft size={19} />
          </button>
          <b aria-live="polite">
            {fmtDay(noon(days[0]!))} – {fmtDay(noon(days[6]!))}
          </b>
          <button
            type="button"
            className="icon-btn"
            aria-label="Следующая неделя"
            onClick={() => show(addDays(monday, 7))}
          >
            <ChevronRight size={19} />
          </button>
        </div>
        {monday !== mondayOf(today) && (
          <button type="button" className="btn btn-ghost" onClick={() => show(today)}>
            Эта неделя
          </button>
        )}
        <button type="button" className="btn btn-dark" onClick={() => setAdding(true)}>
          <CalendarPlus size={18} /> Свободные часы
        </button>
      </PageHead>
      <Ready of={week} rows={7}>
        {() =>
          phone ? (
            <Agenda
              days={days}
              day={asked}
              lessons={lessons}
              windows={windows}
              needs={needs}
              now={now}
              show={show}
            />
          ) : (
            <section className="card week-card">
              <WeekGrid
                days={days}
                items={items}
                now={now}
                shade={shade}
                onOpen={(id) => open({ lesson: id })}
              />
              <div className="legend">
                <span>
                  <i className="key-free" /> Свободны для уроков
                </span>
                {!several && lessons[0] && (
                  <span className={`tone-${subjectArt(lessons[0].subjectName).tone}`}>
                    <i style={{ background: 'var(--tone-tile)' }} /> Впереди
                  </span>
                )}
                <span>
                  <i style={{ background: 'var(--teal-tile)' }} /> Проведён
                </span>
                <span>
                  <i className="key-alert" /> Нужен результат
                </span>
                {lessons.some((x) => x.status === 'CANCELLED') && (
                  <span>
                    <i className="key-off" /> Отменён или не состоялся
                  </span>
                )}
                <span>
                  <i className="key-trial" /> Пробный
                </span>
              </div>
            </section>
          )
        }
      </Ready>
      <div className="cols-half">
        <FreeHours of={free} now={now} />
        <Requests now={now} />
      </div>
      {adding && <AddHours day={asked < today ? today : asked} onClose={() => setAdding(false)} />}
    </>
  );
}

/** On a phone a week does not fit: seven days on top, one day below. */
function Agenda({
  days,
  day,
  lessons,
  windows,
  needs,
  now,
  show,
}: {
  days: string[];
  day: string;
  lessons: TeacherTodayLessonDto[];
  windows: TeacherAvailabilityWindowDto[];
  needs: Set<string>;
  now: string;
  show: (day: string) => void;
}) {
  const { open } = useHere();
  const own = lessons.filter((x) => dayKey(x.startsAt) === day);
  const free = windows.filter((x) => dayKey(x.startsAt) === day);
  return (
    <section className="card section agenda">
      <div className="agenda-days" role="group" aria-label="День недели">
        {dayColumns(days).map((x) => {
          const count = lessons.filter(
            (l) => dayKey(l.startsAt) === x.day && l.status !== 'CANCELLED',
          ).length;
          return (
            <button
              key={x.key}
              type="button"
              aria-pressed={x.day === day}
              className={x.day === dayKey(now) ? 'today' : ''}
              aria-label={`${dayLabel(x.day)}, ${count} ${plural(count, 'урок', 'урока', 'уроков')}`}
              onClick={() => show(x.day)}
            >
              {x.head}
              <span className="dots" aria-hidden="true">
                {Array.from({ length: Math.min(count, 4) }, (_, i) => (
                  <i key={i} />
                ))}
              </span>
            </button>
          );
        })}
      </div>
      <h2 className="cap-first">{dayLabel(day)}</h2>
      {own.length ? (
        <ul className="rows">
          {own.map((x) => (
            <li key={x.lessonId}>
              <button
                type="button"
                className={`row agenda-lesson tone-${x.endsAt <= now ? 'teal' : subjectArt(x.subjectName).tone}`}
                onClick={() => open({ lesson: x.lessonId })}
              >
                <span className="agenda-time num">
                  <b>{fmtTime(x.startsAt)}</b>
                  {fmtTime(x.endsAt)}
                </span>
                <span className="grow">
                  <b>{x.studentName}</b>
                  <span className="row-sub">
                    {x.kind === 'TRIAL' ? 'Пробный урок' : x.subjectName}
                    {x.endsAt <= now && x.status !== 'CANCELLED' && ', прошёл'}
                  </span>
                </span>
                {x.status === 'CANCELLED' ? (
                  <Badge tone="neutral">{x.endsAt <= now ? 'Не состоялся' : 'Отменён'}</Badge>
                ) : (
                  needs.has(x.lessonId) && (
                    <Badge tone="coral" icon={<TriangleAlert />}>
                      Нужен результат
                    </Badge>
                  )
                )}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Уроков нет.</p>
      )}
      {free.length > 0 && (
        <p className="agenda-free">Свободны для уроков: {free.map((x) => span(x)).join(', ')}</p>
      )}
    </section>
  );
}

function FreeHours({ of, now }: { of: ReturnType<typeof useFreeHours>; now: string }) {
  const { run, busy, error } = useCommand();
  return (
    <section className="card section">
      <h2>Свободные часы до конца недели</h2>
      <p className="muted">По ним менеджер подбирает время новым ученикам.</p>
      <ProblemNote error={error} />
      <Ready of={of} rows={3}>
        {({ windows }) => {
          const shown = windows.filter((x) => !x.cancelledAt && x.endsAt > now);
          return shown.length ? (
            <ul className="rows">
              {shown.map((x) => (
                <li key={x.availabilityId} className="row">
                  <span className="grow">
                    <b className="cap-first">{dayLabel(dayKey(x.startsAt)).split(',')[0]}</b>
                    <span className="row-sub num">{span(x)}</span>
                  </span>
                  {x.occupied ? (
                    <Badge tone="blue">
                      {x.lessonCount} {plural(x.lessonCount, 'урок', 'урока', 'уроков')}
                    </Badge>
                  ) : (
                    x.startsAt > now && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={busy}
                        onClick={() =>
                          void run(
                            x.availabilityId,
                            (o) =>
                              manageTeacherAvailability(
                                { availabilityId: x.availabilityId, cancel: true },
                                o,
                              ),
                            'Часы убраны',
                          )
                        }
                      >
                        <Trash2 size={16} /> Убрать
                      </button>
                    )
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <Empty
              mood="time"
              title="Свободных часов нет"
              text="Добавьте их, чтобы менеджер мог предложить вам новых учеников."
            />
          );
        }}
      </Ready>
      <p className="muted small">
        Если в эти часы уже стоит урок, их меняет менеджер. Попросить его можно в карточке урока.
      </p>
    </section>
  );
}

function Requests({ now }: { now: string }) {
  const requests = useData('teacher/schedule-requests', (o) =>
    getTeacherScheduleRequests({ limit: 20 }, o),
  );
  return (
    <section className="card section requests">
      <h2>Мои просьбы об уроках</h2>
      <Ready of={requests} rows={2}>
        {({ items }) =>
          items.length ? (
            <ul className="rows">
              {items.map((x) => (
                <li key={x.requestId} className="row">
                  <span className="grow">
                    <b>
                      {x.studentName}
                      {x.lessonStartsAt && `, урок ${when(x.lessonStartsAt, now)}`}
                    </b>
                    <span className="row-sub">{x.reason}</span>
                    {x.requestedStartAt && (
                      <span className="row-sub">Предложили {when(x.requestedStartAt, now)}</span>
                    )}
                    {x.status === 'PENDING' ? (
                      <Badge tone="yellow" icon={<Hourglass />}>
                        Рассматривает менеджер
                      </Badge>
                    ) : (
                      <Badge tone="teal" icon={<CircleCheck />}>
                        Рассмотрена
                      </Badge>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty
              mood="rest"
              title="Просьб нет"
              text="Чтобы перенести или отменить урок, откройте его в расписании."
            />
          )
        }
      </Ready>
    </section>
  );
}

const WEEKS = [1, 2, 4, 8].map(
  (n) =>
    [
      String(n),
      n === 1 ? 'Только этот день' : `${n} ${plural(n, 'неделя', 'недели', 'недель')} подряд`,
    ] as const,
);

/** The API keeps separate windows, so "every Monday" is sent as several of them. */
function AddHours({ day: asked, onClose }: { day: string; onClose: () => void }) {
  // Today is offered only while the usual hours are still ahead.
  const [day] = useState(() =>
    schoolIso(asked, '14:00') > new Date().toISOString() ? asked : addDays(asked, 1),
  );
  const { busy, error, run } = useSteps();
  const [problem, setProblem] = useState<Problem>();
  const [reading, setReading] = useState(false);
  const [wrong, setWrong] = useState<string>();
  const add = async (form: FormData) => {
    const value = (name: string) => String(form.get(name));
    const first = value('day');
    setWrong(undefined);
    setProblem(undefined);
    if (value('to') <= value('from')) return setWrong('Окончание должно быть позже начала.');
    setReading(true);
    const pieces: Piece[] = [];
    for (let week = 0; week < Number(value('weeks')); week++) {
      const date = addDays(first, week * 7);
      const wanted = {
        startsAt: schoolIso(date, value('from')),
        endsAt: schoolIso(date, value('to')),
      };
      if (wanted.startsAt <= new Date().toISOString()) continue;
      const lessons = await read((o) => getTeacherToday({ date }, o));
      const known = await read((o) =>
        getTeacherAvailability({ from: wanted.startsAt, to: wanted.endsAt }, o),
      );
      const failed = !lessons.ok ? lessons.error : !known.ok ? known.error : undefined;
      if (failed || !lessons.ok || !known.ok) {
        setReading(false);
        return setProblem(failed);
      }
      pieces.push(
        ...subtract(wanted, [
          ...lessons.value.lessons.filter((x) => x.status !== 'CANCELLED'),
          ...known.value.windows.filter((x) => !x.cancelledAt),
        ]),
      );
    }
    setReading(false);
    if (!pieces.length)
      return setWrong('Это время уже отмечено, занято уроками или прошло. Выберите другое.');
    const saved = await run(
      pieces.map((x) => ({
        key: x.startsAt,
        input: x,
        request: (o) => manageTeacherAvailability(x, o),
      })),
      (n) =>
        `${plural(n, 'Добавлен', 'Добавлены', 'Добавлено')} ${n} ${plural(n, 'промежуток', 'промежутка', 'промежутков')}`,
    );
    if (saved.length === pieces.length) onClose();
    else if (saved.length) notify('Часть времени не сохранилась, попробуйте ещё раз.', 'error');
  };
  return (
    <Panel title="Свободные часы" variant="modal" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void add(new FormData(e.currentTarget));
        }}
      >
        <Input
          name="day"
          type="date"
          label="День"
          min={dayKey(new Date().toISOString())}
          defaultValue={day}
          required
        />
        <div className="form-row">
          <Input name="from" type="time" label="С" step={900} defaultValue="14:00" required />
          <Input name="to" type="time" label="До" step={900} defaultValue="18:00" required />
        </div>
        <Select name="weeks" label="Повторить" options={WEEKS} defaultValue="4" />
        <p className="muted small">
          Время, где уже стоят уроки или отмечены свободные часы, пропустим сами.
        </p>
        {wrong && (
          <div className="notice tone-yellow" role="alert">
            <div>{wrong}</div>
          </div>
        )}
        <ProblemNote error={error ?? problem} />
        <button type="submit" className="btn btn-dark" disabled={busy || reading}>
          {busy || reading ? 'Сохраняем…' : 'Добавить'}
        </button>
      </form>
    </Panel>
  );
}
