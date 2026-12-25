import {
  createTeacherGoal,
  getTeacherGoals,
  updateTeacherGoal,
  type TeacherGoalDto,
  type UpdateGoalDto,
} from '@online-school/api-contracts';
import { Archive, CircleCheck, Flag, Pause, Play } from 'lucide-react';
import type { ReactNode } from 'react';
import { useCommand } from '../../api/command';
import { useData } from '../../api/data';
import { fmtDate } from '../../shared/format';
import { Badge, Empty } from '../../shared/ui';
import { Act, Area, Input, Select } from '../form';
import { today } from '../parts';
import { ProblemNote, Ready } from '../state';
import { useSkills } from './data';

const noon = (day: string) => `${day}T10:00:00Z`;
const ORDER: TeacherGoalDto['status'][] = ['ACTIVE', 'PAUSED', 'ACHIEVED', 'ARCHIVED'];

/** What the pupil and the teacher agreed on; the pupil sees active and achieved goals. */
export function Goals({ enrollmentId }: { enrollmentId: string }) {
  const goals = useData(`teacher/goals/${enrollmentId}`, (o) => getTeacherGoals(enrollmentId, o));
  const skills = useSkills(enrollmentId);
  const skillName = (id: string | null) => skills.data?.skills.find((x) => x.skillId === id)?.name;
  return (
    <>
      <div className="goal-new">
        <Act
          label="Поставить цель"
          button="Поставить цель"
          look="btn-dark"
          run={(command, input) => {
            const body = {
              text: input.text ?? '',
              ...(input.targetDate ? { targetDate: input.targetDate } : {}),
              ...(input.skillId ? { skillId: input.skillId } : {}),
            };
            return command.run(
              body,
              (o) => createTeacherGoal(enrollmentId, body, o),
              'Цель поставлена',
            );
          }}
        >
          <Area
            name="text"
            label="Чего хотим добиться"
            hint="Ученик увидит эту цель в своём кабинете."
            placeholder="Например, решать системы уравнений без подсказок"
            required
            minLength={5}
            maxLength={500}
          />
          <div className="form-row">
            <Input name="targetDate" type="date" label="К какому дню" min={today()} />
            <Select
              name="skillId"
              label="Навык"
              options={[
                ['', 'Без навыка'],
                ...(skills.data?.skills ?? []).map((x) => [x.skillId, x.name] as const),
              ]}
            />
          </div>
        </Act>
      </div>
      <Ready of={goals} rows={3}>
        {(x) =>
          x.goals.length ? (
            <ul className="rows">
              {[...x.goals]
                .sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status))
                .map((g) => (
                  <Goal
                    key={g.goalId}
                    enrollmentId={enrollmentId}
                    of={g}
                    skill={skillName(g.skillId)}
                  />
                ))}
            </ul>
          ) : (
            <Empty
              mood="idea"
              title="Целей пока нет"
              text="Договоритесь с учеником о первой цели, и она появится у него в кабинете."
            />
          )
        }
      </Ready>
    </>
  );
}

const STATUS: Record<TeacherGoalDto['status'], ReactNode> = {
  ACTIVE: null,
  ACHIEVED: (
    <Badge tone="teal" icon={<CircleCheck />}>
      Достигнута
    </Badge>
  ),
  PAUSED: (
    <Badge tone="yellow" icon={<Pause />}>
      На паузе
    </Badge>
  ),
  ARCHIVED: (
    <Badge tone="neutral" icon={<Archive />}>
      В архиве
    </Badge>
  ),
};

function Goal({
  enrollmentId,
  of,
  skill,
}: {
  enrollmentId: string;
  of: TeacherGoalDto;
  skill: string | undefined;
}) {
  const { run, busy, error } = useCommand();
  const change = (body: UpdateGoalDto, done: string) =>
    void run([of.goalId, body], (o) => updateTeacherGoal(enrollmentId, of.goalId, body, o), done);
  const overdue = of.status === 'ACTIVE' && of.targetDate !== null && of.targetDate < today();
  const about = [
    of.targetDate && `${overdue ? 'срок прошёл' : 'до'} ${fmtDate(noon(of.targetDate))}`,
    skill && `навык «${skill}»`,
  ].filter(Boolean);
  return (
    <li className="row goal">
      <span className={`flag tone-${of.status === 'ACHIEVED' ? 'teal' : 'blue'}`}>
        <Flag size={19} aria-hidden="true" />
      </span>
      <span className="grow">
        <b>{of.text}</b>
        {about.length > 0 && (
          <span className={`row-sub${overdue ? ' neg' : ''}`}>{about.join(', ')}</span>
        )}
        {STATUS[of.status]}
        <ProblemNote error={error} />
      </span>
      {of.status !== 'ARCHIVED' && (
        <span className="goal-actions">
          {of.status !== 'ACHIEVED' && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={busy}
              onClick={() => change({ status: 'ACHIEVED' }, 'Цель достигнута')}
            >
              <CircleCheck size={16} /> Достигнута
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={busy}
            onClick={() =>
              of.status === 'ACTIVE'
                ? change({ status: 'PAUSED' }, 'Цель на паузе')
                : change({ status: 'ACTIVE' }, 'Цель снова в работе')
            }
          >
            {of.status === 'ACTIVE' ? (
              <>
                <Pause size={16} /> Пауза
              </>
            ) : (
              <>
                <Play size={16} /> Вернуть
              </>
            )}
          </button>
          {of.status !== 'ACTIVE' && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={busy}
              onClick={() => change({ status: 'ARCHIVED' }, 'Цель убрана в архив')}
            >
              <Archive size={16} /> В архив
            </button>
          )}
        </span>
      )}
    </li>
  );
}
