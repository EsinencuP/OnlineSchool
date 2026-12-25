import {
  disputeStudentLessonDeduction,
  getStudentLessonHistory,
  requestStudentLessonReschedule,
  type LessonCardDto,
  type LessonHistoryItemDto,
} from '@online-school/api-contracts';
import { CalendarClock, CircleCheck, CircleSlash, UserX } from 'lucide-react';
import { useState } from 'react';
import { useCommand } from '../../api/command';
import { useData } from '../../api/data';
import { byNumber } from '../../api/pages';
import { Segmented } from '../../shared/analytics';
import { dayKey, fmtDay, fmtTime, fmtWeekday, plural } from '../../shared/format';
import { MiniCalendar } from '../../shared/MiniCalendar';
import { monthLabel } from '../../shared/MonthGrid';
import { subjectArt } from '../../shared/subjects';
import { dayName, useNow } from '../../shared/now';
import { Badge, Empty, Panel, SubjectSign } from '../../shared/ui';
import { addDays } from '../../shared/WeekGrid';
import { Area, Form, Input } from '../form';
import { PageHead } from '../parts';
import { Ready } from '../state';
import { useUpcoming } from './data';
import { Join } from './parts';

const groups = <T,>(items: T[], key: (x: T) => string) => {
  const map = new Map<string, T[]>();
  for (const x of items) map.set(key(x), [...(map.get(key(x)) ?? []), x]);
  return [...map];
};
const useHistory = () =>
  useData('student/lessons/history', (o) =>
    byNumber((page) => getStudentLessonHistory({ page, pageSize: 100 }, o)),
  );

export function StudentLessons() {
  const now = useNow();
  const [view, setView] = useState<'ahead' | 'past'>('ahead');
  const [subject, setSubject] = useState<string>();
  const [day, setDay] = useState<string>();
  const upcoming = useUpcoming();
  const history = useHistory();
  const lessons = [...(upcoming.data?.items ?? []), ...(history.data?.items ?? [])];
  const names = [...new Set(lessons.map((x) => x.subjectName))];
  const shown = (x: { subjectName: string; scheduledAt: string }) =>
    (!subject || x.subjectName === subject) && (!day || dayKey(x.scheduledAt) === day);
  return (
    <>
      <PageHead title="Расписание">
        <Segmented
          label="Какие уроки"
          value={view}
          onChange={(next) => {
            setView(next);
            setDay(undefined);
          }}
          options={[
            ['ahead', 'Впереди'],
            ['past', 'Прошедшие'],
          ]}
        />
      </PageHead>
      {names.length > 1 && (
        <div className="chips" role="group" aria-label="Предмет">
          <button
            type="button"
            className="chip"
            aria-pressed={!subject}
            onClick={() => setSubject(undefined)}
          >
            Все предметы
          </button>
          {names.map((x) => (
            <button
              key={x}
              type="button"
              className="chip"
              aria-pressed={subject === x}
              onClick={() => setSubject(x)}
            >
              <span className={`chip-sign tone-${subjectArt(x).tone}`}>
                <img src={subjectArt(x).symbol} alt="" />
              </span>
              {x}
            </button>
          ))}
        </div>
      )}
      <div className="cols-side">
        <div className="stack">
          {day && (
            <div className="line">
              <b className="cap">{dayName(`${day}T12:00:00Z`, now)}</b>
              <button type="button" className="link small" onClick={() => setDay(undefined)}>
                Показать все дни
              </button>
            </div>
          )}
          {view === 'ahead' ? (
            <Ready of={upcoming} rows={5}>
              {({ items }) => (
                <Ahead
                  of={items.filter(shown)}
                  next={items.find((x) => x.status === 'SCHEDULED')}
                  now={now}
                  day={day}
                />
              )}
            </Ready>
          ) : (
            <Ready of={history} rows={5}>
              {({ items }) => <Past of={items.filter(shown)} />}
            </Ready>
          )}
        </div>
        <MiniCalendar
          now={now}
          busy={
            new Set(
              lessons
                .filter((x) => !subject || x.subjectName === subject)
                .map((x) => dayKey(x.scheduledAt)),
            )
          }
          picked={day}
          onPick={(next) => {
            setDay(next === day ? undefined : next);
            setView(next < dayKey(now) ? 'past' : 'ahead');
          }}
        />
      </div>
    </>
  );
}

function Ahead({
  of,
  next,
  now,
  day,
}: {
  of: LessonCardDto[];
  /** The nearest lesson of all subjects, also when a filter hides it. */
  next: LessonCardDto | undefined;
  now: string;
  day: string | undefined;
}) {
  const [moving, setMoving] = useState<LessonCardDto>();
  const [asked, setAsked] = useState<string[]>([]);
  if (!of.length)
    return (
      <section className="card">
        <Empty
          mood="rest"
          title={day ? 'В этот день уроков нет' : 'Уроков впереди нет'}
          text={day ? undefined : 'Менеджер напишет, когда расписание обновится.'}
        />
      </section>
    );
  return (
    <>
      {groups(of, (x) => dayKey(x.scheduledAt)).map(([key, items]) => (
        <section key={key} className="day-group">
          <h2 className="cap">{dayName(`${key}T12:00:00Z`, now)}</h2>
          <ul className="rows">
            {items.map((x) => (
              <li key={x.lessonId} className="lesson-row card">
                <b className="lesson-time">{fmtTime(x.scheduledAt)}</b>
                <SubjectSign name={x.subjectName} />
                <div className="grow">
                  <b>{x.subjectName}</b>
                  <span className="row-sub">
                    {x.teacherName}, {x.durationMinutes} минут
                  </span>
                  {x.originalScheduledAt && x.originalScheduledAt !== x.scheduledAt && (
                    <Badge tone="violet" icon={<CalendarClock />}>
                      Перенесён с {fmtDay(x.originalScheduledAt)}, {fmtTime(x.originalScheduledAt)}
                    </Badge>
                  )}
                </div>
                {x === next && <Join lesson={x} now={now} />}
                {x.canRequestReschedule &&
                  (asked.includes(x.lessonId) ? (
                    <Badge tone="teal" icon={<CircleCheck />}>
                      Просьба у менеджера
                    </Badge>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm move-btn"
                      onClick={() => setMoving(x)}
                    >
                      <CalendarClock size={18} aria-hidden="true" />
                      Перенести
                    </button>
                  ))}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {moving && (
        <Move
          of={moving}
          now={now}
          onDone={() => setAsked((all) => [...all, moving.lessonId])}
          onClose={() => setMoving(undefined)}
        />
      )}
    </>
  );
}

function Move({
  of,
  now,
  onDone,
  onClose,
}: {
  of: LessonCardDto;
  now: string;
  onDone: () => void;
  onClose: () => void;
}) {
  const command = useCommand();
  return (
    <Panel title="Попросить перенос" variant="modal" onClose={onClose}>
      <p>
        {of.subjectName}, {dayName(of.scheduledAt, now)} в {fmtTime(of.scheduledAt)}. Менеджер
        подберёт новое время и напишет. До ответа урок остаётся в расписании.
      </p>
      <Form
        command={command}
        button="Отправить просьбу"
        submit={async ({ preferredDate = '', reason = '' }) => {
          const body = { preferredDate, reason };
          const sent = await command.run(
            body,
            (o) => requestStudentLessonReschedule(of.lessonId, body, o),
            'Просьба отправлена менеджеру',
          );
          if (!sent) return;
          onDone();
          onClose();
        }}
      >
        <Input
          name="preferredDate"
          type="date"
          label="Какой день удобен"
          required
          min={addDays(dayKey(now), 1)}
        />
        <Area name="reason" label="Почему нужно перенести" required maxLength={500} />
      </Form>
    </Panel>
  );
}

const RESULT = {
  COMPLETED: { text: 'Проведён', tone: 'teal', icon: <CircleCheck /> },
  NO_SHOW: { text: 'Тебя не было', tone: 'coral', icon: <UserX /> },
  CANCELLED: { text: 'Отменён', tone: 'neutral', icon: <CircleSlash /> },
} as const;

function Past({ of }: { of: LessonHistoryItemDto[] }) {
  const [wrong, setWrong] = useState<LessonHistoryItemDto>();
  const [picking, setPicking] = useState(false);
  if (!of.length)
    return (
      <section className="card">
        <Empty mood="time" title="Прошедших уроков нет" />
      </section>
    );
  return (
    <>
      {of.some((x) => x.canDispute) && (
        <div className="line wrong-line">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            aria-expanded={picking}
            onClick={() => setPicking(!picking)}
          >
            {picking ? 'Всё верно' : 'Урок отмечен неверно?'}
          </button>
          {picking && <span role="status">Выбери этот урок ниже.</span>}
        </div>
      )}
      {groups(of, (x) => dayKey(x.scheduledAt).slice(0, 7)).map(([month, items]) => (
        <section key={month} className="card section">
          <div className="card-head">
            <h2 className="cap">{monthLabel(`${month}-01`)}</h2>
            <span className="muted">
              {items.length} {plural(items.length, 'урок', 'урока', 'уроков')}
            </span>
          </div>
          <ul className="rows">
            {items.map((x) => {
              const { text, tone, icon } = RESULT[x.attendanceStatus];
              return (
                <li key={x.lessonId} className="row past-row">
                  <span className="date-block">
                    <b>{fmtDay(x.scheduledAt)}</b>
                    <span>
                      {fmtWeekday(x.scheduledAt)}, {fmtTime(x.scheduledAt)}
                    </span>
                  </span>
                  <SubjectSign name={x.subjectName} />
                  <span className="grow">
                    <b>{x.subjectName}</b>
                    <span className="row-sub">
                      {x.lessonDeducted
                        ? x.balanceAfter === null
                          ? 'урок списан'
                          : `списан, в периоде осталось ${Number(x.balanceAfter)}`
                        : 'не списан'}
                    </span>
                  </span>
                  <Badge tone={tone} icon={icon}>
                    {text}
                  </Badge>
                  {picking && x.canDispute && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm wrong-btn"
                      aria-label={`Урок ${fmtDay(x.scheduledAt)} отмечен неверно`}
                      onClick={() => setWrong(x)}
                    >
                      Этот урок
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {wrong && <Dispute of={wrong} onClose={() => setWrong(undefined)} />}
    </>
  );
}

function Dispute({ of, onClose }: { of: LessonHistoryItemDto; onClose: () => void }) {
  const command = useCommand();
  return (
    <Panel title="Урок отмечен неверно" variant="modal" onClose={onClose}>
      <p>
        {of.subjectName}, {fmtDay(of.scheduledAt)} в {fmtTime(of.scheduledAt)}. Расскажи, как было.
        Менеджер проверит и ответит.
      </p>
      <Form
        command={command}
        button="Отправить"
        submit={async ({ description = '' }) => {
          const body = { description };
          const sent = await command.run(
            body,
            (o) => disputeStudentLessonDeduction(of.lessonId, body, o),
            'Менеджер проверит этот урок',
          );
          if (sent) onClose();
        }}
      >
        <Area
          name="description"
          label="Что произошло"
          required
          minLength={10}
          maxLength={1000}
          hint="Например: урок не начался, преподаватель не подключился"
        />
      </Form>
    </Panel>
  );
}
