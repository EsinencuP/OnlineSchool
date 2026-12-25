import {
  assignManagerTeacher,
  finishPupilSubject,
  listManagerTeachers,
  listPupilSubjects,
  listSubjects,
  pausePupilSubject,
  returnPupilSubject,
  revokeManagerTeacher,
  type FinishSubjectDto,
  type PupilSubjectDto,
} from '@online-school/api-contracts';
import { useState } from 'react';
import { useData } from '../../api/data';
import { fmtDate, plural } from '../../shared/format';
import { Empty, SubjectSign } from '../../shared/ui';
import { Act, Area, Check, Input, Select } from '../form';
import { SUBJECT_EVENT, SUBJECT_STATE } from '../labels';
import { Mark, Section, today } from '../parts';
import { Ready } from '../state';

const lessons = (n: number) => `${n} ${plural(n, 'урок', 'урока', 'уроков')}`;

/** What the pupil learns, with whom, and how many paid lessons are left. */
export function PupilSubjects({ studentId }: { studentId: string }) {
  const data = useData(`pupil-subjects?${studentId}`, (o) => listPupilSubjects({ studentId }, o));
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
                <SubjectCard key={x.enrollmentId} of={x} />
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

function SubjectCard({ of }: { of: PupilSubjectDto }) {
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
        <Mark map={SUBJECT_STATE} code={of.state} />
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
          <>
            <AssignTeacher studentId={of.studentId} subjectId={of.subjectId} />
            <Act
              label="Пауза"
              button="Поставить на паузу"
              run={(command, input) => {
                const body = {
                  reason: input.reason ?? '',
                  ...(input.returnOn ? { returnOn: input.returnOn } : {}),
                  ...(input.cancel ? { cancelLessons: true } : {}),
                };
                return command.run(body, (o) => pausePupilSubject(id, body, o), 'Предмет на паузе');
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
          </>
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
        {of.state !== 'ENDED' && (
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
              return command.run(body, (o) => finishPupilSubject(id, body, o), 'Предмет завершён');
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
        )}
      </div>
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
