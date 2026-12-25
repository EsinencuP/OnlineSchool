import {
  completeTeacherMeetOAuth,
  disconnectTeacherMeetOAuth,
  getTeacherMeetConnection,
  getTeacherProfile,
  startTeacherMeetOAuth,
  updateTeacherProfile,
} from '@online-school/api-contracts';
import { CircleCheck, KeyRound, Unplug, Video } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useCommand } from '../../api/command';
import { useData } from '../../api/data';
import { fmtDate, relative } from '../../shared/format';
import { useNow } from '../../shared/now';
import { Avatar, Badge } from '../../shared/ui';
import { Act, Input } from '../form';
import { Facts, PageHead } from '../parts';
import { ProblemNote, Ready } from '../state';
import { useUrl } from '../url';

export function TeacherProfile() {
  const profile = useData('teacher/profile', (o) => getTeacherProfile(o));
  const now = useNow();
  return (
    <>
      <PageHead title="Профиль" />
      <Ready of={profile} rows={5}>
        {(x) => (
          <div className="profile">
            <section className="card section">
              <div className="line">
                <Avatar name={x.fullName} size="lg" />
                <h2>{x.fullName}</h2>
              </div>
              <Facts
                of={[
                  ['Почта', x.email],
                  ['Телефон', x.phone],
                ]}
              />
              <Act
                label={x.phone ? 'Изменить телефон' : 'Указать телефон'}
                button="Сохранить"
                look="btn-ghost"
                run={(command, input) => {
                  const phone = input.phone?.replace(/[\s()-]/g, '') ?? null;
                  return command.run(
                    phone,
                    (o) => updateTeacherProfile({ phone }, o),
                    'Телефон сохранён',
                  );
                }}
              >
                <Input
                  name="phone"
                  type="tel"
                  label="Телефон"
                  autoComplete="tel"
                  defaultValue={x.phone ?? ''}
                  placeholder="+373…"
                  pattern="\+[1-9][\d\s()\-]{6,18}"
                  title="Номер с плюсом и кодом страны"
                  hint="С кодом страны. По нему с вами связывается менеджер."
                />
              </Act>
              <p className="muted small">Имя и почту меняет руководитель: напишите ему.</p>
            </section>
            <Meet />
            <section className="card section">
              <h2>Ключи входа</h2>
              {x.passkeys.length ? (
                <ul className="rows">
                  {x.passkeys.map((key) => (
                    <li key={key.id} className="row">
                      <span className="flag tone-violet">
                        <KeyRound size={19} aria-hidden="true" />
                      </span>
                      <span className="grow">
                        <b>Ключ от {fmtDate(key.createdAt)}</b>
                        <span className="row-sub">
                          {key.lastUsedAt
                            ? `Последний вход ${relative(key.lastUsedAt, now)}`
                            : 'Ещё не использовался'}
                          {key.backedUp ? ', есть копия в облаке' : ''}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">Ключей пока нет.</p>
              )}
              <p className="muted small">
                Потеряли устройство с ключом? Сразу сообщите руководителю, он закроет старый вход.
              </p>
            </section>
          </div>
        )}
      </Ready>
    </>
  );
}

const STATE = {
  CONNECTED: { text: 'Подключён', tone: 'teal' },
  DISCONNECTED: { text: 'Не подключён', tone: 'yellow' },
  REVOCATION_PENDING: { text: 'Отключается', tone: 'neutral' },
} as const;

/** Rooms for the lessons are made in the Google account of the teacher. */
function Meet() {
  const connection = useData('teacher/meet', (o) => getTeacherMeetConnection(o));
  const { run, busy, error } = useCommand();
  const { get, set } = useUrl();
  const code = get('code');
  const state = get('state');
  const sent = useRef(false);
  // Google returns here with a one-time code: it is spent at once and leaves the address.
  useEffect(() => {
    if (!code || !state || sent.current) return;
    sent.current = true;
    set({ code: null, state: null, scope: null, authuser: null, prompt: null });
    void run(
      [state, code],
      (o) => completeTeacherMeetOAuth({ state, code }, o),
      'Google Meet подключён',
    );
  }, [code, state, run, set]);
  const connect = async () => {
    const answer = await run('start', (o) => startTeacherMeetOAuth(o));
    if (answer) window.location.assign(answer.authorizationUrl);
  };
  return (
    <section className="card section">
      <div className="line">
        <span className="flag tone-teal">
          <Video size={20} aria-hidden="true" />
        </span>
        <h2>Google Meet</h2>
      </div>
      <Ready of={connection} rows={2}>
        {(x) => (
          <>
            <Badge
              tone={STATE[x.state].tone}
              icon={x.state === 'CONNECTED' ? <CircleCheck /> : <Unplug />}
            >
              {STATE[x.state].text}
            </Badge>
            <p>
              {x.state === 'CONNECTED'
                ? 'Комнаты для уроков создаются в вашем аккаунте Google. Ссылка открывается кнопкой «Начать урок».'
                : x.available
                  ? 'Подключите аккаунт Google, и для каждого ученика появится своя комната.'
                  : 'Подключение сейчас недоступно, ссылки на уроки ведёт менеджер.'}
            </p>
            {x.state === 'CONNECTED' && (
              <Act
                label="Отключить"
                button="Отключить Google Meet"
                tone="btn-danger"
                look="btn-ghost"
                run={(command) =>
                  command.run(
                    'disconnect',
                    (o) => disconnectTeacherMeetOAuth(o),
                    'Google Meet отключён',
                  )
                }
              >
                <p>Новые комнаты создаваться не будут, пока вы не подключите аккаунт снова.</p>
              </Act>
            )}
            {x.state === 'DISCONNECTED' && x.available && (
              <button
                type="button"
                className="btn btn-dark"
                disabled={busy}
                onClick={() => void connect()}
              >
                Подключить Google Meet
              </button>
            )}
          </>
        )}
      </Ready>
      <ProblemNote error={error} />
    </section>
  );
}
