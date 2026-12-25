import {
  getTeacherHomeworkCard,
  reviewTeacherHomework,
  type TeacherHomeworkSubmissionDto,
  type TeacherHomeworkCardDto,
} from '@online-school/api-contracts';
import { CircleCheck, CirclePause } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useCommand } from '../../api/command';
import { useData } from '../../api/data';
import { fmtDateTime } from '../../shared/format';
import { useNow } from '../../shared/now';
import { Avatar, Badge, Empty } from '../../shared/ui';
import { ProblemNote, Ready } from '../state';
import { enrollmentOf, useEnrollments, useHere } from './data';
import { when, WorkState } from './parts';

/** The answer of the pupil next to the task; the decision is one of two buttons under one comment. */
export function ReviewWork({ id, onReviewed }: { id: string; onReviewed: () => void }) {
  const card = useData(`teacher/homework/${id}`, (o) => getTeacherHomeworkCard(id, o));
  const enrollments = useEnrollments();
  const { here } = useHere();
  const now = useNow();
  return (
    <Ready of={card} rows={5}>
      {(x) => {
        const [last, ...older] = x.submissions;
        const enrollment = enrollmentOf(enrollments.data?.items, x);
        return (
          <article className="work">
            <header className="work-head">
              <Avatar name={x.studentName} size="lg" />
              <div>
                <h2>{x.title}</h2>
                <div className="line">
                  {enrollment ? (
                    <Link className="link" to={here({ pupil: enrollment.enrollmentId, tab: null })}>
                      {x.studentName}
                    </Link>
                  ) : (
                    <span>{x.studentName}</span>
                  )}
                  <WorkState of={x.state} />
                </div>
              </div>
            </header>
            <section className="work-task">
              <h3>Задание</h3>
              <p className="as-typed">{x.description}</p>
              <span className="muted small">
                Выдано {fmtDateTime(x.issuedAt)}
                {x.dueAt ? `, срок ${when(x.dueAt, now)}` : ', без срока'}
              </span>
            </section>
            {last ? (
              <>
                <Answer of={last} late={x.isLate} now={now} total={x.submissionCount} />
                {x.canReview && <Decision of={x} last={last} onReviewed={onReviewed} />}
                {older.length > 0 && (
                  <details className="work-older">
                    <summary>Прошлые версии: {older.length}</summary>
                    {older.map((s) => (
                      <Answer key={s.submissionId} of={s} now={now} total={x.submissionCount} />
                    ))}
                  </details>
                )}
              </>
            ) : (
              <Empty
                mood="time"
                title="Ответа пока нет"
                text="Когда ученик сдаст работу, она поднимется в начало списка."
              />
            )}
          </article>
        );
      }}
    </Ready>
  );
}

function Answer({
  of,
  late,
  now,
  total,
}: {
  of: TeacherHomeworkSubmissionDto;
  late?: boolean;
  now: string;
  total: number;
}) {
  return (
    <section className="answer">
      <div className="line">
        <h3>{total > 1 ? `Ответ, версия ${of.version}` : 'Ответ ученика'}</h3>
        <span className="muted small">{when(of.submittedAt, now)}</span>
        {late && <Badge tone="coral">Сдано позже срока</Badge>}
      </div>
      <p className="as-typed squared">
        {of.text || 'Текста нет. Файлы ученика в этом окне пока не открываются.'}
      </p>
      {of.review && (
        <div className={`review tone-${of.review.result === 'ACCEPTED' ? 'teal' : 'yellow'}`}>
          <b>{of.review.result === 'ACCEPTED' ? 'Принято' : 'Вернули на доработку'}</b>
          {of.review.comment && <p>{of.review.comment}</p>}
          <span className="small">{when(of.review.reviewedAt, now)}</span>
        </div>
      )}
    </section>
  );
}

function Decision({
  of,
  last,
  onReviewed,
}: {
  of: TeacherHomeworkCardDto;
  last: TeacherHomeworkSubmissionDto;
  onReviewed: () => void;
}) {
  const [comment, setComment] = useState('');
  const [asked, setAsked] = useState(false);
  const { run, busy, error } = useCommand();
  const text = comment.trim();
  const decide = async (result: 'ACCEPTED' | 'NEEDS_REVISION') => {
    if (result === 'NEEDS_REVISION' && text.length < 5) return setAsked(true);
    const body = { submissionId: last.submissionId, result, ...(text ? { comment: text } : {}) };
    const saved = await run(
      body,
      (o) => reviewTeacherHomework(of.deliveryId, body, o),
      result === 'ACCEPTED' ? 'Работа принята' : 'Работа возвращена ученику',
    );
    if (saved) onReviewed();
  };
  const wrong = asked && text.length < 5;
  return (
    <section className="decision">
      <div className="field">
        <label htmlFor="review-comment">Комментарий ученику</label>
        <textarea
          id="review-comment"
          rows={3}
          maxLength={2000}
          value={comment}
          aria-invalid={wrong}
          aria-describedby="review-hint"
          placeholder="Что получилось и что поправить"
          onChange={(e) => setComment(e.target.value)}
        />
        <span id="review-hint" className={`hint${wrong ? ' neg' : ''}`} role="status">
          {wrong
            ? 'Чтобы вернуть работу, напишите, что исправить.'
            : 'Для возврата на доработку комментарий обязателен.'}
        </span>
      </div>
      <ProblemNote error={error} />
      <div className="line">
        <button
          type="button"
          className="btn btn-dark"
          disabled={busy || (text.length > 0 && text.length < 5)}
          onClick={() => void decide('ACCEPTED')}
        >
          <CircleCheck size={18} /> Принять
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy}
          onClick={() => void decide('NEEDS_REVISION')}
        >
          <CirclePause size={18} /> Вернуть на доработку
        </button>
      </div>
    </section>
  );
}
