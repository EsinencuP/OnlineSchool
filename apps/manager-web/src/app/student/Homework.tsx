import {
  confirmStudentHomeworkUpload,
  getStudentMaterialUrl,
  requestStudentHomeworkUpload,
  saveStudentHomeworkDraft,
  submitStudentHomework,
  type HomeworkAttachmentDto,
  type HomeworkItemDto,
} from '@online-school/api-contracts';
import { ArrowRight, Download, FileText } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { write } from '../../api/client';
import { useCommand } from '../../api/command';
import { Segmented } from '../../shared/analytics';
import { fmtDateTime, fmtTime } from '../../shared/format';
import { useNow } from '../../shared/now';
import { Empty, Notice, Panel, SubjectSign, type Mood } from '../../shared/ui';
import { openFile, PageHead } from '../parts';
import { ProblemNote, Ready } from '../state';
import { Files, type PickedFile } from '../upload';
import { byDue, needsWork, useHomework } from './data';
import { HomeworkBadge } from './parts';

type View = 'todo' | 'waiting' | 'done';
const IN: Record<View, (x: HomeworkItemDto) => boolean> = {
  todo: needsWork,
  waiting: (x) => x.status === 'SUBMITTED',
  done: (x) => x.status === 'REVIEWED',
};
const NONE: Record<View, [Mood, string, string]> = {
  todo: ['done', 'Всё сделано', 'Новых заданий пока нет.'],
  waiting: [
    'rest',
    'На проверке ничего нет',
    'Отправленные работы ждут здесь ответа преподавателя.',
  ],
  done: [
    'write',
    'Принятых работ пока нет',
    'Здесь соберутся задания, которые преподаватель принял.',
  ],
};

export function StudentHomework() {
  const now = useNow();
  const homework = useHomework();
  const [params, setParams] = useSearchParams();
  const [view, setView] = useState<View>('todo');
  const items = homework.data?.items ?? [];
  const open = items.find((x) => x.homeworkId === params.get('open'));
  const count = (v: View) => (homework.data ? items.filter(IN[v]).length : undefined);
  return (
    <>
      <PageHead title="Задания">
        <Segmented
          label="Какие задания"
          value={view}
          onChange={setView}
          options={[
            ['todo', 'Сделать', count('todo')],
            ['waiting', 'На проверке', count('waiting')],
            ['done', 'Принятые', count('done')],
          ]}
        />
      </PageHead>
      <Ready of={homework} rows={5}>
        {() => {
          const list = items.filter(IN[view]).sort(byDue);
          if (view === 'done') list.reverse();
          const [mood, title, text] = NONE[view];
          return list.length ? (
            <ul className="grid-3">
              {list.map((x) => (
                <li key={x.homeworkId}>
                  <button
                    type="button"
                    className="card task-card"
                    onClick={() => setParams({ open: x.homeworkId })}
                  >
                    <span className="line">
                      <SubjectSign name={x.subjectName} />
                      <span>
                        <span className="row-sub">{x.subjectName}</span>
                      </span>
                    </span>
                    <b>{x.title}</b>
                    <span className="line">
                      <HomeworkBadge of={x} now={now} />
                      {x.draftContent && <span className="muted small">есть черновик</span>}
                    </span>
                    <ArrowRight size={20} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <section className="card">
              <Empty mood={mood} title={title} text={text} />
            </section>
          );
        }}
      </Ready>
      {open && (
        <Panel
          title={open.title}
          header={<SubjectSign name={open.subjectName} size={52} />}
          onClose={() => setParams({}, { replace: true })}
        >
          <Task key={open.homeworkId} of={open} now={now} />
        </Panel>
      )}
    </>
  );
}

const Attachments = ({ of, own }: { of: HomeworkAttachmentDto[]; own?: boolean }) =>
  of.length ? (
    <ul className="rows">
      {of.map((x) =>
        own ? (
          // The API gives no address for files sent by the pupil, only their names.
          <li key={x.fileId} className="line small">
            <FileText size={16} aria-hidden="true" /> <span>{x.fileName}</span>
          </li>
        ) : (
          <li key={x.fileId}>
            <button
              type="button"
              className="row"
              onClick={() => void openFile((o) => getStudentMaterialUrl(x.fileId, o))}
            >
              <FileText size={20} aria-hidden="true" />
              <span className="grow">{x.fileName}</span>
              <Download size={18} aria-hidden="true" />
            </button>
          </li>
        ),
      )}
    </ul>
  ) : null;

function Task({ of, now }: { of: HomeworkItemDto; now: string }) {
  const last = of.latestVersion;
  return (
    <div className="task">
      <section className="card section">
        <div className="line">
          <HomeworkBadge of={of} now={now} />
          <span className="muted">{of.teacherName}</span>
        </div>
        <h3>Что нужно сделать</h3>
        <p className="as-typed">{of.description}</p>
        {of.dueAt && <p className="muted">Сдать до {fmtDateTime(of.dueAt)}</p>}
        <Attachments of={of.attachments} />
      </section>
      <div className="stack">
        {last?.teacherComment && (
          <Notice tone={last.teacherStatus === 'REVIEWED' ? 'teal' : 'coral'}>
            <b>{of.teacherName}:</b> {last.teacherComment}
          </Notice>
        )}
        {needsWork(of) ? <Answer of={of} /> : null}
        {of.versions.length > 0 && (
          <section className="card section">
            <h3>{needsWork(of) ? 'Что уже отправлено' : 'Моя работа'}</h3>
            <ol className="history">
              {[...of.versions].reverse().map((x) => (
                <li key={x.versionNumber} className="history-item">
                  <span className="muted small">{fmtDateTime(x.submittedAt)}</span>
                  <p className="as-typed">{x.content}</p>
                  <Attachments of={x.attachments} own />
                  {x.versionNumber !== last?.versionNumber && x.teacherComment && (
                    <p className="small">
                      <b>Ответ:</b> {x.teacherComment}
                    </p>
                  )}
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>
    </div>
  );
}

/** Typed text is kept on the server: a closed tab or a dead phone does not lose the work. */
function useDraft(homeworkId: string, text: string, initial: string) {
  const [state, setState] = useState<{ at?: string; failed?: boolean }>({});
  const saved = useRef(initial);
  const latest = useRef(text);
  latest.current = text;
  const running = useRef(false);
  const again = useRef(false);
  const save = useCallback(async () => {
    // A text typed while the previous one is on its way goes right after it, even from a closed page.
    if (running.current) return void (again.current = true);
    const content = latest.current;
    if (content === saved.current) return;
    running.current = true;
    // The last text simply replaces the one before it, so a lost answer holds nothing back.
    const result = await write(
      (o) => saveStudentHomeworkDraft(homeworkId, { content }, o),
      crypto.randomUUID(),
    );
    running.current = false;
    if (result.ok) saved.current = content;
    setState(result.ok ? { at: new Date().toISOString() } : { failed: true });
    if (!again.current) return;
    again.current = false;
    void save();
  }, [homeworkId]);
  useEffect(() => {
    if (text === saved.current) return;
    const timer = setTimeout(() => void save(), 1200);
    return () => clearTimeout(timer);
  }, [text, save]);
  const { failed } = state;
  useEffect(() => {
    if (!failed) return;
    const timer = setInterval(() => void save(), 10_000);
    return () => clearInterval(timer);
  }, [failed, save]);
  useEffect(() => () => void save(), [save]);
  return {
    state,
    /** After the work is sent there is nothing left to keep. */
    settle: () => (saved.current = latest.current),
  };
}

function Answer({ of }: { of: HomeworkItemDto }) {
  // A work returned for changes is continued, not typed again.
  const [initial] = useState(of.draftContent || of.latestVersion?.content || '');
  const [text, setText] = useState(initial);
  const [files, setFiles] = useState<PickedFile[]>([]);
  const command = useCommand();
  const draft = useDraft(of.homeworkId, text, of.draftContent ?? initial);
  const id = useId();
  return (
    <form
      className="card form"
      onSubmit={(e) => {
        e.preventDefault();
        if (command.busy) return;
        const body = { content: text, fileIds: files.map((x) => x.id) };
        void command
          .run(body, (o) => submitStudentHomework(of.homeworkId, body, o), 'Работа отправлена')
          .then((sent) => sent && draft.settle());
      }}
    >
      <div className="field">
        <label htmlFor={id}>
          <h3>{of.latestVersion ? 'Исправленный ответ' : 'Мой ответ'}</h3>
        </label>
        <textarea
          id={id}
          rows={9}
          required
          maxLength={10_000}
          value={text}
          placeholder="Напиши решение или коротко объясни, что на фото"
          onChange={(e) => setText(e.target.value)}
        />
        <span className="hint" role="status">
          {draft.state.failed
            ? 'Черновик пока не сохранён. Проверь интернет, попробуем ещё раз сами.'
            : draft.state.at
              ? `Черновик сохранён в ${fmtTime(draft.state.at)}`
              : 'Черновик сохраняется сам'}
        </span>
      </div>
      <Files
        label="Добавить фото или файл"
        hint="До 20 файлов, каждый до 50 МБ"
        files={files}
        onChange={setFiles}
        add={(upload, file) =>
          upload.send(
            file,
            (f) => (o) =>
              requestStudentHomeworkUpload(
                of.homeworkId,
                { fileName: f.name, mimeType: f.type, fileSizeBytes: f.size },
                o,
              ),
            (x) => ({ id: x.fileId, url: x.uploadUrl }),
            (x) => (o) => confirmStudentHomeworkUpload(of.homeworkId, x, o),
          )
        }
      />
      <ProblemNote error={command.error} />
      <button type="submit" className="btn btn-dark" disabled={command.busy || !text.trim()}>
        {command.busy ? 'Отправляем…' : 'Отправить на проверку'}
      </button>
    </form>
  );
}
