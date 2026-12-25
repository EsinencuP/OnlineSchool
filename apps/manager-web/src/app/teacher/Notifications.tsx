import {
  getTeacherNotifications,
  markAllTeacherNotificationsRead,
  markTeacherNotificationsRead,
  type TeacherNotificationDto,
} from '@online-school/api-contracts';
import {
  CalendarClock,
  CalendarPlus,
  CalendarX,
  FileText,
  MessageCircle,
  PenLine,
  type LucideIcon,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useCommand } from '../../api/command';
import { useData } from '../../api/data';
import { dayKey, relative } from '../../shared/format';
import { useNow } from '../../shared/now';
import { Empty, type Tone } from '../../shared/ui';
import { PageHead } from '../parts';
import { Ready } from '../state';
import { useHere } from './data';
import { useShown, when } from './parts';

const LOOK: Record<TeacherNotificationDto['type'], [Icon: LucideIcon, tone: Tone, title: string]> =
  {
    LESSON_SCHEDULED: [CalendarPlus, 'teal', 'Новый урок'],
    LESSON_RESCHEDULED: [CalendarClock, 'yellow', 'Урок перенесён'],
    LESSON_CANCELLED: [CalendarX, 'coral', 'Урок отменён'],
    HOMEWORK_SUBMITTED: [PenLine, 'coral', 'Работа на проверку'],
    CHECKPOINT_DUE: [FileText, 'violet', 'Пора подвести итоги'],
    SCHEDULE_REQUEST_RESOLVED: [MessageCircle, 'blue', 'Менеджер рассмотрел вашу просьбу'],
  };

export function TeacherNotifications() {
  const now = useNow();
  const list = useData('teacher/notifications', (o) => getTeacherNotifications({ limit: 50 }, o));
  const { shown, more } = useShown(list.data?.items ?? [], 12, (count) => `Показать все ${count}`);
  const { run, busy } = useCommand();
  const navigate = useNavigate();
  const { here } = useHere();
  const target = (x: TeacherNotificationDto) =>
    ({
      LESSON: here({ lesson: x.targetId }),
      HOMEWORK: `/teacher/homework?open=${x.targetId}`,
      CHECKPOINT: `/teacher/checkpoints?open=${x.targetId}`,
      SCHEDULE_REQUEST: `/teacher/schedule${x.lessonAt ? `?day=${dayKey(x.lessonAt)}` : ''}`,
    })[x.targetKind];
  const open = (x: TeacherNotificationDto) => {
    if (!x.read) void run(x.key, (o) => markTeacherNotificationsRead({ keys: [x.key] }, o));
    navigate(target(x));
  };
  return (
    <>
      <PageHead title="Уведомления">
        {list.data?.items.some((x) => !x.read) && (
          <button
            type="button"
            className="btn btn-ghost"
            disabled={busy}
            onClick={() => void run('all', (o) => markAllTeacherNotificationsRead(o))}
          >
            Отметить всё прочитанным
          </button>
        )}
      </PageHead>
      <Ready of={list} rows={6}>
        {({ items }) => (
          <section className="card section">
            {items.length ? (
              <ul className="rows">
                {shown.map((x) => {
                  const [Icon, tone, title] = LOOK[x.type];
                  return (
                    <li key={x.key}>
                      <button
                        type="button"
                        className={`row note${x.read ? '' : ' fresh'}`}
                        onClick={() => open(x)}
                      >
                        <span className={`flag tone-${tone}`}>
                          <Icon size={20} aria-hidden="true" />
                        </span>
                        <span className="grow">
                          <b>{title}</b>
                          <span className="row-sub">
                            {x.studentName}, {x.subjectName}
                            {x.lessonAt && `, ${when(x.lessonAt, now)}`}
                          </span>
                        </span>
                        <span className="muted small">{relative(x.occurredAt, now)}</span>
                        {!x.read && <span className="note-dot" role="img" aria-label="новое" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Empty
                mood="rest"
                title="Уведомлений нет"
                text="Здесь появятся новые уроки, переносы, сданные работы и ответы менеджера."
              />
            )}
            {more}
          </section>
        )}
      </Ready>
    </>
  );
}
