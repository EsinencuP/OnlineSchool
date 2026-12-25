import {
  getAcademy,
  getStudentDashboard,
  type StudentMeResponseDto,
} from '@online-school/api-contracts';
import { Clock, Video } from 'lucide-react';
import { useData } from '../../api/data';
import { fmtDateTime, fmtDay, plural } from '../../shared/format';
import { hoursText } from '../labels';
import { Ready } from '../state';

/** Question of the screen: when is the next lesson and what is left to hand in. */
export function StudentHome({ me }: { me: StudentMeResponseDto | undefined }) {
  const data = useData('student/dashboard', (o) => getStudentDashboard(o));
  const academy = useData('academy', (o) => getAcademy(o));
  const contacts = me?.managerContacts;
  return (
    <div className="stack">
      <Ready of={data}>
        {(x) => {
          const next = x.nextLesson;
          const todo = x.homework.notSubmitted + x.homework.needsRevision;
          return (
            <>
              <section className="hero" aria-labelledby="hello">
                <div>
                  <h1 id="hello">Привет, {me?.displayName.split(' ')[0] ?? ''}!</h1>
                  {next ? (
                    <p>
                      Следующий урок: <b>{next.subjectName}</b>, {fmtDateTime(next.scheduledAt)}.
                      Ведёт {next.teacherName}.
                    </p>
                  ) : (
                    <p>Ближайших уроков пока нет. Менеджер напишет, когда расписание обновится.</p>
                  )}
                  {next && (
                    <div className="actions">
                      {next.canJoin && next.meetLink ? (
                        <a
                          className="btn btn-dark"
                          href={next.meetLink}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <Video size={16} /> Подключиться к уроку
                        </a>
                      ) : (
                        <span className="btn btn-ghost" aria-disabled="true">
                          <Clock size={16} /> Ссылка откроется перед уроком
                        </span>
                      )}
                    </div>
                  )}
                </div>
                <img className="mascot" src="/mascot.svg" alt="" />
              </section>
              <div className="grid-3">
                <section className="tile tile-yellow">
                  <h3>Домашние задания</h3>
                  <div className="big-num num">{todo}</div>
                  <span>{todo ? 'ждут твоего ответа' : 'всё сдано'}</span>
                </section>
                <section className="tile tile-coral">
                  <h3>Осталось занятий</h3>
                  <div className="big-num num">{x.subscription?.lessonsRemaining ?? '—'}</div>
                  <span>
                    {x.subscription?.isFrozen
                      ? 'обучение на паузе'
                      : x.subscription?.validUntil
                        ? `до ${fmtDay(x.subscription.validUntil)}`
                        : 'период не открыт'}
                  </span>
                </section>
                <section className="tile tile-violet">
                  <h3>Навыки</h3>
                  <div className="big-num num">{x.skillProgress.applying}</div>
                  <span>
                    {plural(
                      x.skillProgress.applying,
                      'применяешь уверенно',
                      'применяешь уверенно',
                      'применяешь уверенно',
                    )}
                  </span>
                </section>
              </div>
            </>
          );
        }}
      </Ready>
      {contacts && (
        <section className="card section">
          <h3>Твой менеджер{contacts.displayName ? `: ${contacts.displayName}` : ''}</h3>
          <div className="form-actions">
            {contacts.telegram && (
              <a
                className="btn btn-ghost btn-sm"
                href={contacts.telegram}
                target="_blank"
                rel="noreferrer"
              >
                Telegram
              </a>
            )}
            {contacts.whatsapp && (
              <a
                className="btn btn-ghost btn-sm"
                href={contacts.whatsapp}
                target="_blank"
                rel="noreferrer"
              >
                WhatsApp
              </a>
            )}
            {contacts.phoneE164 && <a href={`tel:${contacts.phoneE164}`}>{contacts.phoneE164}</a>}
          </div>
          {!!academy.data?.hours.length && (
            <p className="muted">Отвечаем: {hoursText(academy.data.hours)}.</p>
          )}
        </section>
      )}
    </div>
  );
}
