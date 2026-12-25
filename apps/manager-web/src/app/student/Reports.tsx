import { markStudentReportRead, type EducationalReportDto } from '@online-school/api-contracts';
import { Lightbulb, Star, Target } from 'lucide-react';
import { useEffect } from 'react';
import { NavLink } from 'react-router-dom';
import { useCommand } from '../../api/command';
import { fmtDate, plural } from '../../shared/format';
import { Badge, Empty } from '../../shared/ui';
import { PageHead } from '../parts';
import { Ready } from '../state';
import { useReports } from './data';
import { SubjectSign } from './parts';

export function PathTabs() {
  const fresh = useReports().data?.items.filter((x) => x.isNew).length;
  return (
    <nav className="tabs" aria-label="Путь знаний">
      <NavLink to="/student/path">Карта и цели</NavLink>
      <NavLink to="/student/reports">
        Отчёты
        {fresh ? (
          <span className="n">
            {fresh} {plural(fresh, 'новый', 'новых', 'новых')}
          </span>
        ) : null}
      </NavLink>
    </nav>
  );
}

export function StudentReports() {
  const reports = useReports();
  return (
    <>
      <PageHead
        title="Отчёты"
        text="Каждые восемь уроков преподаватель пишет, что получилось и над чем поработать."
      >
        <PathTabs />
      </PageHead>
      <Ready of={reports} rows={4}>
        {({ items }) =>
          items.length ? (
            <div className="stack">
              {items.map((x, i) => (
                <Report key={x.reportId} of={x} open={i === 0 || x.isNew} />
              ))}
            </div>
          ) : (
            <section className="card">
              <Empty
                mood="time"
                title="Первый отчёт впереди"
                text="Он появится после восьмого урока по предмету."
              />
            </section>
          )
        }
      </Ready>
    </>
  );
}

const PARTS = [
  ['achievements', 'Что получилось', 'tone-teal', Star],
  ['growthAreas', 'Над чем поработать', 'tone-yellow', Target],
  ['recommendations', 'Что делать дальше', 'tone-blue', Lightbulb],
] as const;

function Report({ of, open }: { of: EducationalReportDto; open: boolean }) {
  const { run } = useCommand();
  // An open new report counts as read after a moment on the screen, not by a flash of loading.
  useEffect(() => {
    if (!of.isNew) return;
    const timer = setTimeout(
      () => void run(of.reportId, (o) => markStudentReportRead(of.reportId, o)),
      4000,
    );
    return () => clearTimeout(timer);
  }, [of.isNew, of.reportId, run]);
  return (
    <details className="card report" open={open}>
      <summary>
        <SubjectSign name={of.subjectName} />
        <span className="grow">
          <h2>{of.subjectName}</h2>
          <span className="row-sub">
            {fmtDate(of.periodFrom)} – {fmtDate(of.periodTo)}, {of.teacherName}
          </span>
        </span>
        {of.isNew && <Badge tone="coral">Новый</Badge>}
      </summary>
      <div className="report-parts">
        {PARTS.map(([key, title, tone, Icon]) => (
          <section key={key} className={`tile ${tone}`}>
            <h3>
              <Icon size={20} aria-hidden="true" /> {title}
            </h3>
            <p>{of.content[key]}</p>
          </section>
        ))}
      </div>
    </details>
  );
}
