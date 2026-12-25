import {
  getStudentSkillAudit,
  getStudentSkillSnapshots,
  type LearningGoalDto,
  type SkillDto,
  type SkillSnapshotDto,
} from '@online-school/api-contracts';
import { Flag, Trophy } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useData } from '../../api/data';
import { fmtDate, fmtDay, plural } from '../../shared/format';
import { subjectArt } from '../../shared/subjects';
import { Badge, Empty, Panel } from '../../shared/ui';
import { PageHead } from '../parts';
import { Ready } from '../state';
import { currentSkill, LEVEL_ORDER, LEVELS, useSkillMaps } from './data';
import { LevelSteps } from './parts';
import { PathTabs } from './Reports';
import { Trail } from './Trail';

export function StudentPath() {
  const maps = useSkillMaps();
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState<SkillDto>();
  return (
    <>
      <PageHead title="Путь знаний">
        <PathTabs />
      </PageHead>
      <Ready of={maps} rows={6}>
        {(all) => {
          const map = all.find((x) => x.subjectId === params.get('subject')) ?? all[0];
          if (!map)
            return (
              <section className="card">
                <Empty
                  mood="idea"
                  title="Путь ещё не начался"
                  text="Он появится, когда преподаватель добавит навыки по твоему предмету."
                />
              </section>
            );
          const done = map.skills.filter((x) => x.status === 'APPLYING').length;
          const now = currentSkill(map.skills);
          return (
            <>
              {all.length > 1 && (
                <div className="chips" role="group" aria-label="Предмет">
                  {all.map((x) => (
                    <button
                      key={x.subjectId}
                      type="button"
                      className="chip"
                      aria-pressed={x === map}
                      onClick={() => setParams({ subject: x.subjectId }, { replace: true })}
                    >
                      <span className={`chip-sign tone-${subjectArt(x.subjectName).tone}`}>
                        <img src={subjectArt(x.subjectName).symbol} alt="" />
                      </span>
                      {x.subjectName}
                    </button>
                  ))}
                </div>
              )}
              <section className="card section">
                <div className="card-head">
                  <h2>
                    {done} из {map.totalSkills}{' '}
                    {plural(map.totalSkills, 'навыка', 'навыков', 'навыков')} применяешь без помощи
                  </h2>
                  {map.nextSnapshotIn !== null && (
                    <span className="muted small">
                      Преподаватель обновит карту через {map.nextSnapshotIn}{' '}
                      {plural(map.nextSnapshotIn, 'урок', 'урока', 'уроков')}
                    </span>
                  )}
                </div>
                {map.skills.length ? (
                  <Trail key={map.subjectId} skills={map.skills} onOpen={setOpen} />
                ) : (
                  <Empty
                    mood="idea"
                    title="Навыков пока нет"
                    text="Преподаватель добавит их после первых уроков."
                  />
                )}
                <ul className="legend level-legend">
                  {[...LEVEL_ORDER].reverse().map((x) => (
                    <li key={x}>
                      <LevelSteps level={x} />
                      <span>
                        <b>{LEVELS[x].name}:</b> {LEVELS[x].means}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
              <div className="cols-half">
                <Goals goals={map.learningGoals} current={now} />
                <Growth subjectId={map.subjectId} />
              </div>
            </>
          );
        }}
      </Ready>
      {open && <SkillPanel of={open} onClose={() => setOpen(undefined)} />}
    </>
  );
}

function Goals({ goals, current }: { goals: LearningGoalDto[]; current: SkillDto | undefined }) {
  const sorted = [...goals].sort((a, b) => Number(a.isAchieved) - Number(b.isAchieved));
  return (
    <section className="card section">
      <h2>Мои цели</h2>
      {current && (
        <p className="next-step">
          <b>Следующий шаг.</b> {current.name}: перейти с «{LEVELS[current.status].name}» на «
          {current.status === 'FAMILIARIZING' ? 'Практикую' : 'Применяю'}».
        </p>
      )}
      {goals.length ? (
        <ul className="rows">
          {sorted.map((x) => (
            <li key={x.goalId} className={`row goal${x.isAchieved ? ' tone-teal' : ''}`}>
              <span className={`goal-flag ${x.isAchieved ? 'tone-teal' : 'tone-coral'}`}>
                {x.isAchieved ? <Trophy size={20} /> : <Flag size={20} />}
              </span>
              <span className="grow">
                <b>{x.text}</b>
                <span className="row-sub">
                  {x.isAchieved
                    ? 'Достигнута'
                    : x.targetDate
                      ? `Дойти к ${fmtDate(x.targetDate)}`
                      : 'Без срока'}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <Empty
          mood="question"
          title="Целей пока нет"
          text="Скажи преподавателю, чему хочешь научиться: цель появится здесь."
        />
      )}
    </section>
  );
}

/** Real reviews only: a column is one review, its height is the number of started skills. */
function Growth({ subjectId }: { subjectId: string }) {
  const data = useData(`student/snapshots/${subjectId}`, (o) =>
    getStudentSkillSnapshots({ subjectId, pageSize: 12 }, o),
  );
  return (
    <section className="card section">
      <h2>Как росла карта</h2>
      <Ready of={data} rows={3}>
        {({ items }) =>
          items.length ? (
            <GrowthChart of={[...items].reverse()} />
          ) : (
            <Empty
              mood="time"
              title="Первая точка впереди"
              text="Каждые четыре урока преподаватель пересматривает навыки, и здесь появляется новый столбик."
            />
          )
        }
      </Ready>
    </section>
  );
}

const STARTED = LEVEL_ORDER.filter((x) => x !== 'NOT_STUDIED');
function GrowthChart({ of }: { of: SkillSnapshotDto[] }) {
  const top = Math.max(1, ...of.map((x) => x.skills.length));
  const count = (x: SkillSnapshotDto, level: string) =>
    x.skills.filter((s) => s.status === level).length;
  return (
    <>
      <div
        className="growth squared"
        role="img"
        aria-label="Навыки по уровням на каждом пересмотре"
      >
        {of.map((x) => (
          <div key={x.snapshotId} className="growth-col">
            <div className="growth-stack">
              {STARTED.map((level) =>
                count(x, level) ? (
                  <i
                    key={level}
                    className={`tone-${LEVELS[level].tone} level-fill`}
                    style={{ height: `${(count(x, level) / top) * 100}%` }}
                  >
                    {count(x, level)}
                  </i>
                ) : null,
              )}
            </div>
            <b className="num">{x.lessonNumber}</b>
            <span className="small muted">{fmtDay(x.createdAt)}</span>
          </div>
        ))}
      </div>
      <div className="legend">
        <span>По номеру урока:</span>
        {STARTED.map((x) => (
          <span key={x}>
            <i className={`tone-${LEVELS[x].tone} level-fill`} />
            {LEVELS[x].name}
          </span>
        ))}
      </div>
      <div className="sr-only">
        <table>
          <caption>Навыки на каждом пересмотре</caption>
          <tbody>
            {of.map((x) => (
              <tr key={x.snapshotId}>
                <th scope="row">Урок {x.lessonNumber}</th>
                {STARTED.map((level) => (
                  <td key={level}>
                    {LEVELS[level].name}: {count(x, level)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function SkillPanel({ of, onClose }: { of: SkillDto; onClose: () => void }) {
  const history = useData(`student/skill/${of.skillId}`, (o) =>
    getStudentSkillAudit({ skillId: of.skillId, pageSize: 50 }, o),
  );
  const level = LEVELS[of.status];
  return (
    <Panel title={of.name} variant="modal" onClose={onClose}>
      <div className="line">
        <Badge tone={level.tone}>{level.name}</Badge>
        <span>
          {of.category}, {level.means}
        </span>
      </div>
      <Ready of={history} rows={2}>
        {({ items }) =>
          items.length ? (
            <ol className="history">
              {items.map((x) => (
                <li key={x.auditId} className="history-item">
                  <b>{LEVELS[x.toStatus].name}</b>
                  {x.comment && <span>{x.comment}</span>}
                  <span className="muted small">
                    {fmtDate(x.changedAt)}, {x.teacherName}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <Empty
              mood="time"
              title="Ещё впереди"
              text="Когда дойдёте до этой темы на уроке, здесь появится первая отметка."
            />
          )
        }
      </Ready>
    </Panel>
  );
}
