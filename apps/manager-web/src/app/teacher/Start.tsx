import { getTeacherMeetPair, startLesson } from '@online-school/api-contracts';
import { Clock, Video, VideoOff } from 'lucide-react';
import { read } from '../../api/client';
import { useCommand } from '../../api/command';
import { notify } from '../../api/toasts';
import { dayKey, fmtTime } from '../../shared/format';
import { ProblemNote } from '../state';

/**
 * One click records the actual start and opens the room. The API gives the address of the room
 * only through the started lesson, so before the start there is nothing to open.
 */
export function StartLesson({
  lesson,
  started,
  now,
}: {
  lesson: { lessonId: string; startsAt: string; endsAt: string; meetLinkState?: string };
  started: boolean;
  now: string;
}) {
  const { run, busy, error } = useCommand();
  const linked = lesson.meetLinkState !== 'MISSING';
  const start = async () => {
    // The window is opened by the click itself, otherwise the browser blocks it.
    const target = linked ? window.open('', '_blank') : null;
    const done = await run(
      lesson.lessonId,
      (o) => startLesson(lesson.lessonId, {}, o),
      started ? undefined : 'Начало урока записано',
    );
    if (!done) return void target?.close();
    const pair = await read((o) => getTeacherMeetPair(done.teaching_assignment_id, o));
    const link = pair.ok ? pair.value.published?.meetLink : undefined;
    if (link && target) {
      target.opener = null;
      target.location.replace(link);
    } else if (link) window.location.assign(link);
    else {
      target?.close();
      if (linked) notify('Ссылка на встречу не нашлась. Напишите менеджеру.', 'error');
    }
  };
  const early = now < lesson.startsAt;
  const today = dayKey(lesson.startsAt) === dayKey(now);
  if (early && !today && linked) return null;
  return (
    <div className="start">
      {early ? (
        today && (
          <span className="start-wait">
            <Clock size={18} aria-hidden="true" /> Начать можно в {fmtTime(lesson.startsAt)}
          </span>
        )
      ) : (
        <button
          type="button"
          className="btn btn-dark start-btn"
          disabled={busy}
          onClick={() => void start()}
        >
          <Video size={20} /> {started ? 'Открыть встречу' : 'Начать урок'}
        </button>
      )}
      {!linked && (
        <span className="start-missing">
          <VideoOff size={17} aria-hidden="true" /> Ссылки на встречу ещё нет, напишите менеджеру
        </span>
      )}
      <ProblemNote error={error} />
    </div>
  );
}
