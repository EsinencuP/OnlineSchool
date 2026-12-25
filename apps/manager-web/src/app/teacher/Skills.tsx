import {
  assessTeacherSkill,
  getTeacherSkillHistory,
  type TeacherSkillDto,
} from '@online-school/api-contracts';
import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { useData } from '../../api/data';
import { fmtDate, plural } from '../../shared/format';
import { Empty } from '../../shared/ui';
import { Area } from '../form';
import { ProblemNote, Ready } from '../state';
import { LEVEL_ORDER, LEVELS, useSkills, useSteps, type Level } from './data';

interface Change {
  level: Level;
  comment: string;
}

/**
 * All skills of a pupil on one screen: several levels are changed at once and saved with one
 * reason. After a lesson the reason is already there, taken from the note about the lesson.
 */
export function SkillsEditor({
  enrollmentId,
  basis = '',
  onSaved,
}: {
  enrollmentId: string;
  basis?: string;
  onSaved?: () => void;
}) {
  const map = useSkills(enrollmentId);
  const [changes, setChanges] = useState<Record<string, Change>>({});
  const [reason, setReason] = useState(basis);
  const { busy, error, run } = useSteps();
  const count = Object.keys(changes).length;

  const pick = (skill: TeacherSkillDto, level: Level) =>
    setChanges((before) => {
      const { [skill.skillId]: old, ...rest } = before;
      return level === skill.status
        ? rest
        : { ...rest, [skill.skillId]: { level, comment: old?.comment ?? '' } };
    });
  const save = async () => {
    const saved = await run(
      Object.entries(changes).map(([skillId, x]) => {
        const body = {
          level: x.level,
          basis: reason.trim(),
          ...(x.comment.trim() ? { publicComment: x.comment.trim() } : {}),
        };
        return {
          key: skillId,
          input: body,
          request: (o) => assessTeacherSkill(enrollmentId, skillId, body, o),
        };
      }),
      (n) =>
        `${plural(n, 'Сохранён', 'Сохранены', 'Сохранено')} ${n} ${plural(n, 'навык', 'навыка', 'навыков')}`,
    );
    setChanges((before) =>
      Object.fromEntries(Object.entries(before).filter(([id]) => !saved.includes(id))),
    );
    if (saved.length === count) onSaved?.();
  };

  return (
    <Ready of={map} rows={5}>
      {({ skills }) => {
        if (!skills.length)
          return (
            <Empty
              mood="idea"
              title="Навыков пока нет"
              text="Список навыков по предмету ведёт академия."
            />
          );
        const groups = [...new Set(skills.map((x) => x.category))];
        return (
          <form
            className="skills"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            {groups.map((group) => (
              <section key={group} className="skill-group">
                <h3>{group}</h3>
                <ul>
                  {skills
                    .filter((x) => x.category === group)
                    .map((x) => (
                      <SkillRow
                        key={x.skillId}
                        enrollmentId={enrollmentId}
                        of={x}
                        change={changes[x.skillId]}
                        pick={(level) => pick(x, level)}
                        say={(comment) =>
                          setChanges((before) => ({
                            ...before,
                            [x.skillId]: { ...before[x.skillId]!, comment },
                          }))
                        }
                      />
                    ))}
                </ul>
              </section>
            ))}
            {count > 0 && (
              <div className="skills-save tone-teal">
                <Area
                  label="На чём основана оценка"
                  hint="Это видят только преподаватели и академия."
                  value={reason}
                  required
                  minLength={5}
                  maxLength={1000}
                  rows={2}
                  onChange={(e) => setReason(e.target.value)}
                />
                <ProblemNote error={error} />
                <div className="line">
                  <button type="submit" className="btn btn-dark" disabled={busy}>
                    {busy
                      ? 'Сохраняем…'
                      : `Сохранить ${count} ${plural(count, 'изменение', 'изменения', 'изменений')}`}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={busy}
                    onClick={() => setChanges({})}
                  >
                    Отменить
                  </button>
                </div>
              </div>
            )}
          </form>
        );
      }}
    </Ready>
  );
}

function SkillRow({
  enrollmentId,
  of,
  change,
  pick,
  say,
}: {
  enrollmentId: string;
  of: TeacherSkillDto;
  change: Change | undefined;
  pick: (level: Level) => void;
  say: (comment: string) => void;
}) {
  const [history, setHistory] = useState(false);
  const level = change?.level ?? of.status;
  return (
    <li className={`skill${change ? ' changed' : ''}`}>
      <div className="skill-name">
        <b>{of.name}</b>
        {of.assessedAt ? (
          <button
            type="button"
            className="skill-more"
            aria-expanded={history}
            onClick={() => setHistory(!history)}
          >
            Оценён {fmtDate(of.assessedAt)}
            <ChevronDown size={14} aria-hidden="true" />
          </button>
        ) : (
          <span className="row-sub">Ещё не оценивали</span>
        )}
      </div>
      <div className="level-pick" role="group" aria-label={`Уровень: ${of.name}`}>
        {LEVEL_ORDER.map((x) => (
          <button
            key={x}
            type="button"
            className={`tone-${LEVELS[x].tone}`}
            aria-pressed={level === x}
            title={LEVELS[x].means}
            onClick={() => pick(x)}
          >
            {LEVELS[x].name}
          </button>
        ))}
      </div>
      {change && (
        <div className="skill-comment">
          <span className="muted small">Было: {LEVELS[of.status].name}</span>
          <input
            type="text"
            maxLength={500}
            value={change.comment}
            aria-label={`Комментарий ученику: ${of.name}`}
            placeholder="Комментарий ученику, если нужен"
            onChange={(e) => say(e.target.value)}
          />
        </div>
      )}
      {history && <SkillHistory enrollmentId={enrollmentId} skillId={of.skillId} />}
    </li>
  );
}

function SkillHistory({ enrollmentId, skillId }: { enrollmentId: string; skillId: string }) {
  const history = useData(`teacher/skills/${enrollmentId}/${skillId}`, (o) =>
    getTeacherSkillHistory(enrollmentId, skillId, o),
  );
  return (
    <div className="skill-history">
      <Ready of={history} rows={1}>
        {({ items }) => (
          <ol className="history">
            {items.map((x) => (
              <li key={x.auditId} className="history-item">
                <span>
                  <b>{LEVELS[x.toStatus].name}</b>{' '}
                  <span className="muted small">
                    {fmtDate(x.changedAt)}, {x.teacherName}
                  </span>
                </span>
                {x.publicComment && <span className="small">Ученику: {x.publicComment}</span>}
                <span className="muted small">Основание: {x.basis}</span>
              </li>
            ))}
          </ol>
        )}
      </Ready>
    </div>
  );
}
