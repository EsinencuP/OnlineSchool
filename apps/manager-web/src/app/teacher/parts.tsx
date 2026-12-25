import {
  confirmTeacherMaterialUpload,
  requestTeacherMaterialUpload,
  type OverviewSkillsDto,
  type RequestMaterialUploadDto,
  type TeacherJournalItemDto,
  type TeacherLessonCardDto,
} from '@online-school/api-contracts';
import {
  CalendarX,
  CircleCheck,
  CirclePause,
  Clock,
  File as FileIcon,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  Hourglass,
  PenLine,
  Scale,
  TriangleAlert,
  UserX,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { dayKey, fmtDay, fmtTime, fmtWeekday, plural } from '../../shared/format';
import { Badge, type Tone } from '../../shared/ui';
import { label, type Label } from '../labels';
import type { useUpload } from '../upload';
import { HOMEWORK, JOURNAL, lessonMark, LEVEL_ORDER, LEVELS, type Level } from './data';

const shift = (iso: string, days: number) =>
  dayKey(new Date(Date.parse(iso) + days * 86_400_000).toISOString());
/** "сегодня", "завтра", "вчера" or "вт, 29 дек". */
export function dayWord(iso: string, now: string) {
  const day = dayKey(iso);
  if (day === dayKey(now)) return 'сегодня';
  if (day === shift(now, 1)) return 'завтра';
  if (day === shift(now, -1)) return 'вчера';
  return `${fmtWeekday(iso)}, ${fmtDay(iso)}`;
}
export const when = (iso: string, now: string) => `${dayWord(iso, now)} в ${fmtTime(iso)}`;
export const span = (x: { startsAt: string; endsAt: string }) =>
  `${fmtTime(x.startsAt)}–${fmtTime(x.endsAt)}`;

/** The first rows of a loaded list; the rest is one tap away and does not stretch the page. */
export function useShown<T>(all: T[], first: number, rest: (count: number) => string) {
  const [whole, setWhole] = useState(false);
  return {
    shown: whole ? all : all.slice(0, first),
    more: !whole && all.length > first && (
      <button type="button" className="btn btn-ghost back" onClick={() => setWhole(true)}>
        {rest(all.length)}
      </button>
    ),
  };
}

/** Every state has its own shape: the colour only repeats it. */
const SIGN: Record<string, LucideIcon> = {
  AWAITING_REPORT: TriangleAlert,
  AWAITING_CONFIRMATION: Hourglass,
  CONDUCTED: CircleCheck,
  CANCELLED: CalendarX,
  NOT_HELD: CalendarX,
  NO_SHOW: UserX,
  DISPUTED: Scale,
  AWAITING_REVIEW: PenLine,
  NEEDS_REVISION: CirclePause,
  NOT_SUBMITTED: Clock,
  REVIEWED: CircleCheck,
};
const State = ({ map, code }: { map: Record<string, Label>; code: string }) => {
  const { text, tone } = label(map, code);
  const Icon = SIGN[code] ?? Clock;
  return (
    <Badge tone={tone} icon={<Icon />}>
      {text}
    </Badge>
  );
};
export const LessonState = ({ of }: { of: TeacherJournalItemDto | TeacherLessonCardDto }) => (
  <State map={JOURNAL} code={lessonMark(of)} />
);
export const WorkState = ({ of }: { of: string }) => <State map={HOMEWORK} code={of} />;

/** How much is left of the 24 hours for the result of a lesson. */
export function Deadline({ at, now }: { at: string; now: string }) {
  const hours = Math.floor((Date.parse(at) - Date.parse(now)) / 3600_000);
  if (hours < 0)
    return (
      <Badge tone="coral" icon={<TriangleAlert />}>
        Срок прошёл {when(at, now)}
      </Badge>
    );
  return (
    <Badge tone={hours < 6 ? 'coral' : 'yellow'} icon={<Clock />}>
      Внести до {fmtTime(at)}, {dayWord(at, now)}
    </Badge>
  );
}

export const LevelMark = ({ level }: { level: Level }) => (
  <span className={`level-mark tone-${LEVELS[level].tone}`}>
    <span className="level-steps" aria-hidden="true">
      {[1, 2, 3].map((step) => (
        <i key={step} className={step <= LEVELS[level].step ? 'on' : ''} />
      ))}
    </span>
    {LEVELS[level].name}
  </span>
);

const counts = (of: OverviewSkillsDto): Record<Level, number> => ({
  NOT_STUDIED: of.notStudied,
  FAMILIARIZING: of.familiarizing,
  PRACTICING: of.practicing,
  APPLYING: of.applying,
});
/** The skills of a pupil as one strip: from mastered to what is ahead. */
export function SkillStrip({ of, legend }: { of: OverviewSkillsDto; legend?: boolean }) {
  const count = counts(of);
  const shown = [...LEVEL_ORDER].reverse();
  const text = shown.map((x) => `${LEVELS[x].name} ${count[x]}`).join(', ');
  if (!Object.values(count).some(Boolean)) return <span className="muted">Нет навыков</span>;
  return (
    <span
      className="skill-strip"
      {...(legend ? {} : { role: 'img', 'aria-label': text, title: text })}
    >
      <span className="strip-track" aria-hidden="true">
        {shown
          .filter((x) => count[x] > 0)
          .map((x) => (
            <i key={x} className={`tone-${LEVELS[x].tone}`} style={{ flex: count[x] }}>
              {count[x]}
            </i>
          ))}
      </span>
      {legend && (
        <span className="strip-legend">
          {shown.map((x) => (
            <span key={x} className={`tone-${LEVELS[x].tone}`}>
              <i aria-hidden="true" />
              {LEVELS[x].name} <b className="num">{count[x]}</b>
            </span>
          ))}
        </span>
      )}
    </span>
  );
}

export const LevelLegend = () => (
  <span className="strip-legend">
    {[...LEVEL_ORDER].reverse().map((x) => (
      <span key={x} className={`tone-${LEVELS[x].tone}`}>
        <i aria-hidden="true" /> {LEVELS[x].name}
      </span>
    ))}
  </span>
);

/** Skills are reviewed after every fourth lesson: four squares fill up one by one. */
export function ToReview({ left, short }: { left: number; short?: boolean }) {
  const done = 4 - left;
  return (
    <span className="to-review">
      {[0, 1, 2, 3].map((i) => (
        <i key={i} className={i < done ? 'on' : ''} />
      ))}
      <span className="num">
        через {left}
        {!short && ` ${plural(left, 'урок', 'урока', 'уроков')}`}
      </span>
    </span>
  );
}

const FILES: [RegExp, LucideIcon, Tone][] = [
  [/\.(jpe?g|png|webp|gif)$/i, FileImage, 'yellow'],
  [/\.(mp4|webm|mov)$/i, FileVideo, 'violet'],
  [/\.(mp3|m4a|wav|ogg)$/i, FileAudio, 'blue'],
  [/\.(pdf|docx?|pptx?|txt)$/i, FileText, 'coral'],
];
/** The list of open files has only their names, so the kind is read from the extension. */
export function FileSign({ name }: { name: string }) {
  const [, Icon, tone] = FILES.find(([of]) => of.test(name)) ?? [null, FileIcon, 'blue' as Tone];
  return (
    <span className={`flag tone-${tone}`}>
      <Icon size={20} aria-hidden="true" />
    </span>
  );
}

/** A file goes to the library of the teacher; opening it to a pupil is a separate step. */
export const addMaterial = (upload: ReturnType<typeof useUpload>, file: File) =>
  upload.send(
    file,
    (f) => (o) =>
      requestTeacherMaterialUpload(
        {
          fileName: f.name,
          fileSizeBytes: f.size,
          mimeType: f.type as RequestMaterialUploadDto['mimeType'],
        },
        o,
      ),
    (x) => ({ id: x.id, url: x.uploadUrl }),
    (id) => (o) => confirmTeacherMaterialUpload(id, o),
  );
