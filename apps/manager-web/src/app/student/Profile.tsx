import {
  changeStudentPassword,
  confirmStudentEmailChange,
  getStudentSessions,
  requestStudentEmailChange,
  revokeStudentSession,
  updateStudentProfile,
  type StudentMeResponseDto,
} from '@online-school/api-contracts';
import { Monitor } from 'lucide-react';
import { useState } from 'react';
import { useCommand } from '../../api/command';
import { useData } from '../../api/data';
import { fmtDateTime, relative } from '../../shared/format';
import { useNow } from '../../shared/now';
import { Avatar, Badge } from '../../shared/ui';
import { Act, Form, Input } from '../form';
import { PageHead } from '../parts';
import { Ready } from '../state';
import { Help } from './Home';

const secret = (form: HTMLFormElement, name: string) => String(new FormData(form).get(name) ?? '');

export function StudentProfile({ me }: { me: StudentMeResponseDto | undefined }) {
  return (
    <>
      <PageHead title="Профиль" />
      <div className="cols-half">
        <section className="card section">
          <div className="line">
            <Avatar name={me?.displayName ?? ''} src={me?.avatarUrl ?? null} size="lg" />
            <div>
              <h2>{me?.displayName}</h2>
              <span className="muted">{me?.email}</span>
            </div>
          </div>
          <Act
            label="Изменить имя"
            button="Сохранить"
            run={(command, { displayName = '' }) =>
              command.run(
                displayName,
                (o) => updateStudentProfile({ displayName }, o),
                'Имя сохранено',
              )
            }
          >
            <Input
              name="displayName"
              label="Как тебя зовут"
              defaultValue={me?.displayName}
              required
              maxLength={100}
            />
          </Act>
          <ChangeEmail />
        </section>
        <section className="card section">
          <h2>Пароль</h2>
          <NewPasswordForm />
        </section>
      </div>
      <Sessions />
      {me?.managerContacts && <Help of={me.managerContacts} />}
    </>
  );
}

function ChangeEmail() {
  const [sent, setSent] = useState<string>();
  const command = useCommand();
  if (!sent)
    return (
      <Act
        label="Изменить почту"
        button="Прислать код"
        run={async (request, { newEmail = '' }, form) => {
          const body = { newEmail, currentPassword: secret(form, 'currentPassword') };
          const done = await request.run(body, (o) => requestStudentEmailChange(body, o));
          if (done) setSent(newEmail);
          return done;
        }}
      >
        <Input name="newEmail" type="email" label="Новая почта" required maxLength={254} />
        <Input
          name="currentPassword"
          type="password"
          label="Текущий пароль"
          required
          autoComplete="current-password"
        />
      </Act>
    );
  return (
    <div className="act">
      <Form
        command={command}
        button="Подтвердить почту"
        submit={async ({ otp = '' }) => {
          const body = { otp, newEmail: sent };
          if (await command.run(body, (o) => confirmStudentEmailChange(body, o), 'Почта изменена'))
            setSent(undefined);
        }}
      >
        <Input
          name="otp"
          label={`Код из письма на ${sent}`}
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          title="Шесть цифр"
          required
        />
      </Form>
    </div>
  );
}

/** Shared by the profile and by the first entrance with a temporary password. */
export function NewPasswordForm({ first, done }: { first?: boolean; done?: () => void }) {
  const command = useCommand();
  return (
    <Form
      command={command}
      button="Сохранить пароль"
      submit={async (_, form) => {
        const body = {
          currentPassword: secret(form, 'current'),
          newPassword: secret(form, 'next'),
        };
        if (!(await command.run(body, (o) => changeStudentPassword(body, o), 'Пароль сохранён')))
          return;
        form.reset();
        done?.();
      }}
    >
      <Input
        name="current"
        label={first ? 'Временный пароль' : 'Текущий пароль'}
        type="password"
        required
        autoComplete="current-password"
      />
      <Input
        name="next"
        label="Новый пароль"
        type="password"
        required
        minLength={8}
        maxLength={128}
        autoComplete="new-password"
        pattern="(?=.*[A-Za-z])(?=.*[0-9]).*"
        title="Латинские буквы и цифры"
        hint="Не короче 8 знаков, с буквами и цифрами"
      />
    </Form>
  );
}

function Sessions() {
  const now = useNow();
  const sessions = useData('student/sessions', (o) => getStudentSessions(o));
  const { run, busy } = useCommand();
  return (
    <section className="card section">
      <h2>Где открыт кабинет</h2>
      <Ready of={sessions} rows={2}>
        {(items) => (
          <ul className="rows">
            {items.map((x) => (
              <li key={x.sessionId} className="row">
                <Monitor size={20} aria-hidden="true" />
                <span className="grow">
                  <b>{x.userAgent}</b>
                  <span className="row-sub">
                    {x.isCurrent ? 'сейчас' : relative(x.lastActiveAt, now)}, вход{' '}
                    {fmtDateTime(x.createdAt)}
                  </span>
                </span>
                {x.isCurrent ? (
                  <Badge tone="teal">Это устройство</Badge>
                ) : (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        x.sessionId,
                        (o) => revokeStudentSession(x.sessionId, o),
                        'Устройство отключено',
                      )
                    }
                  >
                    Выйти там
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Ready>
    </section>
  );
}
