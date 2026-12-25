import type { HomeworkItemDto, LessonCardDto } from '@online-school/api-contracts';
import { CircleCheck, Clock, Hourglass, PenLine, TriangleAlert, Video } from 'lucide-react';
import { useEffect, useState } from 'react';
import { dayKey, fmtDay, fmtDayLong, fmtTime, fmtWeekday, relative } from '../../shared/format';
import { subjectArt } from '../../shared/subjects';
import { Badge } from '../../shared/ui';
import { LEVEL_ORDER, LEVELS, type Level } from './data';

/** The time of the screen; a countdown and the join button must not wait for a reload. */
export function useNow(every = 20_000) {
  const [now, setNow] = useState(() => new Date().toISOString());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date().toISOString()), every);
    return () => clearInterval(timer);
  }, [every]);
  return now;
}

export const SubjectSign = ({ name, size = 44 }: { name: string; size?: number }) => {
  const { symbol, tone } = subjectArt(name);
  return (
    <span className={`subject-sign tone-${tone}`} style={{ width: size, height: size }}>
      <img src={symbol} alt="" />
    </span>
  );
};

/** "сегодня", "завтра" or the date: a child thinks in days, not in numbers. */
export function dayName(iso: string, now: string) {
  const day = dayKey(iso);
  if (day === dayKey(now)) return 'сегодня';
  if (day === dayKey(new Date(Date.parse(now) + 86_400_000).toISOString())) return 'завтра';
  return fmtDayLong(iso);
}
/** Short form for a badge: "сегодня", "завтра" or "до вс, 27 дек". */
const dueDay = (iso: string, now: string) => {
  const name = dayName(iso, now);
  return name === fmtDayLong(iso) ? `до ${fmtWeekday(iso)}, ${fmtDay(iso)}` : name;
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
      Доработать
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
