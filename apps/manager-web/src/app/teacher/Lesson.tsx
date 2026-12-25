import {
  getTeacherGoals,
  reportLessonOutcome,
  requestScheduleChange,
  type TeacherEnrollmentDto,
  type TeacherLessonCardDto,
  type TeacherLessonReportDto,
} from '@online-school/api-contracts';
import {
  BookOpen,
  CalendarClock,
  Check as Tick,
  CircleCheck,
  Flag,
  PenLine,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useCommand } from '../../api/command';
import { useData } from '../../api/data';
import { Segmented } from '../../shared/analytics';
import {
  dayKey,
  fmtDateTime,
  fmtDay,
  fmtTime,
  fromSchoolInput,
  plural,
  relative,
  schoolInput,
  schoolIso,
} from '../../shared/format';
import { useNow } from '../../shared/now';
import { subjectArt } from '../../shared/subjects';
import { Badge, Empty, Panel, SubjectSign } from '../../shared/ui';
import { Area, Form, Input } from '../form';
import { Ready } from '../state';
import { useUrl } from '../url';
import {
  enrollmentOf,
  useDay,
  useEnrollments,
  useHere,
  useHomework,
  useLesson,
  useOverview,
  useShared,
  useSkills,
} from './data';
import { HomeworkForm } from './GiveHomework';
import { minutesOf } from './hours';
import { dayWord, Deadline, LessonState, SkillStrip, span, WorkState } from './parts';
import { PupilMaterials } from './PupilMaterials';
import { SkillsEditor } from './Skills';
import { StartLesson } from './Start';

/** One lesson from preparation to the last material; opens over any page and never leaves it. */
export function LessonWindow({ id }: { id: string }) {
  const { close } = useHere();
  const now = useNow();
  const lesson = useLesson(id);
  const enrollments = useEnrollments();
  const x = lesson.data;
  return (
    <Panel
      title={x?.studentName ?? 'Урок'}
      header={x && <SubjectSign name={x.subjectName} />}
      onClose={() => close('lesson', 'step')}
    >
      <Ready of={lesson}>
        {(of) => {
          const enrollment = enrollmentOf(enrollments.data?.items, of);
          return (
            <>
              <div className="line lesson-line">
                <b className="num">
                  {dayWord(of.startsAt, now)}, {span(of)}
                </b>
                <span>{of.subjectName}</span>
                {of.kind === 'TRIAL' && (
                  <Badge tone="violet" icon={<Sparkles />}>
                    Пробный урок
                  </Badge>
                )}
                {of.endsAt <= now && <LessonState of={of} />}
                {of.state === 'AWAITING_REPORT' && of.endsAt <= now && (
                  <Deadline at={of.reportDeadlineAt} now={now} />
                )}
              </div>
              <div
                className={`lesson-flow${of.endsAt > now || of.latestReportResult === 'NOT_CONDUCTED' ? ' wide' : ''}`}
              >
                <div className="stack">
                  {of.endsAt <= now ? (
                    <AfterLesson of={of} enrollment={enrollment} />
                  ) : (
                    <BeforeLesson of={of} now={now} />
                  )}
                </div>
                {enrollment ? (
                  <Context of={enrollment} before={of.startsAt} />
                ) : (
                  of.kind === 'TRIAL' && (
                    <aside className="context">
                      <h3>Первая встреча</h3>
                      <p>
                        Навыки, цели и задания появятся, когда менеджер закрепит ученика за вами
                        после пробного урока.
                      </p>
                    </aside>
                  )
                )}
              </div>
            </>
          );
        }}
      </Ready>
    </Panel>
  );
}

// ---- before and during the lesson ----

function BeforeLesson({ of, now }: { of: TeacherLessonCardDto; now: string }) {
  const day = useDay(dayKey(of.startsAt));
  const planned = day.data?.lessons.find((x) => x.lessonId === of.lessonId);
  const running = of.startsAt <= now;
  const cancelled = of.state === 'CANCELLED';
  return (
    <>
      <section className={`card tile lesson-now tone-${subjectArt(of.subjectName).tone}`}>
        <b className="lesson-in">
          {cancelled
            ? 'Урок отменён'
            : running
              ? `Идёт до ${fmtTime(of.endsAt)}`
              : `Начнётся ${relative(of.startsAt, now).replace(/ (?=\S+$)/, '\u00a0')}`}
        </b>
        {of.actualStartedAt && (
          <span>
            Начало записано в {fmtTime(of.actualStartedAt)}. Результат внесёте после урока.
          </span>
        )}
        {!cancelled && planned && (
          <StartLesson lesson={planned} started={!!of.actualStartedAt} now={now} />
        )}
      </section>
      {!cancelled && !running && <AskSchedule of={of} now={now} />}
    </>
  );
}

const ASK = { move: 'Перенести', cancel: 'Отменить урок' };
/** The request changes nothing by itself: the manager talks to the family and moves the lesson. */
function AskSchedule({ of, now }: { of: TeacherLessonCardDto; now: string }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<keyof typeof ASK>('move');
  const command = useCommand();
  const late = Date.parse(of.startsAt) - Date.parse(now) < 48 * 3600_000;
  if (!open)
    return (
      <button type="button" className="btn btn-ghost ask-open" onClick={() => setOpen(true)}>
        <CalendarClock size={18} /> Попросить перенести или отменить
      </button>
    );
  return (
    <section className="act section">
      <h3>Просьба менеджеру</h3>
      <Segmented
        label="Что нужно"
        value={kind}
        options={Object.entries(ASK) as [keyof typeof ASK, string][]}
        onChange={setKind}
      />
      {late && (
        <div className="notice tone-yellow" role="note">
          <div>
            До урока меньше 48 часов. По регламенту так меняют расписание только при болезни или
            аварии: сразу позвоните менеджеру.
          </div>
        </div>
      )}
      <Form
        command={command}
        button="Отправить менеджеру"
        extra={
          <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>
            Отмена
          </button>
        }
        submit={async (input) => {
          const from = kind === 'move' && input.at ? fromSchoolInput(input.at) : undefined;
          const body = {
            lessonId: of.lessonId,
            // The API has no kind of a request, so the first words name it.
            reason: `${kind === 'move' ? 'Перенос' : 'Отмена'}. ${input.reason ?? ''}`,
            ...(from
              ? {
                  requestedStartAt: from,
                  requestedEndAt: new Date(Date.parse(from) + minutesOf(of) * 60_000).toISOString(),
                }
              : {}),
          };
          if (
            await command.run(
              body,
              (o) => requestScheduleChange(body, o),
              'Просьба отправлена менеджеру',
            )
          )
            setOpen(false);
        }}
      >
        {kind === 'move' && (
          <Input
            name="at"
            type="datetime-local"
            label="Когда вам удобно"
            min={schoolInput(now)}
            defaultValue={schoolInput(
              new Date(Date.parse(of.startsAt) + 24 * 3600_000).toISOString(),
            )}
            hint={`Урок длится ${minutesOf(of)} минут. Новое время станет верным, когда его согласует менеджер.`}
          />
        )}
        <Area
          name="reason"
          label="Причина"
          placeholder="Что случилось и о чём договориться с семьёй"
          required
          minLength={5}
          maxLength={450}
        />
      </Form>
    </section>
  );
}

// ---- after the lesson ----

type StepId = 'result' | 'skills' | 'homework' | 'materials';
const STEPS: { id: StepId; name: string }[] = [
  { id: 'result', name: 'Результат' },
  { id: 'skills', name: 'Навыки' },
  { id: 'homework', name: 'Задание' },
  { id: 'materials', name: 'Материалы' },
];

function AfterLesson({
  of,
  enrollment,
}: {
  of: TeacherLessonCardDto;
  enrollment: TeacherEnrollmentDto | undefined;
}) {
  const { open, close } = useHere();
  const { get } = useUrl();
  const step = STEPS.find((x) => x.id === get('step'))?.id ?? 'result';
  const done = useDone(of, enrollment);
  const last = of.reports.find((x) => x.current);
  // A lesson that did not take place has nothing to assess: its result is the whole work.
  const held = of.latestReportResult !== 'NOT_CONDUCTED';
  const go = (id: StepId) => open({ step: id });
  const next = (from: StepId) => {
    const following = STEPS[STEPS.findIndex((x) => x.id === from) + 1];
    if (following && enrollment) go(following.id);
    else close('lesson', 'step');
  };
  return (
    <>
      {enrollment && held && (
        <ol className="flow-steps" aria-label="После урока">
          {STEPS.map(({ id, name }, i) => (
            <li key={id}>
              <button
                type="button"
                className={done[id] ? 'done' : ''}
                aria-current={step === id ? 'step' : undefined}
                onClick={() => go(id)}
              >
                <i aria-hidden="true">{done[id] ? <Tick size={15} strokeWidth={3} /> : i + 1}</i>
                {name}
                {done[id] && <span className="sr-only">, сделано</span>}
              </button>
            </li>
          ))}
        </ol>
      )}
      {step === 'result' || !enrollment || !held ? (
        <Result
          of={of}
          onSaved={(result) =>
            result === 'NOT_CONDUCTED' ? close('lesson', 'step') : next('result')
          }
        />
      ) : (
        <>
          {step === 'skills' && (
            <SkillsEditor
              enrollmentId={enrollment.enrollmentId}
              basis={last?.note ?? ''}
              onSaved={() => next('skills')}
            />
          )}
          {step === 'homework' && (
            <HomeworkForm
              to={[enrollment]}
              lessonId={of.lessonId}
              onDone={() => next('homework')}
            />
          )}
          {step === 'materials' && (
            <PupilMaterials
              enrollmentId={enrollment.enrollmentId}
              lesson={{ id: of.lessonId, title: `Урок ${fmtDay(of.startsAt)}` }}
            />
          )}
          <button
            type="button"
            className={`btn ${step === 'materials' ? 'btn-dark' : 'btn-ghost'} flow-next`}
            onClick={() => (step === 'materials' ? close('lesson', 'step') : next(step))}
          >
            {step === 'materials' ? 'Готово' : 'Пропустить'}
          </button>
        </>
      )}
    </>
  );
}

/** What is already done after this lesson, read from the records themselves. */
function useDone(of: TeacherLessonCardDto, enrollment: TeacherEnrollmentDto | undefined) {
  const id = enrollment?.enrollmentId ?? null;
  const skills = useSkills(id);
  const homework = useHomework();
  const shared = useShared(id);
  const since = of.startsAt;
  return {
    result: of.state !== 'AWAITING_REPORT',
    skills: !!skills.data?.skills.some((x) => x.assessedAt && x.assessedAt >= since),
    homework: !!homework.data?.items.some(
      (x) => enrollmentOf(enrollment && [enrollment], x) && x.issuedAt >= since,
    ),
    materials: !!shared.data?.items.some((x) => !x.revokedAt && x.sharedAt >= since),
  };
}

type Kind = 'CONDUCTED' | 'NO_SHOW' | 'NOT_CONDUCTED' | 'DISPUTED';
const KINDS: Record<Kind, { name: string; note: string; hint: string; text?: string }> = {
  CONDUCTED: {
    name: 'Проведён',
    note: 'Что прошли на уроке',
    hint: 'Эта запись подставится в оценку навыков и поможет в отчёте.',
  },
  NO_SHOW: {
    name: 'Ученик не пришёл',
    note: 'Как это было',
    hint: 'Неявка считается после 15 минут ожидания.',
    text: 'Ученик не подключился, ожидание 15 минут.',
  },
  NOT_CONDUCTED: {
    name: 'Не состоялся',
    note: 'Почему урок не состоялся',
    hint: 'Менеджер прочитает причину и договорится с семьёй.',
  },
  DISPUTED: {
    name: 'Есть спор',
    note: 'В чём спор',
    hint: 'Ситуацию разберёт менеджер.',
  },
};

type Saved = (result: TeacherLessonReportDto['result']) => void;
function Result({ of, onSaved }: { of: TeacherLessonCardDto; onSaved: Saved }) {
  const last = of.reports.find((x) => x.current);
  const [edit, setEdit] = useState(false);
  if (last && !edit)
    return (
      <section className="section">
        <div className="result-done">
          <CircleCheck size={26} aria-hidden="true" />
          <div>
            <b>
              {last.studentNoShow ? 'Ученик не пришёл' : KINDS[last.result].name}
              {last.actualStartedAt &&
                `: с ${fmtTime(last.actualStartedAt)}, ${last.durationMin} ${plural(last.durationMin ?? 0, 'минута', 'минуты', 'минут')}`}
            </b>
            <p>{last.note}</p>
            <span className="muted small">
              Внесено {fmtDateTime(last.reportedAt)}
              {of.reports.length > 1 && `, версия ${last.version}`}
            </span>
          </div>
        </div>
        {of.canReport && (
          <button type="button" className="btn btn-ghost" onClick={() => setEdit(true)}>
            <PenLine size={17} /> Исправить результат
          </button>
        )}
      </section>
    );
  if (!of.canReport)
    return (
      <Empty
        mood="time"
        title="Результат изменить нельзя"
        text="Менеджер уже закрыл этот урок. Если есть ошибка, напишите менеджеру."
      />
    );
  return <ResultForm of={of} onSaved={onSaved} />;
}

function ResultForm({ of, onSaved }: { of: TeacherLessonCardDto; onSaved: Saved }) {
  const last = of.reports.find((x) => x.current);
  const [kind, setKind] = useState<Kind>(
    last ? (last.studentNoShow ? 'NO_SHOW' : last.result) : 'CONDUCTED',
  );
  const [from, setFrom] = useState(
    fmtTime(of.actualStartedAt ?? last?.actualStartedAt ?? of.startsAt),
  );
  const command = useCommand();
  const { note, hint, text } = KINDS[kind];
  const conducted = kind === 'CONDUCTED';
  const startedAt = of.actualStartedAt ?? schoolIso(dayKey(of.startsAt), from || '00:00');
  const most = Math.floor((Date.now() - Date.parse(startedAt)) / 60_000);
  const kinds = (Object.keys(KINDS) as Kind[]).filter(
    (x) => x !== 'DISPUTED' || of.kind !== 'TRIAL',
  );
  return (
    <>
      <div className="outcome-pick">
        <Segmented
          label="Чем закончился урок"
          value={kind}
          options={kinds.map((x) => [x, KINDS[x].name])}
          onChange={setKind}
        />
      </div>
      <Form
        key={kind}
        command={command}
        button="Сохранить результат"
        submit={async (input) => {
          const body = {
            result: kind === 'NO_SHOW' ? ('NOT_CONDUCTED' as const) : kind,
            note: input.note ?? '',
            ...(kind === 'NO_SHOW' ? { studentNoShow: true } : {}),
            ...(conducted
              ? { actualStartedAt: startedAt, durationMin: Number(input.duration) }
              : {}),
          };
          const saved = await command.run(
            body,
            (o) => reportLessonOutcome(of.lessonId, body, o),
            'Сохранено, менеджер подтвердит',
          );
          if (saved) onSaved(body.result);
        }}
      >
        {conducted && (
          <div className="form-row">
            <Input
              type="time"
              label="Начали в"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              disabled={!!of.actualStartedAt}
              required
              hint={of.actualStartedAt ? 'Записано кнопкой «Начать урок».' : undefined}
            />
            <Input
              name="duration"
              type="number"
              inputMode="numeric"
              label="Длился, минут"
              min={1}
              max={Math.min(480, Math.max(1, most))}
              defaultValue={last?.durationMin ?? Math.max(1, Math.min(minutesOf(of), most))}
              required
            />
          </div>
        )}
        <Area
          name="note"
          label={note}
          hint={hint}
          defaultValue={last && !command.error ? last.note : text}
          required
          minLength={5}
          maxLength={2000}
          rows={4}
        />
      </Form>
    </>
  );
}

// ---- the pupil beside the lesson ----

const Fact = ({
  Icon,
  title,
  children,
}: {
  Icon: LucideIcon;
  title: string;
  children: ReactNode;
}) => (
  <div className="context-fact">
    <h3>
      <Icon size={16} aria-hidden="true" /> {title}
    </h3>
    {children}
  </div>
);

/** Everything the teacher needs to remember about the pupil before the first word. */
export function Context({
  of,
  before: moment,
}: {
  of: TeacherEnrollmentDto;
  /** The lesson in question begins now: the previous one is before it. */
  before: string;
}) {
  const { here } = useHere();
  const id = of.enrollmentId;
  const overview = useOverview(id);
  const skills = useSkills(id);
  const goals = useData(`teacher/goals/${id}`, (o) => getTeacherGoals(id, o));
  const homework = useHomework();
  const before = overview.data?.recentLessons.find(
    (x) => x.startsAt < moment && x.status === 'CONDUCTED',
  );
  const past = useLesson(before?.lessonId ?? null);
  const note = past.data?.reports.find((x) => x.current)?.note;
  const practising = skills.data?.skills.filter((x) => x.status === 'PRACTICING') ?? [];
  const active = goals.data?.goals.filter((x) => x.status === 'ACTIVE') ?? [];
  const work = homework.data?.items.find((x) => enrollmentOf([of], x));
  return (
    <aside className="context">
      {overview.data && <SkillStrip of={overview.data.skills} legend />}
      {before && note && (
        <Fact Icon={BookOpen} title={`Прошлый урок, ${fmtDay(before.startsAt)}`}>
          <p>{note}</p>
        </Fact>
      )}
      {practising.length > 0 && (
        <Fact Icon={Sparkles} title="Сейчас отрабатывает">
          <ul className="context-list">
            {practising.slice(0, 4).map((x) => (
              <li key={x.skillId}>{x.name}</li>
            ))}
            {practising.length > 4 && <li className="muted">и ещё {practising.length - 4}</li>}
          </ul>
        </Fact>
      )}
      {active[0] && (
        <Fact Icon={Flag} title="Цель">
          <p>{active[0].text}</p>
        </Fact>
      )}
      {work && (
        <Fact Icon={PenLine} title="Последнее задание">
          <p>{work.title}</p>
          <WorkState of={work.state} />
        </Fact>
      )}
      <Link className="btn btn-ghost" to={here({ pupil: id, tab: null })}>
        Открыть ученика
      </Link>
    </aside>
  );
}
