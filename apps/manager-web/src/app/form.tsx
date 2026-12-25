import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { useCommand, type Command } from '../api/command';
import { ProblemNote } from './state';

export type Values = Record<string, string | undefined>;
/** Values of the form: trimmed text, empty fields left out. Passwords are read separately, untrimmed. */
export function values(form: HTMLFormElement): Values {
  const result: Values = {};
  for (const [name, value] of new FormData(form))
    if (typeof value === 'string' && value.trim()) result[name] = value.trim();
  return result;
}

export function Form({
  command,
  submit,
  button,
  tone = 'btn-dark',
  disabled,
  children,
  extra,
}: {
  command: Command;
  submit: (input: Values, form: HTMLFormElement) => void | Promise<unknown>;
  button: string;
  tone?: 'btn-dark' | 'btn-danger' | 'btn-accent';
  disabled?: boolean;
  children?: ReactNode;
  extra?: ReactNode;
}) {
  const send = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!command.busy) void submit(values(e.currentTarget), e.currentTarget);
  };
  return (
    <form className="form" onSubmit={send}>
      {children}
      <ProblemNote error={command.error} />
      <div className="form-actions">
        <button
          type="submit"
          className={`btn ${tone}`}
          disabled={command.busy || disabled}
          aria-busy={command.busy}
        >
          {command.busy ? 'Отправляем…' : button}
        </button>
        {extra}
      </div>
    </form>
  );
}

interface Labelled {
  label: string;
  hint?: string | undefined;
}
function Field({
  label,
  hint,
  children,
}: Labelled & { children: (id: { id: string; 'aria-describedby'?: string }) => ReactNode }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({ id, ...(hint ? { 'aria-describedby': `${id}-hint` } : {}) })}
      {hint && (
        <span className="hint" id={`${id}-hint`}>
          {hint}
        </span>
      )}
    </div>
  );
}
export const Input = ({
  label,
  hint,
  ...rest
}: Labelled & Omit<InputHTMLAttributes<HTMLInputElement>, 'id'>) => (
  <Field label={label} hint={hint}>
    {(id) => <input {...id} {...rest} />}
  </Field>
);
export const Area = ({
  label,
  hint,
  ...rest
}: Labelled & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'>) => (
  <Field label={label} hint={hint}>
    {(id) => <textarea rows={3} {...id} {...rest} />}
  </Field>
);
export const Select = ({
  label,
  hint,
  options,
  ...rest
}: Labelled &
  Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> & {
    options: readonly (readonly [string, string])[];
  }) => (
  <Field label={label} hint={hint}>
    {(id) => (
      <select {...id} {...rest}>
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    )}
  </Field>
);
export const Check = ({
  label,
  ...rest
}: { label: ReactNode } & Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'type'>) => (
  <label className="check">
    <input type="checkbox" {...rest} />
    <span>{label}</span>
  </label>
);

/**
 * The version of the record that the person saw when the form opened. The page refreshes itself, so
 * the current version would silently pass over a change made by somebody else. Only after the server
 * has refused, and the person has read why, the form takes the new version.
 */
export function useSeen<V>(version: V, { error }: Command): [V, () => void] {
  const [seen, setSeen] = useState(version);
  // One refusal gives one new version: a change that comes later has to be refused again.
  const handled = useRef(error);
  useEffect(() => {
    if (!error || error === handled.current || version === seen) return;
    if (!/(VERSION_CONFLICT|VERSION_CHANGED|STAGE_CHANGED)$/.test(error.code)) return;
    handled.current = error;
    setSeen(version);
  }, [error, version, seen]);
  return [seen, () => setSeen(version)];
}

/** A command behind a button: the form opens on demand and closes only after success. */
export function Act<V>({
  label,
  button = label,
  tone = 'btn-dark',
  look = 'btn-ghost btn-sm',
  disabled,
  version,
  run,
  children,
}: {
  label: string;
  button?: string;
  tone?: 'btn-dark' | 'btn-danger' | 'btn-accent';
  look?: string;
  disabled?: boolean;
  /** Version of the record; `run` gets the one that was seen when the form opened. */
  version?: V;
  run: (command: Command, input: Values, form: HTMLFormElement, version: V) => Promise<unknown>;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const command = useCommand();
  const [seen, see] = useSeen(version as V, command);
  if (!open)
    return (
      <button
        type="button"
        className={`btn ${look}`}
        disabled={disabled}
        onClick={() => {
          see();
          setOpen(true);
        }}
      >
        {label}
      </button>
    );
  return (
    <div className="act">
      <Form
        command={command}
        button={button}
        tone={tone}
        submit={async (input, form) => {
          if ((await run(command, input, form, seen)) !== undefined) setOpen(false);
        }}
        extra={
          <button
            type="button"
            className="btn btn-ghost"
            disabled={command.busy}
            onClick={() => {
              command.clear();
              setOpen(false);
            }}
          >
            Отмена
          </button>
        }
      >
        {children}
      </Form>
    </div>
  );
}
