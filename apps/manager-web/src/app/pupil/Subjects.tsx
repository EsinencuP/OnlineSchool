import {
  assignManagerTeacher,
  finishPupilSubject,
  listManagerSubscriptions,
  listManagerTeachers,
  listPupilSubjects,
  listSubjects,
  pausePupilSubject,
  returnPupilSubject,
  revokeManagerTeacher,
  type FinishSubjectDto,
  type ManagerSubscriptionDto,
  type PupilSubjectDto,
} from '@online-school/api-contracts';
import { Snowflake } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useData } from '../../api/data';
import { fmtDate, plural } from '../../shared/format';
import { Badge, Empty, SubjectSign } from '../../shared/ui';
import { Act, Area, Check, Input, Select } from '../form';
import { SUBJECT_EVENT, SUBJECT_STATE } from '../labels';
import { Mark, Section, today } from '../parts';
import { Ready } from '../state';

const lessons = (n: number) => `${n} ${plural(n, 'урок', 'урока', 'уроков')}`;

const useSubjects = (studentId: string) =>
  useData(`pupil-subjects?${studentId}`, (o) => listPupilSubjects({ studentId }, o));
/** The paid period of a subject that is still open: a freeze belongs to it, not to the subject. */
function usePeriod(studentId: string) {
  const data = useData(`manager/students/${studentId}/subscriptions`, (o) =>
    listManagerSubscriptions(studentId, o),
  );
  return (enrollmentId: string) =>
    data.data?.find(
      (x) => x.enrollmentId === enrollmentId && (x.status === 'ACTIVE' || x.status === 'FROZEN'),
    );
}

/** A subject on a pause and a frozen period are different things and never share a word. */
function SubjectMark({ of, period }: { of: PupilSubjectDto; period: Period }) {
  if (of.state !== 'ACTIVE' || period?.status !== 'FROZEN')
    return <Mark map={SUBJECT_STATE} code={of.state} />;
  return (
    <Badge tone="blue" icon={<Snowflake />}>
      Заморожен{period.frozenUntil && ` до ${fmtDate(period.frozenUntil)}`}
    </Badge>
  );
}
type Period = ManagerSubscriptionDto | undefined;

/** The first thing a family asks about: how many lessons are left and until when. */
export function PupilBalances({ studentId, edit }: { studentId: string; edit: ReactNode }) {
  const subjects = useSubjects(studentId);
  const period = usePeriod(studentId);
  return (
    <Section title="Занятия">
      <Ready of={subjects} rows={2}>
        {({ items }) => {
          const going = items.filter((x) => x.state !== 'ENDED');
          if (!going.length) return <p>Предметов пока нет.</p>;
          return (
            <ul className="rows">
              {going.map((x) => {
                const paid = period(x.enrollmentId);
                return (
                  <li key={x.enrollmentId} className="row">
                    <SubjectSign name={x.subject} size={40} />
                    <span className="grow">
                      <b>{x.subject}</b>
                      <span className="row-sub">
                        {paid
                          ? `осталось ${x.remainingLessons} из ${paid.totalLessons}, до ${fmtDate(paid.endsAt)}`
                          : x.remainingLessons
                            ? `осталось ${lessons(x.remainingLessons)}`
                            : 'оплаченных занятий нет'}
                      </span>
                    </span>
                    <SubjectMark of={x} period={paid} />
                  </li>
                );
              })}
            </ul>
          );
        }}
      </Ready>
      {edit}
    </Section>
  );
}

/** What the pupil learns, with whom, and how many paid lessons are left. */
export function PupilSubjects({ studentId }: { studentId: string }) {
  const data = useSubjects(studentId);
  const period = usePeriod(studentId);
  return (
    <>
      <Section title="Добавить занятия">
        <p>Новый предмет появится вместе с преподавателем.</p>
        <AssignTeacher studentId={studentId} />
      </Section>
      <Ready of={data} rows={3}>
        {({ items }) =>
          items.length ? (
            <div className="window-cols">
              {items.map((x) => (
                <SubjectCard key={x.enrollmentId} of={x} period={period(x.enrollmentId)} />
              ))}
            </div>
          ) : (
            <section className="card">
              <Empty title="Предметов пока нет" text="Выберите предмет и преподавателя." />
            </section>
          )
        }
      </Ready>
    </>
  );
}

function SubjectCard({ of, period }: { of: PupilSubjectDto; period: Period }) {
  const id = of.enrollmentId;
  const booked = of.bookedLessons > 0 && (
    <Check
      name="cancel"
      required
      label={`Отменить назначенные занятия: ${lessons(of.bookedLessons)}. Оплаченные занятия не сгорят`}
    />
  );
  const reason = <Area name="reason" label="Причина" required minLength={5} maxLength={500} />;
  return (
    <section className="card section">
      <div className="cell-person">
        <SubjectSign name={of.subject} />
        <div>
          <h3>{of.subject}</h3>
          <span>
            осталось {lessons(of.remainingLessons)}, назначено {of.bookedLessons}
          </span>
        </div>
        <span className="grow" />
        <SubjectMark of={of} period={period} />
      </div>
      {of.teachers.map((t) => (
        <div key={t.assignmentId} className="record">
          <span>
            <b>{t.fullName}</b>, с {fmtDate(t.since)}
          </span>
          <Act
            label="Завершить работу с преподавателем"
            button="Завершить"
            tone="btn-danger"
            look="link"
            run={(command, input) => {
              const body = { reason: input.reason ?? '' };
              return command.run(
                body,
                (o) => revokeManagerTeacher(t.assignmentId, body, o),
                'Назначение завершено',
              );
            }}
          >
            <p>Сначала перенесите или отмените будущие уроки с этим преподавателем.</p>
            {reason}
          </Act>
        </div>
      ))}
      {of.state === 'ACTIVE' && !of.teachers.length && <p>Преподаватель не назначен.</p>}
      <div className="steps">
        {of.state === 'ACTIVE' && (
          <AssignTeacher studentId={of.studentId} subjectId={of.subjectId} />
        )}
        {of.state !== 'ACTIVE' && (
          <Act
            label="Вернуть предмет"
            button="Вернуть"
            look="btn-dark btn-sm"
            run={(command, input) => {
              const body = { reason: input.reason ?? '' };
              return command.run(
                body,
                (o) => returnPupilSubject(id, body, o),
                'Предмет снова идёт',
              );
            }}
          >
            {reason}
          </Act>
        )}
      </div>
      {of.state !== 'ENDED' && (
        <details>
          <summary>
            {of.state === 'ACTIVE' ? 'Поставить на паузу или завершить' : 'Завершить предмет'}
          </summary>
          <div className="steps">
            {of.state === 'ACTIVE' && (
              <Act
                label="Пауза"
                button="Поставить на паузу"
                run={(command, input) => {
                  const body = {
                    reason: input.reason ?? '',
                    ...(input.returnOn ? { returnOn: input.returnOn } : {}),
                    ...(input.cancel ? { cancelLessons: true } : {}),
                  };
                  return command.run(
                    body,
                    (o) => pausePupilSubject(id, body, o),
                    'Предмет на паузе',
                  );
                }}
              >
                <p>Срок оплаченных занятий продолжает идти. Чтобы продлить его, нужна заморозка.</p>
                {reason}
                <Input
                  name="returnOn"
                  label="Когда вернётся"
                  type="date"
                  min={today()}
                  hint="В этот день появится задача позвонить семье"
                />
                {booked}
              </Act>
            )}
            <Act
              label="Завершить предмет"
              button="Завершить"
              tone="btn-danger"
              run={(command, input) => {
                const body: FinishSubjectDto = {
                  reason: input.reason ?? '',
                  ...(input.cancel ? { cancelLessons: true } : {}),
                  ...(input.remainder
                    ? { remainder: input.remainder as NonNullable<FinishSubjectDto['remainder']> }
                    : {}),
                };
                return command.run(
                  body,
                  (o) => finishPupilSubject(id, body, o),
                  'Предмет завершён',
                );
              }}
            >
              {reason}
              {of.remainingLessons > 0 && (
                <Select
                  name="remainder"
                  label={`Что делать с остатком: ${lessons(of.remainingLessons)}`}
                  required
                  options={[
                    ['', 'Выберите'],
                    ['KEEP', 'Сохранить до конца срока, семья может вернуться'],
                    ['REFUND', 'Вернуть деньги, появится задача на возврат'],
                  ]}
                />
              )}
              {booked}
            </Act>
          </div>
        </details>
      )}
      {of.history.length > 0 && (
        <details>
          <summary>История предмета: {of.history.length}</summary>
          {of.history.map((e) => (
            <div key={e.id} className="record">
              <span>
                <b>{SUBJECT_EVENT[e.kind]}</b>, {fmtDate(e.at)}
                {e.returnOn && `, вернётся ${fmtDate(e.returnOn)}`}
              </span>
              <span>{e.reason}</span>
              <span className="muted">
                {e.author}. Оставалось {lessons(e.remainingLessons)}
                {e.remainder && (e.remainder === 'KEEP' ? ', сохранены' : ', на возврат')}
                {e.cancelledLessons > 0 && `, отменено ${lessons(e.cancelledLessons)}`}
              </span>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}

function AssignTeacher({ studentId, subjectId }: { studentId: string; subjectId?: string }) {
  return (
    <Act
      label={subjectId ? 'Назначить преподавателя' : 'Предмет и преподаватель'}
      button="Назначить"
      look={subjectId ? 'btn-ghost btn-sm' : 'btn-dark btn-sm'}
      run={(command, input) => {
        const body = {
          subjectId: subjectId ?? input.subjectId ?? '',
          teacherId: input.teacherId ?? '',
          basis: input.basis ?? '',
        };
        return command.run(
          body,
          (o) => assignManagerTeacher(studentId, body, o),
          'Преподаватель назначен',
        );
      }}
    >
      <TeacherFields subjectId={subjectId} />
    </Act>
  );
}
function TeacherFields({ subjectId }: { subjectId: string | undefined }) {
  const [chosen, choose] = useState(subjectId ?? '');
  const subjects = useData(subjectId ? null : 'subjects', (o) => listSubjects(o));
  const teachers = useData(chosen ? `manager/teachers?subject=${chosen}` : null, (o) =>
    listManagerTeachers({ subjectId: chosen }, o),
  );
  const fit = teachers.data?.items.filter((t) => t.teachesSubject) ?? [];
  return (
    <>
      {!subjectId && (
        <Select
          name="subjectId"
          label="Предмет"
          required
          value={chosen}
          onChange={(e) => choose(e.target.value)}
          options={[
            ['', 'Выберите предмет'],
            ...(subjects.data?.items ?? [])
              .filter((s) => !s.closedAt)
              .map((s) => [s.id, s.name] as const),
          ]}
        />
      )}
      {chosen && (
        <Select
          name="teacherId"
          label="Преподаватель"
          required
          options={[
            ['', teachers.data && !fit.length ? 'Этот предмет никто не ведёт' : 'Выберите'],
            ...fit.map(
              (t) =>
                [
                  t.teacherId,
                  `${t.fullName}: учеников ${t.activeStudents}, свободно ${Math.floor(t.freeMinutesNext7Days / 60)} ч за неделю`,
                ] as const,
            ),
          ]}
        />
      )}
      <Input
        name="basis"
        label="Почему именно этот преподаватель"
        required
        minLength={3}
        maxLength={500}
        placeholder="Например, понравился на пробном уроке"
      />
    </>
  );
}
