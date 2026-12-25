import type { TeacherJournalItemDto } from '@online-school/api-contracts';
import { ArrowRight, Sparkles } from 'lucide-react';
import { useRef, useState } from 'react';
import { dayKey, plural } from '../../shared/format';
import { useNow } from '../../shared/now';
import { Avatar, Badge, Empty } from '../../shared/ui';
import { weekDays } from '../../shared/WeekGrid';
import { openable, PageHead } from '../parts';
import { Ready } from '../state';
import { useUrl } from '../url';
import { JOURNAL, useEnrollments, useHere, useJournal, useWaiting } from './data';
import { dayWord, Deadline, LessonState, span } from './parts';

const STATES = ['AWAITING_CONFIRMATION', 'CONDUCTED', 'CANCELLED', 'DISPUTED'] as const;

/** Question of the page: which lessons still need a result; below it is the history. */
export function TeacherJournal() {
  const [pages, setPages] = useState(1);
  const waiting = useWaiting();
  const { get, set } = useUrl();
  const now = useNow();
  const pupils = [...new Set(useEnrollments().data?.items.map((x) => x.studentName))];
  const pupil = get('student');
  const state = STATES.find((x) => x === get('state'));
  const journal = useJournal({
    ...(pupil ? { size: 50, pages: pages * 4 } : { size: 20, pages }),
    ...(state && { state }),
  });
  // The rows stay in place while the next page is on its way.
  const kept = useRef(journal.data);
  if (journal.data) kept.current = journal.data;
  const list = { ...journal, data: journal.data ?? (pages > 1 ? kept.current : undefined) };
  const choose = (patch: Parameters<typeof set>[0]) => {
    setPages(1);
    set(patch);
  };
  return (
    <>
      <PageHead title="Журнал" />
      <Ready of={waiting} rows={2}>
        {(items) =>
          items.length ? (
            <section className="tile tone-coral waiting">
              <div>
                <h2>
                  {items.length} {plural(items.length, 'урок ждёт', 'урока ждут', 'уроков ждут')}{' '}
                  результата
                </h2>
                <p>Внесите его в течение суток после урока, иначе менеджер получит задачу.</p>
              </div>
              <ul>
                {items.map((x) => (
                  <Waiting key={x.lessonId} of={x} now={now} />
                ))}
              </ul>
            </section>
          ) : (
            <section className="tile tone-teal waiting">
              <h2>Все результаты внесены</h2>
            </section>
          )
        }
      </Ready>
      <section className="card section">
        <div className="journal-head">
          <h2>История</h2>
          <select
            className="filter-select"
            aria-label="Ученик"
            value={pupil}
            onChange={(e) => choose({ student: e.target.value || null })}
          >
            <option value="">Все ученики</option>
            {pupils.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <select
            className="filter-select"
            aria-label="Состояние"
            value={state ?? ''}
            onChange={(e) => choose({ state: e.target.value || null })}
          >
            <option value="">Любой итог</option>
            {STATES.map((x) => (
              <option key={x} value={x}>
                {x === 'CANCELLED' ? 'Отменён или не состоялся' : JOURNAL[x].text}
              </option>
            ))}
          </select>
        </div>
        <Ready of={list} rows={6}>
          {({ items, more }) => {
            const shown = items.filter(
              (x) => x.state !== 'AWAITING_REPORT' && (!pupil || x.studentName === pupil),
            );
            return (
              <>
                {shown.length ? (
                  <History of={shown} now={now} />
                ) : (
                  <Empty
                    mood="search"
                    title={
                      more
                        ? 'Среди недавних уроков таких нет'
                        : pupil || state
                          ? 'Таких уроков нет'
                          : 'Прошедших уроков пока нет'
                    }
                  >
                    {(pupil || state) && (
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={() => choose({ student: null, state: null })}
                      >
                        Показать все
                      </button>
                    )}
                  </Empty>
                )}
                {more && (
                  <button
                    type="button"
                    className="btn btn-ghost back"
                    disabled={!journal.data}
                    onClick={() => setPages(pages + 1)}
                  >
                    {pupil ? 'Искать в более ранних' : 'Показать ещё'}
                  </button>
                )}
              </>
            );
          }}
        </Ready>
      </section>
    </>
  );
}

function Waiting({ of, now }: { of: TeacherJournalItemDto; now: string }) {
  const { open } = useHere();
  return (
    <li>
      <button type="button" className="row" onClick={() => open({ lesson: of.lessonId })}>
        <Avatar name={of.studentName} />
        <span className="grow">
          <b>{of.studentName}</b>
          <span className="row-sub">
            {dayWord(of.startsAt, now)}, {span(of)}
          </span>
        </span>
        <Deadline at={of.reportDeadlineAt} now={now} />
        <span className="go">
          Внести результат <ArrowRight size={18} aria-hidden="true" />
        </span>
      </button>
    </li>
  );
}

/** The teacher looks for "last week", not for a date; older lessons are grouped by months. */
function period(iso: string, now: string) {
  const day = dayKey(iso);
  if (day >= weekDays(now, 0)[0]!) return 'Эта неделя';
  if (day >= weekDays(now, -1)[0]!) return 'Прошлая неделя';
  return new Date(iso).toLocaleDateString('ru-RU', { month: 'long', timeZone: 'Europe/Chisinau' });
}

function History({ of, now }: { of: TeacherJournalItemDto[]; now: string }) {
  const { open } = useHere();
  const groups = new Map<string, TeacherJournalItemDto[]>();
  for (const x of of) {
    const name = period(x.startsAt, now);
    groups.set(name, [...(groups.get(name) ?? []), x]);
  }
  return (
    <div className="table-wrap">
      <table className="data cards lessons">
        <thead>
          <tr>
            <th>Ученик</th>
            <th>Урок</th>
            <th>Итог</th>
          </tr>
        </thead>
        {[...groups].map(([name, lessons]) => (
          <tbody key={name}>
            <tr className="group-row">
              <th colSpan={3} className="cap-first">
                {name}
              </th>
            </tr>
            {lessons.map((x) => (
              <tr key={x.lessonId} {...openable(() => open({ lesson: x.lessonId }))}>
                <td className="cell-main">
                  <span className="line">
                    <b>{x.studentName}</b>
                    {x.kind === 'TRIAL' && (
                      <Badge tone="violet" icon={<Sparkles />}>
                        Пробный
                      </Badge>
                    )}
                  </span>
                </td>
                <td className="num">
                  {dayWord(x.startsAt, now)}, {span(x)}, {x.subjectName}
                </td>
                <td className="cell-act">
                  <LessonState of={x} />
                </td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}
