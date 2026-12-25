import type {
  OverviewLessonDto,
  TeacherEnrollmentDto,
  TeacherStudentOverviewDto,
} from '@online-school/api-contracts';
import { ArrowRight, CalendarDays, CalendarX, CircleCheck, FileText, PenLine } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Segmented } from '../../shared/analytics';
import { fmtDate, plural } from '../../shared/format';
import { useNow } from '../../shared/now';
import { Avatar, Empty, Panel, SubjectSign } from '../../shared/ui';
import { Ready } from '../state';
import { useUrl } from '../url';
import { enrollmentOf, useEnrollments, useHere, useHomework, useOverview } from './data';
import { HomeworkForm } from './GiveHomework';
import { Goals } from './Goals';
import { SkillStrip, ToReview, when, WorkState } from './parts';
import { PupilMaterials } from './PupilMaterials';
import { ReviewWork } from './ReviewWork';
import { SkillsEditor } from './Skills';

const TABS = [
  ['overview', 'Обзор'],
  ['skills', 'Навыки'],
  ['goals', 'Цели'],
  ['homework', 'Задания'],
  ['materials', 'Материалы'],
] as const;

/** The record of a pupil; opens over any page of the cabinet. */
export function PupilWindow({ id }: { id: string }) {
  const { close } = useHere();
  const { get, set } = useUrl();
  const enrollments = useEnrollments();
  const of = enrollments.data?.items.find((x) => x.enrollmentId === id);
  const tab = TABS.find(([x]) => x === get('tab'))?.[0] ?? 'overview';
  return (
    <Panel
      title={of?.studentName ?? 'Ученик'}
      header={<Avatar name={of?.studentName ?? ''} size="lg" />}
      onClose={() => close('pupil', 'tab', 'work')}
    >
      <Ready of={enrollments}>
        {() =>
          of ? (
            <>
              <div className="line lesson-line">
                <SubjectSign name={of.subjectName} size={32} />
                <span>
                  {of.subjectName}, занимается с {fmtDate(of.assignedFrom)}, {of.confirmedLessons}{' '}
                  {plural(of.confirmedLessons, 'урок', 'урока', 'уроков')}
                </span>
              </div>
              <div className="pupil-tabs">
                <Segmented
                  label="Раздел карточки"
                  value={tab}
                  options={TABS.map(([x, name]) => [x, name])}
                  onChange={(x) => set({ tab: x === 'overview' ? null : x, work: null })}
                />
              </div>
              {tab === 'overview' && <Overview of={of} />}
              {tab === 'skills' && <SkillsEditor enrollmentId={id} />}
              {tab === 'goals' && <Goals enrollmentId={id} />}
              {tab === 'homework' && <PupilHomework of={of} />}
              {tab === 'materials' && <PupilMaterials enrollmentId={id} />}
            </>
          ) : (
            <Empty
              mood="search"
              title="Ученик не найден"
              text="Возможно, менеджер передал его другому преподавателю."
            />
          )
        }
      </Ready>
    </Panel>
  );
}

function Overview({ of }: { of: TeacherEnrollmentDto }) {
  const overview = useOverview(of.enrollmentId);
  const { set } = useUrl();
  return (
    <Ready of={overview} rows={5}>
      {(x) => (
        <div className="cols-half">
          <section className="record-block">
            <h3>Навыки</h3>
            <SkillStrip of={x.skills} legend />
            <div className="line">
              <span className="small">Следующий разбор</span>
              <ToReview left={x.lessonsToNextReview} />
            </div>
            <button type="button" className="btn btn-ghost" onClick={() => set({ tab: 'skills' })}>
              Оценить навыки
            </button>
          </section>
          <Waiting of={x} />
          <Lessons title="Ближайшие уроки" of={x.upcomingLessons} />
          <Lessons title="Прошедшие уроки" of={x.recentLessons} />
        </div>
      )}
    </Ready>
  );
}

function Waiting({ of }: { of: TeacherStudentOverviewDto }) {
  const { set } = useUrl();
  const { homework } = of;
  const rows = [
    {
      n: homework.awaitingReview,
      text: `${plural(homework.awaitingReview, 'ждёт', 'ждут', 'ждут')} вашей проверки`,
      tone: 'coral',
    },
    { n: homework.needsRevision, text: 'на доработке', tone: 'yellow' },
    {
      n: homework.notSubmitted,
      text: plural(homework.notSubmitted, 'не сдано', 'не сданы', 'не сдано'),
      tone: 'blue',
    },
    {
      n: homework.reviewed,
      text: plural(homework.reviewed, 'принято', 'приняты', 'принято'),
      tone: 'teal',
    },
  ];
  return (
    <section className="record-block">
      <h3>Задания</h3>
      <ul className="tally">
        {rows.map((x) => (
          <li key={x.tone} className={`tone-${x.tone}${x.n ? '' : ' none'}`}>
            <b className="num">{x.n}</b> {x.text}
          </li>
        ))}
      </ul>
      <div className="line">
        <button type="button" className="btn btn-ghost" onClick={() => set({ tab: 'homework' })}>
          <PenLine size={17} /> Открыть задания
        </button>
        {of.pendingCheckpoints > 0 && (
          <Link className="btn btn-ghost" to="/teacher/checkpoints">
            <FileText size={17} /> Нужен отчёт
          </Link>
        )}
      </div>
    </section>
  );
}

function Lessons({ title, of }: { title: string; of: OverviewLessonDto[] }) {
  const { here } = useHere();
  const now = useNow();
  return (
    <section className="record-block">
      <h3>{title}</h3>
      {of.length ? (
        <ul className="rows">
          {of.map((x) => {
            const Icon =
              x.status === 'CONDUCTED'
                ? CircleCheck
                : x.status === 'CANCELLED'
                  ? CalendarX
                  : CalendarDays;
            return (
              <li key={x.lessonId}>
                <Link className="row" to={here({ lesson: x.lessonId, pupil: null, tab: null })}>
                  <Icon size={19} aria-hidden="true" />
                  <span className="grow">
                    <b>{when(x.startsAt, now)}</b>
                    {x.status === 'CANCELLED' && <span className="row-sub">не состоялся</span>}
                    {x.status !== 'CONDUCTED' && x.status !== 'CANCELLED' && x.startsAt < now && (
                      <span className="row-sub">результат не подтверждён</span>
                    )}
                  </span>
                  <ArrowRight size={18} aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="muted">Уроков нет.</p>
      )}
    </section>
  );
}

function PupilHomework({ of }: { of: TeacherEnrollmentDto }) {
  const homework = useHomework();
  const { get, set } = useUrl();
  const [giving, setGiving] = useState(false);
  const now = useNow();
  const work = get('work');
  if (work)
    return (
      <>
        <button type="button" className="btn btn-ghost back" onClick={() => set({ work: null })}>
          Все задания ученика
        </button>
        <ReviewWork id={work} onReviewed={() => set({ work: null })} />
      </>
    );
  return (
    <>
      {giving ? (
        <section className="act section">
          <h3>Новое задание</h3>
          <HomeworkForm to={[of]} onDone={() => setGiving(false)} />
          <button type="button" className="btn btn-ghost back" onClick={() => setGiving(false)}>
            Отмена
          </button>
        </section>
      ) : (
        <button type="button" className="btn btn-dark back" onClick={() => setGiving(true)}>
          Выдать задание
        </button>
      )}
      <Ready of={homework}>
        {({ items }) => {
          const own = items.filter((x) => enrollmentOf([of], x));
          return own.length ? (
            <ul className="rows">
              {own.map((x) => (
                <li key={x.deliveryId}>
                  <button type="button" className="row" onClick={() => set({ work: x.deliveryId })}>
                    <span className="grow">
                      <b>{x.title}</b>
                      <span className="row-sub">
                        Выдано {fmtDate(x.issuedAt)}
                        {x.dueAt ? `, сдать ${when(x.dueAt, now)}` : ''}
                      </span>
                    </span>
                    <WorkState of={x.state} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty mood="write" title="Заданий ещё не было" />
          );
        }}
      </Ready>
    </>
  );
}
