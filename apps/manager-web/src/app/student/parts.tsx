import type { HomeworkItemDto, LessonCardDto } from '@online-school/api-contracts';
import { CircleCheck, Clock, Hourglass, PenLine, TriangleAlert, Video } from 'lucide-react';
import { dayKey, fmtDay, fmtDayLong, fmtTime, fmtWeekday, relative } from '../../shared/format';
import { dayName } from '../../shared/now';
import { Badge } from '../../shared/ui';
import { LEVEL_ORDER, LEVELS, type Level } from './data';

/** Short form for a badge: "сегодня до 21:00", "до завтра, 21:00" or "до вс, 27 дек". */
const dueDay = (iso: string, now: string) => {
  const name = dayName(iso, now);
  if (dayKey(iso) === dayKey(now)) return `${name} до ${fmtTime(iso)}`;
  return name === fmtDayLong(iso)
    ? `до ${fmtWeekday(iso)}, ${fmtDay(iso)}`
    : `до ${name}, ${fmtTime(iso)}`;
};

export function Join({ lesson, now }: { lesson: LessonCardDto; now: string }) {
  if (lesson.canJoin && lesson.meetLink)
    return (
      <a className="btn btn-dark" href={lesson.meetLink} target="_blank" rel="noreferrer">
        <Video size={18} /> Подключиться к уроку
      </a>
    );
  return (
    <p className="join-wait">
      <Clock size={17} aria-hidden="true" />
      {lesson.canJoin
        ? 'Ссылки пока нет. Менеджер уже видит это.'
        : `Ссылка откроется в ${fmtTime(new Date(Date.parse(lesson.scheduledAt) - 600_000).toISOString())}${
            dayKey(lesson.scheduledAt) === dayKey(now) ? '' : `, ${fmtDay(lesson.scheduledAt)}`
          }`}
    </p>
  );
}

export function HomeworkBadge({ of, now }: { of: HomeworkItemDto; now: string }) {
  if (of.status === 'REVIEWED')
    return (
      <Badge tone="teal" icon={<CircleCheck />}>
        Принято
      </Badge>
    );
  if (of.status === 'SUBMITTED')
    return (
      <Badge tone="violet" icon={<Hourglass />}>
        На проверке
      </Badge>
    );
  if (of.isLate)
    return (
      <Badge tone="coral" icon={<TriangleAlert />}>
        {of.dueAt ? `Срок был ${relative(of.dueAt, now)}` : 'Срок прошёл'}
      </Badge>
    );
  return of.status === 'NEEDS_REVISION' ? (
    <Badge tone="coral" icon={<PenLine />}>
      {of.dueAt ? `Доработать ${dueDay(of.dueAt, now)}` : 'Доработать'}
    </Badge>
  ) : (
    <Badge tone="blue" icon={<Clock />}>
      {of.dueAt ? `Сдать ${dueDay(of.dueAt, now)}` : 'Без срока'}
    </Badge>
  );
}

/** Three steps of a skill: the filled ones are done, the word says the same without colour. */
export const LevelSteps = ({ level }: { level: Level }) => (
  <span className={`level-steps tone-${LEVELS[level].tone}`} aria-hidden="true">
    {[1, 2, 3].map((step) => (
      <i key={step} className={step <= LEVELS[level].step ? 'on' : ''} />
    ))}
  </span>
);

/** How many skills stand on each level, as one stacked strip with the words under it. */
export function LevelStrip({ count }: { count: Record<Level, number> }) {
  return (
    <div className="share">
      <div className="share-track" aria-hidden="true">
        {LEVEL_ORDER.filter((x) => count[x] > 0).map((x) => (
          <i key={x} className={`tone-${LEVELS[x].tone} level-fill`} style={{ flex: count[x] }} />
        ))}
      </div>
      <div className="legend">
        {LEVEL_ORDER.map((x) => (
          <span key={x}>
            <i className={`tone-${LEVELS[x].tone} level-fill`} />
            {LEVELS[x].name} <b className="num">{count[x]}</b>
          </span>
        ))}
      </div>
    </div>
  );
}
