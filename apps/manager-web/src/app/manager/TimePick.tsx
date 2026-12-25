import { getManagerTeacherAvailability, type TimeIntervalDto } from '@online-school/api-contracts';
import { useState } from 'react';
import { useData } from '../../api/data';
import {
  dayKey,
  fmtDay,
  fmtTime,
  fmtWeekday,
  fromSchoolInput,
  hourOf,
  schoolInput,
} from '../../shared/format';
import { useNow } from '../../shared/now';
import { Notice } from '../../shared/ui';
import { Input, type Values } from '../form';
import { Ready } from '../state';

const MIN = 60_000;
const DAYS = 14;
const STEP = 30 * MIN;
/** The server refuses a lesson that starts sooner than in an hour. */
const LEAD = 60 * MIN;

/** Every half hour that fits into the free time of the teacher. */
export const startsIn = (free: TimeIntervalDto[], minutes: number, after: number) =>
  free.flatMap((x) => {
    const starts: string[] = [];
    const last = Date.parse(x.endsAt) - minutes * MIN;
    for (
      let at = Math.ceil(Math.max(Date.parse(x.startsAt), after) / STEP) * STEP;
      at <= last;
      at += STEP
    )
      starts.push(new Date(at).toISOString());
    return starts;
  });

/** The chosen moment, whichever way it was entered. */
export const pickedTime = (input: Values) =>
  input.startsAt ?? (input.startsLocal ? fromSchoolInput(input.startsLocal) : '');

export function useFreeTime(teacherId: string) {
  // The window starts at the full hour, so that the request does not change every minute.
  const [from] = useState(() => new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000));
  const range = {
    from: from.toISOString(),
    to: new Date(from.getTime() + DAYS * 86_400_000).toISOString(),
  };
  return useData(teacherId ? `manager/teachers/${teacherId}/free` : null, (o) =>
    getManagerTeacherAvailability(teacherId, range, o),
  );
}

/** Day and time from the free hours of the teacher; another time can still be typed. */
export function TimePick({
  teacherId,
  minutes,
  day: wanted,
}: {
  teacherId: string;
  minutes: number;
  /** The day that the family asked for. */
  day?: string | null | undefined;
}) {
  const data = useFreeTime(teacherId);
  const [byHand, setByHand] = useState(false);
  if (byHand)
    return (
      <div className="time-pick">
        <Input
          name="startsLocal"
          label="Дата и время"
          type="datetime-local"
          required
          min={schoolInput(new Date().toISOString())}
        />
        <button type="button" className="link" onClick={() => setByHand(false)}>
          Выбрать из свободного времени
        </button>
      </div>
    );
  return (
    <div className="time-pick">
      <Ready of={data} rows={2}>
        {({ windows }) => (
          <Slots
            starts={startsIn(
              windows.flatMap((w) => w.free),
              minutes,
              Date.now() + LEAD,
            )}
            wanted={wanted}
          />
        )}
      </Ready>
      <button type="button" className="link" onClick={() => setByHand(true)}>
        Другое время
      </button>
    </div>
  );
}

/** Free starts by days: first the day, then the hour. */
export function Slots({
  starts,
  wanted,
}: {
  starts: string[];
  wanted?: string | null | undefined;
}) {
  const now = useNow();
  const days = [...new Set(starts.map(dayKey))];
  const [chosen, choose] = useState<string>();
  const day = chosen ?? (wanted && days.includes(wanted) ? wanted : days[0]);
  if (!day)
    return (
      <Notice tone="yellow">
        На две недели свободного времени нет. Выберите другого преподавателя или впишите время.
      </Notice>
    );
  const times = starts.filter((x) => dayKey(x) === day);
  const parts = [
    ['Утро', times.filter((x) => hourOf(x) < 12)],
    ['День', times.filter((x) => hourOf(x) >= 12 && hourOf(x) < 17)],
    ['Вечер', times.filter((x) => hourOf(x) >= 17)],
  ] as const;
  return (
    <>
      <div className="day-chips" role="group" aria-label="День">
        {days.map((key) => {
          const noon = `${key}T12:00:00Z`;
          return (
            <button key={key} type="button" aria-pressed={key === day} onClick={() => choose(key)}>
              <span>{key === dayKey(now) ? 'сегодня' : fmtWeekday(noon)}</span>
              <b className="num">{fmtDay(noon)}</b>
              {key === wanted && <small>просят</small>}
            </button>
          );
        })}
      </div>
      <fieldset key={day} className="time-chips">
        <legend>Свободное время преподавателя</legend>
        {parts.map(
          ([name, list]) =>
            list.length > 0 && (
              <div key={name}>
                <span className="muted small">{name}</span>
                <div>
                  {list.map((x) => (
                    <label key={x}>
                      <input type="radio" name="startsAt" value={x} required />
                      <span className="num">{fmtTime(x)}</span>
                    </label>
                  ))}
                </div>
              </div>
            ),
        )}
      </fieldset>
    </>
  );
}
