import {
  getManagerTeacherAvailability,
  type ManagerLessonDto,
  type TeacherWindowsDto,
} from '@online-school/api-contracts';
import { ok } from '@online-school/shared';
import { ChevronLeft, ChevronRight, Link2Off, Plus } from 'lucide-react';
import type { Request } from '../../api/client';
import { useData } from '../../api/data';
import { Segmented } from '../../shared/analytics';
import { dayKey, fmtTime, fmtWeekday, hourOf } from '../../shared/format';
import { usePhone } from '../../shared/media';
import { addMonths, MonthGrid, monthKeys, monthLabel } from '../../shared/MonthGrid';
import { dayName, useNow } from '../../shared/now';
import { Empty, type Tone } from '../../shared/ui';
import {
  addDays,
  dayColumns,
  dayLabel,
  WeekGrid,
  weekDays,
  weekRangeLabel,
  type GridColumn,
  type GridItem,
} from '../../shared/WeekGrid';
import { PageHead } from '../parts';
import { Ready } from '../state';
import { useUrl } from '../url';
import { useOptions, usePupilName, useSchedule } from './data';
import { LessonState, lessonState, LessonWindow, NewLesson, noLink } from './Lesson';

const LEGEND: [string, Tone][] = [
  ['Назначен', 'blue'],
  ['Нет ссылки', 'yellow'],
  ['Идёт или проведён', 'teal'],
  ['Ждёт итога', 'violet'],
  ['Спор', 'coral'],
  ['Отменён или не состоялся', 'neutral'],
];
type View = 'week' | 'teachers' | 'month';
const STEP: Record<View, [string, string]> = {
  week: ['Предыдущая неделя', 'Следующая неделя'],
  teachers: ['Предыдущий день', 'Следующий день'],
  month: ['Предыдущий месяц', 'Следующий месяц'],
};
type Name = (x: ManagerLessonDto) => string;

/** Questions of the page: who has a lesson when, what is wrong with it, where a new one fits. */
export function Schedule() {
  const url = useUrl();
  const now = useNow();
  const phone = usePhone();
  const name = usePupilName();
  const options = useOptions();
  const today = dayKey(now);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(url.get('day')) ? url.get('day') : today;
  const wanted = url.get('view');
  // A phone has one view: the days of a week with the lessons of the chosen one.
  const view: View = !phone && (wanted === 'teachers' || wanted === 'month') ? wanted : 'week';
  const days = view === 'month' ? monthKeys(day) : weekDays(`${day}T12:00:00Z`, 0);
  const lessons = useSchedule(days[0]!, days.at(-1));
  const teacher = url.get('teacher');
  const pupil = url.get('student');
  const onlyUnlinked = url.get('link') === 'no';
  const fits = (x: ManagerLessonDto) =>
    (!teacher || x.teacherId === teacher) && (!pupil || x.studentId === pupil);
  const shown = lessons.data?.filter((x) => fits(x) && (!onlyUnlinked || noLink(x, now)));
  const unlinked = lessons.data?.filter((x) => fits(x) && noLink(x, now)).length ?? 0;
  const opened = lessons.data?.find((x) => x.lessonId === url.get('lesson'));
  const open = (lesson: string) => url.set({ lesson, day });
  const go = (to: string) => url.set({ day: to === today ? null : to, lesson: null });
  const step = (n: 1 | -1) =>
    go(view === 'month' ? addMonths(day, n) : addDays(day, view === 'teachers' ? n : n * 7));
  const away = view === 'week' && !phone ? !days.includes(today) : day !== today;
  const pick = (
    param: 'teacher' | 'student',
    all: string,
    list: { id: string; label: string }[],
  ) => (
    <select
      className="filter-select"
      aria-label={all}
      value={url.get(param)}
      onChange={(e) => url.set({ [param]: e.target.value || null })}
    >
      <option value="">{all}</option>
      {list.map((x) => (
        <option key={x.id} value={x.id}>
          {x.label}
        </option>
      ))}
    </select>
  );
  return (
    <>
      <PageHead title="Расписание">
        <button type="button" className="btn btn-dark" onClick={() => url.set({ new: '1' })}>
          <Plus size={18} aria-hidden="true" /> Новый урок
        </button>
      </PageHead>
      <section className="card section">
        <div className="toolbar">
          <div className="pager">
            <button
              type="button"
              className="icon-btn"
              aria-label={STEP[view][0]}
              onClick={() => step(-1)}
            >
              <ChevronLeft size={20} />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label={STEP[view][1]}
              onClick={() => step(1)}
            >
              <ChevronRight size={20} />
            </button>
            <h2 className="cap">
              {view === 'week'
                ? weekRangeLabel(days)
                : view === 'month'
                  ? monthLabel(day)
                  : dayLabel(day)}
            </h2>
          </div>
          {away ? (
            <button type="button" className="btn btn-sm" onClick={() => go(today)}>
              Сегодня
            </button>
          ) : null}
          <span className="grow" />
          {!phone && (
            <Segmented<View>
              label="Вид расписания"
              value={view}
              onChange={(v) => url.set({ view: v === 'week' ? null : v })}
              options={[
                ['week', 'Неделя'],
                ['teachers', 'День по преподавателям'],
                ['month', 'Месяц'],
              ]}
            />
          )}
        </div>
        <div className="toolbar">
          {view !== 'teachers' &&
            pick('teacher', 'Все преподаватели', options.data?.teachers ?? [])}
          {pick('student', 'Все ученики', options.data?.students ?? [])}
          <button
            type="button"
            className="chip"
            aria-pressed={onlyUnlinked}
            onClick={() => url.set({ link: onlyUnlinked ? null : 'no' })}
          >
            <Link2Off size={16} aria-hidden="true" /> Без ссылки{' '}
            <span className="n">{unlinked}</span>
          </button>
        </div>
        <Ready of={{ ...lessons, data: shown }} rows={8}>
          {(items) =>
            phone ? (
              <PhoneWeek
                items={items}
                days={days}
                day={day}
                now={now}
                name={name}
                go={go}
                open={open}
              />
            ) : view === 'teachers' ? (
              <ByTeachers items={items} day={day} now={now} name={name} open={open} />
            ) : view === 'month' ? (
              <MonthGrid
                anchor={day}
                today={today}
                items={items.map((x) => {
                  const { background, label, cancelled, trial } = gridItem(x, now, name(x), '');
                  return {
                    id: x.lessonId,
                    startsAt: x.startsAt,
                    title: name(x),
                    background,
                    label,
                    cancelled,
                    trial,
                  };
                })}
                onOpen={open}
                onDay={(to) => url.set({ day: to, view: 'teachers', lesson: null })}
              />
            ) : (
              <Week items={items} days={days} now={now} name={name} open={open} teacher={teacher} />
            )
          }
        </Ready>
        {!phone && (
          <div className="legend">
            {LEGEND.map(([text, tone]) => (
              <span key={text}>
                <i className={`tone-${tone}`} style={{ background: 'var(--tone-tile)' }} />
                {text}
              </span>
            ))}
            <span>
              <i className="dashed" />
              Пробный урок
            </span>
            {(view === 'teachers' || (teacher && view === 'week')) && (
              <span>
                <i style={{ background: 'rgb(0 169 174 / 26%)' }} />
                Рабочее время
              </span>
            )}
          </div>
        )}
      </section>
      {opened && (
        <LessonWindow
          key={opened.lessonId}
          of={opened}
          name={name(opened)}
          now={now}
          onClose={() => url.set({ lesson: null })}
        />
      )}
      {url.get('new') && (
        <NewLesson studentId={pupil || undefined} onClose={() => url.set({ new: null })} />
      )}
    </>
  );
}

function gridItem(x: ManagerLessonDto, now: string, title: string, subtitle: string): GridItem {
  const { text, tone } = lessonState(x, now);
  return {
    id: x.lessonId,
    startsAt: x.startsAt,
    endsAt: x.endsAt,
    title,
    subtitle,
    background: `var(--${tone}-tile)`,
    cancelled: x.status === 'CANCELLED',
    trial: x.kind === 'TRIAL',
    alert: x.status === 'DISPUTED',
    column: x.teacherId,
    label: `${fmtWeekday(x.startsAt)} ${fmtTime(x.startsAt)}, ${title}, ${x.teacherName}: ${text.toLowerCase()}`,
  };
}
const surname = (name: string) => {
  const [first = '', last] = name.split(' ');
  return last ? `${last} ${first[0]}.` : first;
};

const hours = (windows: TeacherWindowsDto['windows'], day: string) =>
  windows
    .filter((w) => dayKey(w.startsAt) === day)
    .map((w) => ({ from: hourOf(w.startsAt), to: hourOf(w.endsAt) || 24 }));
/** Working hours of the shown teachers; an error here only leaves the calendar without shading. */
function useHours(teachers: string[], from: string, to: string) {
  const range = { from: `${from}T00:00:00Z`, to: `${to}T23:00:00Z` };
  const all: Request<TeacherWindowsDto[]> = async (o) => {
    const answers = await Promise.all(
      teachers.map((id) => getManagerTeacherAvailability(id, range, o)),
    );
    const good: TeacherWindowsDto[] = [];
    for (const x of answers)
      if (x.ok) good.push(x.value);
      else return x;
    return ok(good);
  };
  return useData(teachers.length ? `manager/hours?${teachers.join()}&${from}&${to}` : null, all);
}

function Week({
  items,
  days,
  now,
  name,
  open,
  teacher,
}: {
  items: ManagerLessonDto[];
  days: string[];
  now: string;
  name: Name;
  open: (id: string) => void;
  teacher: string;
}) {
  const work = useHours(teacher ? [teacher] : [], days[0]!, days[6]!);
  const windows = work.data?.[0]?.windows;
  // Several teachers work at the same hour: on a scale of hours their lessons would be slivers.
  if (!teacher) return <WeekList items={items} days={days} now={now} name={name} open={open} />;
  return (
    <WeekGrid
      days={days}
      now={now}
      onOpen={open}
      items={items.map((x) => gridItem(x, now, name(x), surname(x.teacherName)))}
      {...(windows ? { shade: (i: number) => hours(windows, days[i]!) } : {})}
    />
  );
}

/** What needs a look is written on the card, an ordinary lesson has only its colour. */
const USUAL = ['Назначен', 'Проведён', 'Идёт'];
/** The week of the whole portfolio: lessons of a day one under another, every name is readable. */
function WeekList({
  items,
  days,
  now,
  name,
  open,
}: {
  items: ManagerLessonDto[];
  days: string[];
  now: string;
  name: Name;
  open: (id: string) => void;
}) {
  const today = dayKey(now);
  return (
    <ol className="week-list">
      {dayColumns(days).map(({ day, head, label: title }) => {
        const own = items
          .filter((x) => dayKey(x.startsAt) === day)
          .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
        return (
          <li key={day} aria-label={title}>
            <div className={`week-day-head${day === today ? ' today' : ''}`}>{head}</div>
            {own.map((x) => {
              const { text, tone } = lessonState(x, now);
              return (
                <button
                  key={x.lessonId}
                  type="button"
                  className={`week-card tone-${tone}${x.kind === 'TRIAL' ? ' trial' : ''}`}
                  aria-label={`${fmtTime(x.startsAt)}, ${name(x)}, ${x.teacherName}: ${text.toLowerCase()}`}
                  onClick={() => open(x.lessonId)}
                >
                  <b className="num">{fmtTime(x.startsAt)}</b>
                  <span className="week-name">{name(x)}</span>
                  <span>{surname(x.teacherName)}</span>
                  {!USUAL.includes(text) && <strong>{text}</strong>}
                </button>
              );
            })}
            {!own.length && <span className="muted small">нет уроков</span>}
          </li>
        );
      })}
    </ol>
  );
}

/** One day split by teachers: shows who is free when a family asks for "today at five". */
function ByTeachers({
  items,
  day,
  now,
  name,
  open,
}: {
  items: ManagerLessonDto[];
  day: string;
  now: string;
  name: Name;
  open: (id: string) => void;
}) {
  const teachers = useOptions().data?.teachers ?? [];
  const work = useHours(
    teachers.map((t) => t.id),
    day,
    day,
  );
  const columns = teachers.map((t): GridColumn => ({
    key: t.id,
    day,
    label: t.label,
    head: <span className="teacher-head">{surname(t.label)}</span>,
  }));
  const windows = (i: number) =>
    work.data?.find((x) => x.teacherId === teachers[i]!.id)?.windows ?? [];
  return (
    <WeekGrid
      columns={columns}
      now={now}
      onOpen={open}
      items={items
        .filter((x) => dayKey(x.startsAt) === day)
        .map((x) => gridItem(x, now, name(x), x.kind === 'TRIAL' ? 'пробный' : ''))}
      shade={(i) => hours(windows(i), day)}
    />
  );
}

/** On a phone: days of the week with the number of lessons, then the lessons of the chosen day. */
function PhoneWeek({
  items,
  days,
  day,
  now,
  name,
  go,
  open,
}: {
  items: ManagerLessonDto[];
  days: string[];
  day: string;
  now: string;
  name: Name;
  go: (day: string) => void;
  open: (id: string) => void;
}) {
  const of = (key: string) => items.filter((x) => dayKey(x.startsAt) === key);
  const chosen = of(day);
  return (
    <>
      <div className="phone-week" role="group" aria-label="День">
        {days.map((key) => (
          <button key={key} type="button" aria-pressed={key === day} onClick={() => go(key)}>
            <span>{fmtWeekday(`${key}T12:00:00Z`)}</span>
            <b className="num">{Number(key.slice(8))}</b>
            <small className="num">{of(key).length || ''}</small>
          </button>
        ))}
      </div>
      <h3 className="cap">{dayName(`${day}T12:00:00Z`, now)}</h3>
      {chosen.length ? (
        <ul className="rows">
          {chosen.map((x) => (
            <li key={x.lessonId}>
              <button type="button" className="row" onClick={() => open(x.lessonId)}>
                <span className="time num">{fmtTime(x.startsAt)}</span>
                <span className="grow">
                  <b>{name(x)}</b>
                  <span className="row-sub">{x.teacherName}</span>
                  <LessonState of={x} now={now} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title="Уроков нет" text="Выберите другой день." />
      )}
    </>
  );
}
