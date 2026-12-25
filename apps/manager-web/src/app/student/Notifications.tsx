import {
  getStudentNotifications,
  markAllStudentNotificationsRead,
  markStudentNotificationRead,
  type NotificationItemDto,
} from '@online-school/api-contracts';
import {
  Bell,
  CalendarClock,
  CircleCheck,
  FileText,
  MessageCircle,
  PenLine,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useCommand } from '../../api/command';
import { useData } from '../../api/data';
import { byNumber } from '../../api/pages';
import { relative } from '../../shared/format';
import { useNow } from '../../shared/now';
import { Empty, type Tone } from '../../shared/ui';
import { PageHead } from '../parts';
import { Ready } from '../state';

/** Where a message leads and how it looks, by the beginning of its type. */
const LOOK: [prefix: string, Icon: LucideIcon, tone: Tone, to: string][] = [
  ['REPORT', FileText, 'violet', '/student/reports'],
  ['HOMEWORK_REVIEWED', CircleCheck, 'teal', '/student/homework'],
  ['HOMEWORK', PenLine, 'coral', '/student/homework'],
  ['LESSON', CalendarClock, 'yellow', '/student/lessons'],
  ['RESCHEDULE', CalendarClock, 'yellow', '/student/lessons'],
  ['DISPUTE', MessageCircle, 'blue', '/student/lessons'],
  ['SUBSCRIPTION', Wallet, 'blue', '/student/plan'],
  ['PAYMENT', Wallet, 'blue', '/student/plan'],
];
const look = (type: string) =>
  LOOK.find(([prefix]) => type.startsWith(prefix)) ?? ['', Bell, 'neutral' as Tone, ''];
const target = (x: NotificationItemDto) => {
  const to = look(x.type)[3];
  const homework = x.payload.homeworkId;
  return to && typeof homework === 'string' && x.type.startsWith('HOMEWORK')
    ? `${to}?open=${homework}`
    : to;
};

export function StudentNotifications() {
  const now = useNow();
  const list = useData('student/notifications', (o) =>
    byNumber((page) => getStudentNotifications({ page, pageSize: 50 }, o), 4),
  );
  const { run, busy } = useCommand();
  const navigate = useNavigate();
  const open = (x: NotificationItemDto) => {
    if (!x.isRead)
      void run(x.notificationId, (o) => markStudentNotificationRead(x.notificationId, o));
    if (target(x)) navigate(target(x));
  };
  return (
    <>
      <PageHead title="Уведомления">
        {!!list.data?.unreadCount && (
          <button
            type="button"
            className="btn btn-ghost"
            disabled={busy}
            onClick={() => void run('all', (o) => markAllStudentNotificationsRead(o))}
          >
            Отметить всё прочитанным
          </button>
        )}
      </PageHead>
      <Ready of={list} rows={5}>
        {({ items }) => (
          <section className="card">
            {items.length ? (
              <ul className="rows">
                {items.map((x) => {
                  const [, Icon, tone] = look(x.type);
                  return (
                    <li key={x.notificationId}>
                      <button
                        type="button"
                        className={`row note${x.isRead ? '' : ' fresh'}`}
                        onClick={() => open(x)}
                      >
                        <span className={`goal-flag tone-${tone}`}>
                          <Icon size={20} aria-hidden="true" />
                        </span>
                        <span className="grow">
                          <b>{x.title}</b>
                          <span className="row-sub">{x.body}</span>
                        </span>
                        <span className="muted small">{relative(x.createdAt, now)}</span>
                        {!x.isRead && <span className="note-dot" role="img" aria-label="новое" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Empty
                mood="rest"
                title="Уведомлений нет"
                text="Здесь появятся ответы на задания, отчёты и переносы уроков."
              />
            )}
          </section>
        )}
      </Ready>
    </>
  );
}
