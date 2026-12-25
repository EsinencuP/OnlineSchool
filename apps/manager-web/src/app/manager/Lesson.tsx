import {
  cancelManagerLesson,
  clearManagerLessonMeetLink,
  createManagerLesson,
  listPupilSubjects,
  rescheduleManagerLesson,
  setManagerLessonMeetLink,
  type CancelManagerLessonDto,
  type CreateManagerLessonDto,
  type ManagerLessonDto,
  type PupilSubjectDto,
  type RescheduleManagerLessonDto,
} from '@online-school/api-contracts';
import { CircleCheck, Clock, Hourglass, Link2Off, Radio } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useCommand } from '../../api/command';
import { useData } from '../../api/data';
import { notify } from '../../api/toasts';
import { fmtTime, plural, relative } from '../../shared/format';
import { dayName } from '../../shared/now';
import { Avatar, Badge, Notice, Panel, type Tone } from '../../shared/ui';
import { Act, Area, Check, Form, Input, Select } from '../form';
import { label, LESSON_STATE } from '../labels';
import { copyText, Facts, Section } from '../parts';
import { useOptions } from './data';
import { pickedTime, TimePick } from './TimePick';

const FREE_HOURS = 24;
const minutesOf = (x: ManagerLessonDto) => (Date.parse(x.endsAt) - Date.parse(x.startsAt)) / 60_000;
const planned = (x: ManagerLessonDto, now: string) => x.status === 'SCHEDULED' && x.endsAt > now;
export const noLink = (x: ManagerLessonDto, now: string) => planned(x, now) && !x.meetLink;

/** What a lesson is now: the word, the colour of the calendar and the sign say the same. */
export function lessonState(x: ManagerLessonDto, now: string): { text: string; tone: Tone } {
  // A missed lesson and a late cancellation cost the family a lesson, a free cancellation does not.
  if (x.status === 'CANCELLED' && x.chargedLessons > 0)
    return { text: 'Не состоялся, списан', tone: 'neutral' };
  if (x.status !== 'SCHEDULED') return label(LESSON_STATE, x.status);
  if (x.endsAt <= now) return { text: 'Ждёт итога', tone: 'violet' };
  if (!x.meetLink) return { text: 'Нет ссылки', tone: 'yellow' };
  if (x.startsAt <= now) return { text: 'Идёт', tone: 'teal' };
  return { text: 'Назначен', tone: 'blue' };
}
export function LessonState({ of, now }: { of: ManagerLessonDto; now: string }) {
  const { text, tone } = lessonState(of, now);
  const icon =
    text === 'Нет ссылки' ? (
      <Link2Off />
    ) : text === 'Идёт' ? (
      <Radio />
    ) : text === 'Ждёт итога' ? (
      <Hourglass />
    ) : of.status === 'CONDUCTED' ? (
      <CircleCheck />
    ) : (
      <Clock />
    );
  return (
    <Badge tone={tone} icon={icon}>
      {text}
      {of.kind === 'TRIAL' && ', пробный'}
    </Badge>
  );
}

const WHO = [
  ['STUDENT', 'Семья'],
  ['TEACHER', 'Преподаватель'],
  ['ACADEMY', 'Академия'],
] as const;
/** A change that needs the consent of the director leaves the lesson as it was. */
const told = (x: ManagerLessonDto | undefined, done: string) => {
  if (x) notify(x.requiresApproval ? 'Просьба у руководителя. Урок пока на прежнем месте.' : done);
  return x;
};

/** Everything a manager may do with one lesson until it begins. */
export function LessonWindow({
  of,
  name,
  now,
  onClose,
}: {
  of: ManagerLessonDto;
  name: string;
  now: string;
  onClose: () => void;
}) {
  const open = of.status === 'SCHEDULED' && of.startsAt > now;
  const late =
    of.kind === 'REGULAR' && Date.parse(of.startsAt) - Date.parse(now) < FREE_HOURS * 3_600_000;
  const lead = of.trialBrief;
  return (
    <Panel title={name} header={<Avatar name={name} />} onClose={onClose}>
      <div className="window-cols">
        <Section title="Урок">
          <div className="lesson-when">
            <b className="cap">{dayName(of.startsAt, now)}</b>
            <span className="big num">
              {fmtTime(of.startsAt)}–{fmtTime(of.endsAt)}
            </span>
            <LessonState of={of} now={now} />
          </div>
          <Facts
            of={[
              ['Преподаватель', of.teacherName],
              ...(lead
                ? ([
                    ['Предмет', lead.subjectName],
                    ['Класс', lead.audience === 'ADULT' ? 'взрослый ученик' : lead.grade],
                  ] as [string, string | number | null][])
                : []),
              ['Длится', `${minutesOf(of)} минут`],
              ...(of.chargedLessons
                ? ([['Списано занятий', of.chargedLessons]] as [string, number][])
                : []),
            ]}
          />
          <Link
            className="link"
            to={
              lead
                ? `/manager/leads?lead=${lead.leadId}`
                : `/manager/students?student=${of.studentId}`
            }
          >
            {lead ? 'Открыть заявку' : 'Открыть карточку ученика'}
          </Link>
        </Section>
        <MeetLink of={of} open={open} />
      </div>
      {open ? (
        <Section title="Изменить">
          {late && (
            <Notice tone="yellow" icon={<Clock size={18} />}>
              До урока меньше суток ({relative(of.startsAt, now)}). Просьбу семьи о переносе или
              отмене согласует руководитель.
            </Notice>
          )}
          <div className="steps">
            <Move of={of} late={late} />
            <Cancel of={of} late={late} />
          </div>
        </Section>
      ) : (
        of.status === 'SCHEDULED' && (
          <Notice tone="violet" icon={<Hourglass size={18} />}>
            Урок уже начался. Его итог отметит преподаватель.
          </Notice>
        )
      )}
    </Panel>
  );
}

function MeetLink({ of, open }: { of: ManagerLessonDto; open: boolean }) {
  return (
    <Section title="Ссылка на урок">
      {of.meetLink ? (
        <>
          <a href={of.meetLink} target="_blank" rel="noreferrer" className="link link-long">
            {of.meetLink.replace(/^https?:\/\//, '')}
          </a>
          <button type="button" className="btn btn-sm" onClick={() => void copyText(of.meetLink!)}>
            Скопировать
          </button>
        </>
      ) : (
        <p>{open ? 'Без ссылки ученик не сможет подключиться.' : 'Ссылки не было.'}</p>
      )}
      {open && (
        <div className="steps">
          <Act
            label={of.meetLink ? 'Заменить' : 'Добавить ссылку'}
            button="Сохранить"
            look={of.meetLink ? 'btn-ghost btn-sm' : 'btn-dark btn-sm'}
            run={(command, input) => {
              const body = { url: input.url ?? '' };
              return command.run(
                body,
                (o) => setManagerLessonMeetLink(of.lessonId, body, o),
                'Ссылка сохранена',
              );
            }}
          >
            <Input
              name="url"
              label="Ссылка Google Meet"
              type="url"
              required
              placeholder="https://meet.google.com/…"
              defaultValue={of.meetLink ?? ''}
            />
          </Act>
          {of.meetLink && (
            <Act
              label="Убрать"
              button="Убрать ссылку"
              tone="btn-danger"
              run={(command) =>
                command.run(
                  of.lessonId,
                  (o) => clearManagerLessonMeetLink(of.lessonId, {}, o),
                  'Ссылка убрана',
                )
              }
            >
              <p>Ученик и преподаватель не смогут подключиться, пока нет новой ссылки.</p>
            </Act>
          )}
        </div>
      )}
    </Section>
  );
}

function Move({ of, late }: { of: ManagerLessonDto; late: boolean }) {
  const options = useOptions();
  const [who, setWho] = useState<string>('STUDENT');
  const [teacherId, setTeacher] = useState(of.teacherId);
  return (
    <Act
      label="Перенести"
      button={late && who === 'STUDENT' ? 'Попросить руководителя' : 'Перенести урок'}
      look="btn-dark btn-sm"
      run={async (command, input) => {
        const body: RescheduleManagerLessonDto = {
          newStartsAt: pickedTime(input),
          reason: input.reason ?? '',
          initiator: who as NonNullable<RescheduleManagerLessonDto['initiator']>,
          ...(teacherId !== of.teacherId ? { newTeacherId: teacherId } : {}),
          ...(late && who === 'STUDENT' ? { overrideLateRule: true } : {}),
        };
        return told(
          await command.run(body, (o) => rescheduleManagerLesson(of.lessonId, body, o)),
          'Урок перенесён',
        );
      }}
    >
      <div className="form-row">
        <Select
          label="Кто просит"
          options={WHO}
          value={who}
          onChange={(e) => setWho(e.target.value)}
        />
        <Select
          label="Преподаватель"
          value={teacherId}
          onChange={(e) => setTeacher(e.target.value)}
          options={(options.data?.teachers ?? [{ id: of.teacherId, label: of.teacherName }]).map(
            (t) => [t.id, t.label] as const,
          )}
        />
      </div>
      <TimePick key={teacherId} teacherId={teacherId} minutes={minutesOf(of)} />
      <Input name="reason" label="Причина" required minLength={3} maxLength={500} />
    </Act>
  );
}

function Cancel({ of, late }: { of: ManagerLessonDto; late: boolean }) {
  const [who, setWho] = useState<string>('STUDENT');
  const [charge, setCharge] = useState(false);
  const byFamily = late && who === 'STUDENT';
  return (
    <Act
      label="Отменить"
      button={byFamily && !charge ? 'Попросить руководителя' : 'Отменить урок'}
      tone="btn-danger"
      run={async (command, input) => {
        const body: CancelManagerLessonDto = {
          reason: input.reason ?? '',
          chargeable: byFamily && charge,
          initiator: who as NonNullable<CancelManagerLessonDto['initiator']>,
          ...(byFamily && !charge ? { overrideLateRule: true } : {}),
        };
        return told(
          await command.run(body, (o) => cancelManagerLesson(of.lessonId, body, o)),
          'Урок отменён',
        );
      }}
    >
      <Select
        label="Кто отменяет"
        options={WHO}
        value={who}
        onChange={(e) => setWho(e.target.value)}
      />
      {byFamily ? (
        <Check
          label="Отменить сразу и списать занятие: семья предупредила меньше чем за сутки"
          checked={charge}
          onChange={(e) => setCharge(e.target.checked)}
        />
      ) : (
        <p>Занятие не спишется, семья сможет выбрать другое время.</p>
      )}
      <Area name="reason" label="Причина" required minLength={3} maxLength={500} />
    </Act>
  );
}

const DURATIONS = [30, 45, 60, 90] as const;
/** A lesson out of the paid ones: pupil, subject with its teacher, free time. */
export function NewLesson({
  studentId: known,
  onClose,
}: {
  studentId?: string | undefined;
  onClose: () => void;
}) {
  const command = useCommand();
  const options = useOptions();
  const [studentId, setStudent] = useState(known ?? '');
  const [what, setWhat] = useState('');
  const [minutes, setMinutes] = useState(60);
  const subjects = useData(studentId ? `pupil-subjects?${studentId}` : null, (o) =>
    listPupilSubjects({ studentId }, o),
  );
  const choice = (subjects.data?.items ?? [])
    .filter((x) => x.state === 'ACTIVE')
    .flatMap((x) => x.teachers.map((t) => ({ id: `${x.enrollmentId}:${t.teacherId}`, x, t })));
  const picked = choice.find((c) => c.id === what) ?? choice[0];
  const free = picked ? left(picked.x) : 0;
  return (
    <Panel title="Новый урок" variant="modal" onClose={onClose}>
      <Form
        command={command}
        button="Назначить урок"
        disabled={!picked || !free}
        submit={async (input) => {
          const body: CreateManagerLessonDto = {
            teacherId: picked!.t.teacherId,
            startsAt: pickedTime(input),
            durationMinutes: minutes as CreateManagerLessonDto['durationMinutes'],
            ...(input.meetLink ? { meetLink: input.meetLink } : {}),
          };
          const done = await command.run(
            body,
            (o) => createManagerLesson(studentId, body, o),
            'Урок назначен',
          );
          if (done) onClose();
        }}
      >
        <Select
          label="Ученик"
          required
          value={studentId}
          onChange={(e) => {
            setStudent(e.target.value);
            setWhat('');
          }}
          options={[
            ['', 'Выберите ученика'],
            ...(options.data?.students ?? []).map((s) => [s.id, s.label] as const),
          ]}
        />
        {subjects.data && !choice.length && (
          <Notice tone="yellow">
            У ученика нет предмета с преподавателем. Назначьте его в карточке, вкладка «Предметы».
          </Notice>
        )}
        {picked && (
          <>
            <Select
              label="Предмет и преподаватель"
              value={picked.id}
              onChange={(e) => setWhat(e.target.value)}
              options={choice.map((c) => [c.id, `${c.x.subject}, ${c.t.fullName}`] as const)}
            />
            {free ? (
              <p className="muted">
                Можно назначить ещё {free} {plural(free, 'урок', 'урока', 'уроков')} из оплаченных.
              </p>
            ) : (
              <Notice tone="yellow">
                Свободных оплаченных уроков нет. Сначала оформите занятия и проверьте оплату.
              </Notice>
            )}
            <Select
              label="Длительность"
              value={String(minutes)}
              onChange={(e) => setMinutes(Number(e.target.value))}
              options={DURATIONS.map((x) => [String(x), `${x} минут`] as const)}
            />
            <TimePick
              key={`${picked.t.teacherId}:${minutes}`}
              teacherId={picked.t.teacherId}
              minutes={minutes}
            />
            <Input
              name="meetLink"
              label="Ссылка Google Meet"
              type="url"
              placeholder="Можно добавить позже"
            />
          </>
        )}
      </Form>
    </Panel>
  );
}
/** Paid lessons that are not in the calendar yet. */
const left = (x: PupilSubjectDto) => Math.max(0, x.remainingLessons - x.bookedLessons);
