import type { TeacherEnrollmentDto } from '@online-school/api-contracts';
import { FileText, PenLine } from 'lucide-react';
import { plural } from '../../shared/format';
import { useNow } from '../../shared/now';
import { Avatar, Badge, Empty } from '../../shared/ui';
import { openable, PageHead, SearchField } from '../parts';
import { Ready } from '../state';
import { useUrl } from '../url';
import { useEnrollments, useHere, useOverview } from './data';
import { LevelLegend, SkillStrip, ToReview, when } from './parts';

/** Question of the page: who are my pupils and who needs me. */
export function TeacherStudents() {
  const enrollments = useEnrollments();
  const { get } = useUrl();
  const now = useNow();
  const items = enrollments.data?.items ?? [];
  const text = get('q').trim().toLowerCase();
  const shown = items.filter((x) => x.studentName.toLowerCase().includes(text));
  return (
    <>
      <PageHead title="Ученики">{items.length > 8 && <SearchField text="Имя ученика" />}</PageHead>
      <Ready of={enrollments} rows={6}>
        {() =>
          items.length ? (
            <section className="card">
              <div className="table-wrap">
                <table className="data cards pupils">
                  <thead>
                    <tr>
                      <th>Ученик</th>
                      <th>Ждёт вас</th>
                      <th>Следующий урок</th>
                      <th>Навыки</th>
                      <th>Уроки до разбора</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((x) => (
                      <Pupil key={x.enrollmentId} of={x} now={now} />
                    ))}
                  </tbody>
                </table>
              </div>
              {shown.length > 0 && <LevelLegend />}
              {!shown.length && <Empty mood="search" title="Такого ученика нет" />}
            </section>
          ) : (
            <section className="card">
              <Empty
                mood="idea"
                title="Учеников пока нет"
                text="Менеджер закрепит ученика за вами, и он появится здесь."
              />
            </section>
          )
        }
      </Ready>
    </>
  );
}

function Pupil({ of, now }: { of: TeacherEnrollmentDto; now: string }) {
  const { open } = useHere();
  const overview = useOverview(of.enrollmentId);
  const x = overview.data;
  const wait = '…';
  return (
    <tr {...openable(() => open({ pupil: of.enrollmentId, tab: null }))}>
      <td>
        <span className="cell-person">
          <Avatar name={of.studentName} />
          <span>
            <b>{of.studentName}</b>
            <span className="sub">
              {of.subjectName}, {of.confirmedLessons}{' '}
              {plural(of.confirmedLessons, 'урок', 'урока', 'уроков')}
            </span>
          </span>
        </span>
      </td>
      <td data-label="Ждёт вас">
        {x ? (
          x.homework.awaitingReview || x.pendingCheckpoints ? (
            <span className="line">
              {x.homework.awaitingReview > 0 && (
                <Badge tone="coral" icon={<PenLine />}>
                  {x.homework.awaitingReview}{' '}
                  {plural(x.homework.awaitingReview, 'работа', 'работы', 'работ')}
                </Badge>
              )}
              {x.pendingCheckpoints > 0 && (
                <Badge tone="violet" icon={<FileText />}>
                  {x.pendingCheckpoints}{' '}
                  {plural(x.pendingCheckpoints, 'отчёт', 'отчёта', 'отчётов')}
                </Badge>
              )}
            </span>
          ) : (
            <span className="muted">Ничего</span>
          )
        ) : (
          wait
        )}
      </td>
      <td data-label="Следующий урок">
        {of.nextLessonAt ? when(of.nextLessonAt, now) : <span className="muted">Не назначен</span>}
      </td>
      <td data-label="Навыки" className="pupil-skills">
        {x ? <SkillStrip of={x.skills} /> : wait}
      </td>
      <td data-label="Уроки до разбора">
        {x ? <ToReview left={x.lessonsToNextReview} short /> : wait}
      </td>
    </tr>
  );
}
