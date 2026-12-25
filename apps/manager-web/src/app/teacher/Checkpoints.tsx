import {
  completeTeacherCheckpoint,
  getTeacherCheckpoint,
  getTeacherLesson,
  publishTeacherReport,
  saveTeacherReportDraft,
  type TeacherCheckpointCardDto,
  type TeacherCheckpointItemDto,
} from '@online-school/api-contracts';
import { ok } from '@online-school/shared';
import { ArrowRight, CircleCheck, FileText, Send, Sprout } from 'lucide-react';
import { useState } from 'react';
import { useCommand } from '../../api/command';
import { useData } from '../../api/data';
import { dayKey, fmtDate, fmtDay, plural } from '../../shared/format';
import { useNow } from '../../shared/now';
import { Avatar, Badge, Empty, Panel } from '../../shared/ui';
import { Area, Form, Input } from '../form';
import { PageHead } from '../parts';
import { ProblemNote, Ready } from '../state';
import { useUrl } from '../url';
import { useCheckpoints, useJournal, useMe, useSkills } from './data';
import { useShown } from './parts';
import { SkillsEditor } from './Skills';

const KIND = {
  LESSON_4: { name: 'Разбор навыков', tone: 'blue', Icon: Sprout },
  LESSON_8: { name: 'Отчёт для семьи', tone: 'violet', Icon: FileText },
} as const;

/** Question of the page: which reviews and reports the pupils wait for. */
export function TeacherCheckpoints() {
  const list = useCheckpoints();
  const { get, set } = useUrl();
  const now = useNow();
  const opened = get('open');
  return (
    <>
      <PageHead
        title="Отчёты"
        text="После каждых четырёх уроков разбираем навыки, после восьми пишем отчёт."
      />
      <Ready of={list}>
        {({ items }) => {
          const pending = items.filter((x) => x.state === 'PENDING').reverse();
          const closed = items.filter((x) => x.state === 'COMPLETED');
          return (
            <>
              {pending.length ? (
                <ul className="report-tiles">
                  {pending.map((x) => (
                    <li key={x.checkpointId}>
                      <Tile of={x} now={now} open={() => set({ open: x.checkpointId })} />
                    </li>
                  ))}
                </ul>
              ) : (
                <section className="card">
                  <Empty
                    mood="done"
                    title="Все отчёты готовы"
                    text="Следующий появится сам, когда у ученика наберётся четыре подтверждённых урока."
                  />
                </section>
              )}
              {closed.length > 0 && <Finished of={closed} open={(id) => set({ open: id })} />}
            </>
          );
        }}
      </Ready>
      {opened && <Checkpoint key={opened} id={opened} onClose={() => set({ open: null })} />}
    </>
  );
}

function Finished({ of, open }: { of: TeacherCheckpointItemDto[]; open: (id: string) => void }) {
  const { shown, more } = useShown(of, 6, (count) => `Показать все ${count}`);
  return (
    <section className="card section">
      <h2>Готовые</h2>
      <ul className="rows">
        {shown.map((x) => (
          <li key={x.checkpointId}>
            <button type="button" className="row" onClick={() => open(x.checkpointId)}>
              <Avatar name={x.studentName} />
              <span className="grow">
                <b>{x.studentName}</b>
                <span className="row-sub">
                  {KIND[x.type].name}, {x.confirmedLessonCount}{' '}
                  {plural(x.confirmedLessonCount, 'урок', 'урока', 'уроков')}
                </span>
              </span>
              {x.completedAt && <span className="muted small">{fmtDate(x.completedAt)}</span>}
              <ArrowRight size={18} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      {more}
    </section>
  );
}

function Tile({ of, now, open }: { of: TeacherCheckpointItemDto; now: string; open: () => void }) {
  const { name, tone, Icon } = KIND[of.type];
  const days = Math.round(
    (Date.parse(dayKey(now)) - Date.parse(dayKey(of.triggeredAt))) / 86_400_000,
  );
  return (
    <button type="button" className={`tile report-tile tone-${tone}`} onClick={open}>
      <span className="report-kind">
        <Icon size={19} aria-hidden="true" /> {name}
      </span>
      <b>{of.studentName}</b>
      <span>
        {of.subjectName}, {of.confirmedLessonCount}{' '}
        {plural(of.confirmedLessonCount, 'урок', 'урока', 'уроков')} позади
      </span>
      <span className="report-foot">
        <span>
          {days > 0
            ? `Ждёт ${days} ${plural(days, 'день', 'дня', 'дней')}, с ${fmtDay(of.triggeredAt)}`
            : 'Появился сегодня'}
        </span>
        <ArrowRight size={20} aria-hidden="true" />
      </span>
    </button>
  );
}

function Checkpoint({ id, onClose }: { id: string; onClose: () => void }) {
  const card = useData(`teacher/checkpoint/${id}`, (o) => getTeacherCheckpoint(id, o));
  const x = card.data;
  return (
    <Panel
      title={x ? `${KIND[x.type].name}: ${x.studentName}` : 'Отчёт'}
      header={x && <Avatar name={x.studentName} size="lg" />}
      onClose={onClose}
    >
      <Ready of={card} rows={5}>
        {(of) =>
          of.state === 'COMPLETED' ? (
            <Closed of={of} />
          ) : (
            <div className="lesson-flow">
              <div className="stack">
                {of.type === 'LESSON_4' ? (
                  <SkillReview of={of} onDone={onClose} />
                ) : (
                  <Report of={of} onDone={onClose} />
                )}
              </div>
              <Notes of={of} />
            </div>
          )
        }
      </Ready>
    </Panel>
  );
}

/** What the teacher wrote after the lessons of this period: a report is built from it. */
function Notes({ of }: { of: TeacherCheckpointCardDto }) {
  const journal = useJournal({ size: 50, pages: 2 });
  const count = of.type === 'LESSON_4' ? 4 : 8;
  const until = of.suggestedPeriodEnd ?? of.triggeredAt;
  const ids = journal.data?.items
    .filter(
      (x) =>
        x.studentId === of.studentId &&
        x.subjectName === of.subjectName &&
        x.state === 'CONDUCTED' &&
        x.startsAt <= until,
    )
    .slice(0, count)
    .map((x) => x.lessonId);
  const lessons = useData(ids?.length ? `teacher/notes/${ids.join()}` : null, async (o) => {
    const answers = await Promise.all((ids ?? []).map((id) => getTeacherLesson(id, o)));
    const notes = [];
    for (const answer of answers) {
      if (!answer.ok) return answer;
      const note = answer.value.reports.find((x) => x.current)?.note;
      if (note) notes.push({ id: answer.value.lessonId, at: answer.value.startsAt, note });
    }
    return ok(notes);
  });
  return (
    <aside className="context">
      <h3>Ваши записи об уроках</h3>
      {ids && !ids.length ? (
        <p className="muted">Записей за этот период нет.</p>
      ) : (
        <Ready of={lessons} rows={3}>
          {(notes) => (
            <ol className="notes">
              {notes.map((x) => (
                <li key={x.id}>
                  <b className="num">{fmtDay(x.at)}</b>
                  <span>{x.note}</span>
                </li>
              ))}
            </ol>
          )}
        </Ready>
      )}
    </aside>
  );
}

function SkillReview({ of, onDone }: { of: TeacherCheckpointCardDto; onDone: () => void }) {
  const command = useCommand();
  return (
    <>
      <section className="section">
        <h3>1. Обновите уровни</h3>
        <SkillsEditor
          enrollmentId={of.enrollmentId}
          basis={`Разбор навыков после ${of.confirmedLessonCount} уроков`}
        />
      </section>
      <section className="section">
        <h3>2. Напишите вывод</h3>
        <Form
          command={command}
          button="Завершить разбор"
          submit={async ({ summary = '' }) => {
            const body = { teacherSummary: summary };
            const done = await command.run(
              body,
              (o) => completeTeacherCheckpoint(of.checkpointId, body, o),
              'Разбор завершён',
            );
            if (done) onDone();
          }}
        >
          <Area
            name="summary"
            label="Что изменилось за четыре урока"
            hint="Уровни навыков сохранятся вместе с выводом такими, какие они сейчас."
            required
            minLength={5}
            maxLength={2000}
            rows={4}
          />
        </Form>
      </section>
    </>
  );
}

const FIELDS = [
  ['achievements', 'Чему научился', 'Что теперь получается без подсказок'],
  ['growthAreas', 'Над чем работаем', 'Что пока даётся с трудом'],
  ['recommendations', 'Что делать дальше', 'Как помочь дома и что будет на уроках'],
] as const;
type Text = Record<(typeof FIELDS)[number][0], string>;

/** Draft, then the text exactly as the family gets it, then publishing: it cannot be undone. */
function Report({ of, onDone }: { of: TeacherCheckpointCardDto; onDone: () => void }) {
  const saved = of.report;
  const skills = useSkills(of.enrollmentId);
  const me = useMe().data?.displayName ?? '';
  const [text, setText] = useState<Text>({
    achievements: saved?.achievements ?? '',
    growthAreas: saved?.growthAreas ?? '',
    recommendations: saved?.recommendations ?? '',
  });
  const [sign, setSign] = useState(saved?.teacherSignature);
  const [check, setCheck] = useState(false);
  const command = useCommand();
  const names = (status: string) =>
    (skills.data?.skills ?? []).filter((x) => x.status === status).map((x) => x.name);
  const hints: Partial<Text> = {
    achievements: list('Уверенно применяет', names('APPLYING')),
    growthAreas: list('Отрабатываем', names('PRACTICING')),
    recommendations: list('Начали разбирать', names('FAMILIARIZING')),
  };
  const body = { ...text, teacherSignature: (sign ?? me).trim() };
  const save = () =>
    command.run(body, (o) => saveTeacherReportDraft(of.checkpointId, body, o), 'Черновик сохранён');

  if (check)
    return (
      <>
        <article className="report-preview squared">
          {FIELDS.map(([key, title]) => (
            <section key={key}>
              <h3>{title}</h3>
              <p className="as-typed">{text[key]}</p>
            </section>
          ))}
          <p className="report-sign">{body.teacherSignature}</p>
        </article>
        <p>Ученик сразу увидит отчёт в своём кабинете. Изменить его после этого нельзя.</p>
        <ProblemNote error={command.error} />
        <div className="line">
          <button
            type="button"
            className="btn btn-dark"
            disabled={command.busy}
            onClick={async () => {
              const done = await command.run(
                [of.checkpointId, 'publish'],
                (o) => publishTeacherReport(of.checkpointId, o),
                'Отчёт опубликован',
              );
              if (done) onDone();
            }}
          >
            <Send size={18} /> Опубликовать отчёт
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={command.busy}
            onClick={() => setCheck(false)}
          >
            Вернуться к правке
          </button>
        </div>
      </>
    );
  return (
    <Form
      command={command}
      button="Проверить и опубликовать"
      submit={async () => {
        if (await save()) setCheck(true);
      }}
      extra={
        <button
          type="button"
          className="btn btn-ghost"
          disabled={
            command.busy || !body.teacherSignature || Object.values(text).some((x) => !x.trim())
          }
          onClick={() => void save()}
        >
          Сохранить черновик
        </button>
      }
    >
      {of.suggestedPeriodStart && of.suggestedPeriodEnd && (
        <p className="muted">
          Восемь уроков с {fmtDate(of.suggestedPeriodStart)} по {fmtDate(of.suggestedPeriodEnd)}.
          {saved && ' Черновик уже сохранён.'}
        </p>
      )}
      {FIELDS.map(([key, title, placeholder]) => (
        <div key={key} className="report-field">
          <Area
            label={title}
            placeholder={placeholder}
            value={text[key]}
            onChange={(e) => setText({ ...text, [key]: e.target.value })}
            required
            maxLength={5000}
            rows={4}
          />
          {hints[key] && !text[key].includes(hints[key]!) && (
            <button
              type="button"
              className="insert"
              onClick={() =>
                setText({
                  ...text,
                  [key]: [text[key].trim(), hints[key]].filter(Boolean).join('\n'),
                })
              }
            >
              Вставить из карты навыков: <span>{hints[key]}</span>
            </button>
          )}
        </div>
      ))}
      <Input
        label="Подпись"
        value={sign ?? me}
        onChange={(e) => setSign(e.target.value)}
        required
        maxLength={200}
      />
    </Form>
  );
}
const list = (start: string, names: string[]) =>
  names.length ? `${start}: ${names.join(', ')}.` : '';

function Closed({ of }: { of: TeacherCheckpointCardDto }) {
  const { report } = of;
  return (
    <>
      <div className="line">
        <Badge tone="teal" icon={<CircleCheck />}>
          {report ? 'Опубликован' : 'Завершён'} {of.completedAt && fmtDate(of.completedAt)}
        </Badge>
        {report && (
          <span className="muted">
            Уроки с {fmtDate(report.periodStart)} по {fmtDate(report.periodEnd)}
          </span>
        )}
      </div>
      <article className="report-preview squared">
        {report ? (
          <>
            {FIELDS.map(([key, title]) => (
              <section key={key}>
                <h3>{title}</h3>
                <p className="as-typed">{report[key]}</p>
              </section>
            ))}
            <p className="report-sign">{report.teacherSignature}</p>
          </>
        ) : (
          <section>
            <h3>Вывод преподавателя</h3>
            <p className="as-typed">{of.teacherSummary}</p>
          </section>
        )}
      </article>
    </>
  );
}
