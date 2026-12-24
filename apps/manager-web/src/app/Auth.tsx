import {
  acceptInvitation,
  authenticatePasskeyFinish,
  authenticatePasskeyStart,
  completeRecovery,
  createSession,
  registerPasskeyFinish,
  registerPasskeyStart,
  type SessionResponse,
  type WebAuthnFinishRequest,
} from '@online-school/api-contracts';
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { KeyRound } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useCommand } from '../api/command';
import { Form, Input } from './form';
import { cabinetOf, complete, useSession } from './session';
import { ProblemNote } from './state';

type AuthenticationOptions = Parameters<typeof startAuthentication>[0]['optionsJSON'];
type RegistrationOptions = Parameters<typeof startRegistration>[0]['optionsJSON'];
type KeyAnswer = WebAuthnFinishRequest['response'];
/** The library and the contract describe the same browser JSON by different types. */
const same = <T,>(json: unknown) => json as T;
const secret = (form: HTMLFormElement, name = 'password') =>
  String(new FormData(form).get(name) ?? '');

export function AuthFrame({
  title,
  text,
  children,
}: {
  title: string;
  text?: string;
  children: ReactNode;
}) {
  return (
    <main className="auth">
      <section className="auth-card">
        <img src="/logo.svg" alt="2K Academy" className="auth-logo" />
        <h1>{title}</h1>
        {text && <p className="muted">{text}</p>}
        {children}
      </section>
      <aside className="auth-side tile-yellow" aria-hidden="true">
        <img src="/mascot.svg" alt="" />
      </aside>
    </main>
  );
}

function PasswordForm({ onSession }: { onSession: (session: SessionResponse) => void }) {
  const command = useCommand();
  return (
    <Form
      command={command}
      button="Войти"
      submit={async (input, form) => {
        const body = {
          method: 'password' as const,
          email: input.email ?? '',
          password: secret(form),
        };
        const result = await command.run(body, (o) => createSession(body, o));
        if (result && 'account' in result) onSession(result);
      }}
    >
      <Input
        name="email"
        label="Почта"
        type="email"
        autoComplete="username"
        required
        maxLength={254}
      />
      <Input
        name="password"
        label="Пароль"
        type="password"
        autoComplete="current-password"
        required
        maxLength={256}
        hint="Не помните пароль? Сотруднику поможет руководитель, ученику — менеджер."
      />
    </Form>
  );
}

/** The second factor: a key of this device or a separate one. */
function SecondFactor({ session }: { session: SessionResponse }) {
  const { accept, signOut } = useSession();
  const command = useCommand();
  const [waiting, setWaiting] = useState(false);
  const [refused, setRefused] = useState(false);
  const [first, setFirst] = useState(session.recovery_only);

  const confirm = async () => {
    const start = await command.run('authenticate', (o) => authenticatePasskeyStart({}, o));
    if (!start) return;
    const answer = await startAuthentication({
      optionsJSON: same<AuthenticationOptions>(start.options),
    });
    const body = { challengeId: start.challengeId, response: same<KeyAnswer>(answer) };
    const done = await command.run(body, (o) => authenticatePasskeyFinish(body, o));
    if (done) accept(done);
  };
  const create = async () => {
    const start = await command.run('register', (o) => registerPasskeyStart({}, o));
    if (!start) return;
    const answer = await startRegistration({
      optionsJSON: same<RegistrationOptions>(start.options),
    });
    const body = { challengeId: start.challengeId, response: same<KeyAnswer>(answer) };
    const done = await command.run(body, (o) => registerPasskeyFinish(body, o));
    if (!done) return;
    setFirst(false);
    await confirm();
  };
  const ask = async (step: () => Promise<void>) => {
    setWaiting(true);
    setRefused(false);
    try {
      await step();
    } catch {
      // The browser reports a cancelled and a missing key in the same way.
      setRefused(true);
    } finally {
      setWaiting(false);
    }
  };
  const busy = waiting || command.busy;
  return (
    <div className="form">
      <p>
        {first
          ? 'Создайте ключ входа: отпечаток, лицо, PIN этого устройства или отдельный ключ. Без него пароль не откроет кабинет.'
          : 'Подтвердите вход ключом, который вы создали раньше.'}
      </p>
      {refused && (
        <div className="notice tone-coral" role="alert">
          <div>Ключ не подтверждён. Попробуйте ещё раз или выберите другой ключ.</div>
        </div>
      )}
      <ProblemNote error={command.error} />
      <button
        type="button"
        className="btn btn-dark"
        disabled={busy}
        onClick={() => void ask(first ? create : confirm)}
      >
        <KeyRound size={16} /> {busy ? 'Ждём ключ…' : first ? 'Создать ключ' : 'Войти с ключом'}
      </button>
      {!session.recovery_only && (
        <button type="button" className="link" disabled={busy} onClick={() => setFirst(!first)}>
          {first ? 'У меня уже есть ключ' : 'Я вхожу впервые, ключа ещё нет'}
        </button>
      )}
      <button type="button" className="link" disabled={busy} onClick={() => void signOut()}>
        Войти под другой почтой
      </button>
    </div>
  );
}

export function SignInPage() {
  const { state, accept } = useSession();
  if (state.kind !== 'stage')
    return (
      <AuthFrame title="Вход в кабинет">
        <PasswordForm onSession={accept} />
      </AuthFrame>
    );
  return cabinetOf(state.session) ? (
    <AuthFrame title="Второй шаг входа">
      <SecondFactor session={state.session} />
    </AuthFrame>
  ) : (
    <NoCabinet />
  );
}
function NoCabinet() {
  const { signOut } = useSession();
  return (
    <AuthFrame title="Для вас нет кабинета" text="У этой учётной записи нет роли с кабинетом.">
      <button type="button" className="btn btn-dark" onClick={() => void signOut()}>
        Выйти
      </button>
    </AuthFrame>
  );
}

/** Shown over the page: what was typed stays, and the same person signs in again. */
export function SignInAgain() {
  const { accept } = useSession();
  const [stage, setStage] = useState<SessionResponse>();
  return (
    <div className="overlay">
      <div className="modal" role="dialog" aria-modal="true" aria-label="Сеанс закончился">
        <div className="window-head">
          <h2>Сеанс закончился</h2>
        </div>
        <div className="window-body">
          <p className="muted">Войдите ещё раз: заполненное на странице сохранится.</p>
          {stage ? (
            <SecondFactor session={stage} />
          ) : (
            <PasswordForm onSession={(x) => (complete(x) ? accept(x) : setStage(x))} />
          )}
        </div>
      </div>
    </div>
  );
}

/** The secret comes after #, so it never reaches server logs. */
function useLinkSecret() {
  const { hash } = useLocation();
  const [value] = useState(() => decodeURIComponent(hash.slice(1)));
  return value;
}

export function InvitationPage() {
  const token = useLinkSecret();
  const { accept } = useSession();
  const navigate = useNavigate();
  const command = useCommand();
  const [mismatch, setMismatch] = useState(false);
  return (
    <AuthFrame
      title="Добро пожаловать в 2K Academy"
      text="Придумайте пароль, затем создайте ключ входа. Приглашение действует 72 часа и только один раз."
    >
      <Form
        command={command}
        button="Продолжить"
        submit={async (input, form) => {
          const password = secret(form);
          const differs = password !== secret(form, 'repeat');
          setMismatch(differs);
          if (differs) return;
          const body = { token: token || (input.token ?? ''), email: input.email ?? '', password };
          const session = await command.run(body, (o) => acceptInvitation(body, o));
          if (!session) return;
          accept(session);
          navigate('/', { replace: true });
        }}
      >
        {!token && <Input name="token" label="Код из приглашения" required autoComplete="off" />}
        <Input
          name="email"
          label="Почта, на которую вас пригласили"
          type="email"
          autoComplete="username"
          required
        />
        <Input
          name="password"
          label="Новый пароль"
          type="password"
          autoComplete="new-password"
          minLength={12}
          maxLength={256}
          required
          hint="Не короче 12 знаков"
        />
        <Input
          name="repeat"
          label="Пароль ещё раз"
          type="password"
          autoComplete="new-password"
          required
        />
        {mismatch && (
          <div className="notice tone-coral" role="alert">
            <div>Пароли не совпадают.</div>
          </div>
        )}
      </Form>
    </AuthFrame>
  );
}

export function RecoveryPage() {
  const [recoveryId = '', token = ''] = useLinkSecret().split('.');
  const { accept } = useSession();
  const navigate = useNavigate();
  const command = useCommand();
  return (
    <AuthFrame
      title="Восстановление входа"
      text="Номер и код выдаёт руководитель после проверки личности. Старые ключи уже не действуют: вы создадите новый."
    >
      <Form
        command={command}
        button="Продолжить"
        submit={async (input) => {
          const body = { recoveryId: input.recoveryId ?? '', token: input.token ?? '' };
          const session = await command.run(body, (o) => completeRecovery(body, o));
          if (!session) return;
          accept(session);
          navigate('/', { replace: true });
        }}
      >
        <Input name="recoveryId" label="Номер" defaultValue={recoveryId} required />
        <Input name="token" label="Код" defaultValue={token} required autoComplete="off" />
      </Form>
    </AuthFrame>
  );
}
