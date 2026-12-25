import { issueTeacherHomework, type TeacherEnrollmentDto } from '@online-school/api-contracts';
import { useState } from 'react';
import { useCommand } from '../../api/command';
import { fmtDateTime, fromSchoolInput, plural, schoolInput } from '../../shared/format';
import { Avatar, Panel } from '../../shared/ui';
import { Area, Check, Form, Input, Select } from '../form';
import { Ready } from '../state';
import { Files, type PickedFile } from '../upload';
import { useEnrollments, useLibrary } from './data';
import { addMaterial } from './parts';

const MOST_FILES = 5;

/** One homework for one or several pupils of the same subject. */
export function HomeworkForm({
  to,
  lessonId,
  onDone,
}: {
  to: TeacherEnrollmentDto[];
  lessonId?: string;
  onDone?: () => void;
}) {
  const command = useCommand();
  const library = useLibrary();
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [round, setRound] = useState(0);
  // Only a typed term is kept here: the suggested one follows the choice of pupils.
  const [due, setDue] = useState<string>();
  const next = to.length === 1 ? to[0]!.nextLessonAt : null;
  const known = library.data?.items.filter((x) => x.status === 'VERIFIED') ?? [];
  const free = known.filter((x) => !files.some((f) => f.id === x.fileId));
  return (
    <Form
      key={round}
      command={command}
      button={to.length > 1 ? `Выдать ${to.length} ученикам` : 'Выдать задание'}
      disabled={!to.length}
      submit={async (input) => {
        const body = {
          enrollmentIds: to.map((x) => x.enrollmentId),
          title: input.title ?? '',
          description: input.description ?? '',
          ...(input.dueAt ? { dueAt: fromSchoolInput(input.dueAt) } : {}),
          ...(lessonId ? { lessonId } : {}),
          ...(files.length ? { attachmentFileIds: files.map((x) => x.id) } : {}),
        };
        if (!(await command.run(body, (o) => issueTeacherHomework(body, o), 'Задание выдано')))
          return;
        setFiles([]);
        setDue(undefined);
        setRound(round + 1);
        onDone?.();
      }}
    >
      <Input
        name="title"
        label="Название"
        placeholder="Например, Дроби, номера 1–6"
        required
        maxLength={200}
      />
      <Area
        name="description"
        label="Что сделать"
        placeholder="Номера, условия, на что обратить внимание"
        required
        maxLength={5000}
        rows={4}
      />
      <Input
        name="dueAt"
        type="datetime-local"
        label="Сдать до"
        min={schoolInput(new Date().toISOString())}
        value={due ?? (next ? schoolInput(next) : '')}
        onChange={(e) => setDue(e.target.value)}
        hint={
          next && due === undefined
            ? `Предложили начало следующего урока, ${fmtDateTime(next)}.`
            : 'Можно оставить пустым, тогда срока не будет.'
        }
      />
      <div className="field">
        <span className="field-name">Файлы</span>
        {free.length > 0 && files.length < MOST_FILES && (
          <select
            aria-label="Приложить из материалов"
            value=""
            onChange={(e) => {
              const picked = known.find((x) => x.fileId === e.target.value);
              if (picked) setFiles([...files, { id: picked.fileId, name: picked.fileName }]);
            }}
          >
            <option value="">Приложить из материалов…</option>
            {free.map((x) => (
              <option key={x.fileId} value={x.fileId}>
                {x.fileName}
              </option>
            ))}
          </select>
        )}
        <Files
          label="Загрузить новый файл"
          files={files}
          onChange={setFiles}
          add={addMaterial}
          max={MOST_FILES}
        />
      </div>
    </Form>
  );
}

/** Opened from the list of homework: first who, then what. */
export function GiveHomework({ onClose }: { onClose: () => void }) {
  const all = useEnrollments();
  const [subject, setSubject] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  return (
    <Panel title="Новое задание" onClose={onClose}>
      <Ready of={all}>
        {({ items }) => {
          const subjects = [...new Map(items.map((x) => [x.subjectId, x.subjectName]))];
          const current = subject || (subjects[0]?.[0] ?? '');
          const pupils = items.filter((x) => x.subjectId === current);
          const to = pupils.filter((x) => picked.includes(x.enrollmentId));
          return (
            <div className="give">
              <section className="section">
                <h3>Кому</h3>
                {subjects.length > 1 && (
                  <Select
                    label="Предмет"
                    options={subjects}
                    value={current}
                    onChange={(e) => setSubject(e.target.value)}
                  />
                )}
                <div className="checks">
                  {pupils.map((x) => (
                    <Check
                      key={x.enrollmentId}
                      label={
                        <span className="line">
                          <Avatar name={x.studentName} /> {x.studentName}
                        </span>
                      }
                      checked={picked.includes(x.enrollmentId)}
                      onChange={(e) =>
                        setPicked(
                          e.target.checked
                            ? [...picked, x.enrollmentId]
                            : picked.filter((id) => id !== x.enrollmentId),
                        )
                      }
                    />
                  ))}
                </div>
                <p className="muted small" role="status">
                  {to.length
                    ? `Получат ${to.length} ${plural(to.length, 'ученик', 'ученика', 'учеников')}`
                    : 'Выберите хотя бы одного ученика.'}
                </p>
              </section>
              <section className="section">
                <h3>Что</h3>
                <HomeworkForm to={to} onDone={onClose} />
              </section>
            </div>
          );
        }}
      </Ready>
    </Panel>
  );
}
