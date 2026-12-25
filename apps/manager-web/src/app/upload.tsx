import {
  confirmContractDocumentUpload,
  requestContractDocumentUpload,
  type RequestContractDocumentDto,
} from '@online-school/api-contracts';
import { FileText, Paperclip, X } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import type { Request } from '../api/client';
import { useCommand } from '../api/command';
import { Input } from './form';
import { ProblemNote } from './state';

const WAIT = 'Подождите, файл ещё загружается.';
const LOST = 'Файл не загрузился. Проверьте связь и выберите его ещё раз.';

/** Asks for an address, sends the file straight to the storage and has the server check it. */
export function useUpload() {
  const command = useCommand();
  const [text, setText] = useState<string>();
  /** The whole way of the file, not only the two commands around it. */
  const [busy, setBusy] = useState(false);
  const way = async <T, R>(
    file: File,
    request: (file: File) => Request<T>,
    place: (answer: T) => { id: string; url: string },
    confirm: (id: string) => Request<R>,
  ): Promise<string | undefined> => {
    setText(`Загружаем и проверяем: ${file.name}`);
    const answer = await command.run([file.name, file.size, file.type], request(file));
    if (!answer) return void setText(undefined);
    const { id, url } = place(answer);
    try {
      const sent = await fetch(url, {
        method: 'PUT',
        body: file,
        headers: { 'Content-Type': file.type },
      });
      if (!sent.ok) throw new Error();
    } catch {
      return void setText(LOST);
    }
    const checked = await command.run(id, confirm(id));
    setText(undefined);
    return checked === undefined ? undefined : id;
  };
  const send: typeof way = async (...step) => {
    setBusy(true);
    const id = await way(...step);
    setBusy(false);
    return id;
  };
  return { send, text, setText, busy, error: command.error };
}

export interface PickedFile {
  id: string;
  name: string;
}
/** Several files one after another; every file is already checked when it appears in the list. */
export function Files({
  label,
  hint,
  files,
  onChange,
  add,
  max = 20,
}: {
  label: string;
  hint?: string;
  files: PickedFile[];
  onChange: (files: PickedFile[]) => void;
  /** Uploads one file and returns its id; the state and refusals are shown here. */
  add: (upload: ReturnType<typeof useUpload>, file: File) => Promise<string | undefined>;
  max?: number;
}) {
  const upload = useUpload();
  const id = useId();
  const pick = async (list: FileList | null) => {
    if (upload.busy) return;
    let next = files;
    for (const file of [...(list ?? [])].slice(0, max - files.length)) {
      const done = await add(upload, file);
      if (!done) break;
      next = [...next, { id: done, name: file.name }];
      onChange(next);
    }
  };
  return (
    <div className="files">
      {files.length > 0 && (
        <ul className="rows">
          {files.map((x) => (
            <li key={x.id} className="row">
              <FileText size={19} aria-hidden="true" />
              <span className="grow ellipsis">{x.name}</span>
              <button
                type="button"
                className="icon-btn"
                aria-label={`Убрать файл ${x.name}`}
                onClick={() => onChange(files.filter((f) => f !== x))}
              >
                <X size={17} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {files.length < max && (
        <label className={`btn btn-ghost${upload.busy ? ' busy' : ''}`} htmlFor={id}>
          <Paperclip size={17} /> {label}
          <input
            id={id}
            type="file"
            multiple={max > 1}
            className="sr-only"
            onChange={(e) => {
              const input = e.target;
              // The form around waits for the file: without it the work would go away incomplete.
              input.setCustomValidity(WAIT);
              void pick(input.files).then(() => {
                input.value = '';
                input.setCustomValidity('');
              });
            }}
          />
        </label>
      )}
      <span className="hint" role="status">
        {upload.text ?? hint}
      </span>
      <ProblemNote error={upload.error} />
    </div>
  );
}

const WRONG = 'Подходят PDF, JPG и PNG.';
const TYPES = ['application/pdf', 'image/jpeg', 'image/png'];

/** Uploads a private file at once; the form gets the id of the checked file in a hidden field. */
export function FileInput({
  label,
  kind,
  name = 'documentId',
  required,
}: {
  label: string;
  kind: NonNullable<RequestContractDocumentDto['kind']>;
  name?: string;
  required?: boolean;
}) {
  const upload = useUpload();
  const [id, setId] = useState<string>();
  const turn = useRef(0);
  const pick = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    const mine = ++turn.current;
    // The form cannot leave with a chosen file that the server has not got yet.
    const hold = (why: string) => input.setCustomValidity(why);
    setId(undefined);
    upload.setText(undefined);
    hold('');
    if (!file) return;
    if (!TYPES.includes(file.type)) {
      hold(WRONG);
      return upload.setText(WRONG);
    }
    hold(WAIT);
    const done = await upload.send(
      file,
      (f) => (o) =>
        requestContractDocumentUpload(
          {
            kind,
            fileName: f.name,
            fileSizeBytes: f.size,
            mimeType: f.type as RequestContractDocumentDto['mimeType'],
          },
          o,
        ),
      (x) => ({ id: x.id, url: x.uploadUrl }),
      (x) => (o) => confirmContractDocumentUpload(x, o),
    );
    if (mine !== turn.current) return;
    hold(done ? '' : LOST);
    setId(done);
  };
  return (
    <>
      <Input
        label={label}
        type="file"
        accept={TYPES.join(',')}
        required={required && !id}
        hint={id ? 'Файл проверен.' : upload.text}
        onChange={(e) => void pick(e.target)}
      />
      {id && <input type="hidden" name={name} value={id} />}
      <ProblemNote error={upload.error} />
    </>
  );
}
