import { useEffect, useState } from 'react';
import { dayKey, fmtDayLong } from './format';

/** The time of the screen; a countdown and the join button must not wait for a reload. */
export function useNow(every = 20_000) {
  const [now, setNow] = useState(() => new Date().toISOString());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date().toISOString()), every);
    return () => clearInterval(timer);
  }, [every]);
  return now;
}

/** "сегодня", "завтра" or the date: people think in days, not in numbers. */
export function dayName(iso: string, now: string) {
  const day = dayKey(iso);
  if (day === dayKey(now)) return 'сегодня';
  if (day === dayKey(new Date(Date.parse(now) + 86_400_000).toISOString())) return 'завтра';
  return fmtDayLong(iso);
}
