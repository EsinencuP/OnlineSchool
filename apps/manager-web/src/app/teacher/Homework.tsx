import type { TeacherHomeworkItemDto } from '@online-school/api-contracts';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useMedia } from '../../shared/media';
import { useNow } from '../../shared/now';
import { Avatar, Empty, Panel } from '../../shared/ui';
import { Segmented } from '../../shared/analytics';
import { PageHead } from '../parts';
import { Ready } from '../state';
import { useUrl } from '../url';
import { useHomework } from './data';
import { GiveHomework } from './GiveHomework';
import { when, WorkState } from './parts';
import { ReviewWork } from './ReviewWork';

const TABS: { id: string; name: string; states: TeacherHomeworkItemDto['state'][] }[] = [
  { id: 'check', name: 'Проверить', states: ['AWAITING_REVIEW'] },
  { id: 'wait', name: 'У учеников', states: ['NOT_SUBMITTED', 'NEEDS_REVISION'] },
  { id: 'done', name: 'Принятые', states: ['REVIEWED', 'CANCELLED'] },
];
const EMPTY = {
  check: ['done', 'Всё проверено', 'Новые работы появятся здесь, как только ученики их сдадут.'],
  wait: ['idea', 'Все задания сданы', 'Можно выдать новое.'],
  done: ['write', 'Принятых работ пока нет', 'Здесь останутся работы, которые вы приняли.'],
} as const;

/** Question of the page: what to check now. The oldest answer waits first. */
export function TeacherHomework() {
  const homework = useHomework();
  const { get, set } = useUrl();
  const now = useNow();
  // Enough room for the list and the work side by side; otherwise the work opens over the list.
  const wide = useMedia('(min-width: 1021px)');
  const [giving, setGiving] = useState(false);
  const all = homework.data?.items ?? [];
  const opened = all.find((x) => x.deliveryId === get('open'));
  const tab =
    TABS.find((x) => x.id === get('tab')) ??
    TABS.find((x) => opened && x.states.includes(opened.state)) ??
    TABS[0]!;
  const of = (states: TeacherHomeworkItemDto['state'][]) =>
    all.filter((x) => states.includes(x.state));
  const shown = of(tab.states).sort((a, b) =>
    tab.id === 'check'
      ? (a.latestSubmittedAt ?? '').localeCompare(b.latestSubmittedAt ?? '')
      : tab.id === 'wait'
        ? (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9')
        : b.issuedAt.localeCompare(a.issuedAt),
  );
  const current = shown.find((x) => x.deliveryId === get('open')) ?? (wide ? shown[0] : undefined);
  const next = () => {
    const left = shown.filter((x) => x !== current);
    set({ tab: tab.id, open: tab.id === 'check' ? (left[0]?.deliveryId ?? null) : null });
  };
  return (
    <>
      <PageHead title="Задания">
        <Segmented
          label="Какие задания"
          value={tab.id}
          options={TABS.map((x) => [x.id, x.name, of(x.states).length])}
          onChange={(id) => set({ tab: id, open: null })}
        />
        <button type="button" className="btn btn-dark" onClick={() => setGiving(true)}>
          <Plus size={18} /> Выдать задание
        </button>
      </PageHead>
      <Ready of={homework} rows={6}>
        {({ more }) =>
          shown.length ? (
            <div className="desk">
              <ul className="desk-list card">
                {shown.map((x) => (
                  <li key={x.deliveryId}>
                    <button
                      type="button"
                      className="row"
                      aria-current={current === x ? 'true' : undefined}
                      onClick={() => set({ tab: tab.id, open: x.deliveryId })}
                    >
                      <Avatar name={x.studentName} />
                      <span className="grow">
                        <b>{x.title}</b>
                        <span className="row-sub">{x.studentName}</span>
                        {tab.id === 'check' ? (
                          <span className={`row-sub${x.isLate ? ' neg' : ''}`}>
                            Сдано {x.latestSubmittedAt && when(x.latestSubmittedAt, now)}
                            {x.isLate && ', позже срока'}
                          </span>
                        ) : (
                          <span className="line">
                            <WorkState of={x.state} />
                            {tab.id === 'wait' && (
                              <span className={`row-sub${x.dueAt && x.dueAt < now ? ' neg' : ''}`}>
                                {!x.dueAt
                                  ? 'без срока'
                                  : `${x.dueAt < now ? 'срок был' : 'до'} ${when(x.dueAt, now).replace(' в ', ', ')}`}
                              </span>
                            )}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                ))}
                {more && (
                  <li className="muted small desk-more">
                    Показаны последние 200 заданий. Старые открываются в карточке ученика.
                  </li>
                )}
              </ul>
              {current &&
                (wide ? (
                  <section className="card desk-work">
                    <ReviewWork
                      key={current.deliveryId}
                      id={current.deliveryId}
                      onReviewed={next}
                    />
                  </section>
                ) : (
                  <Panel title="Работа" onClose={() => set({ open: null })}>
                    <ReviewWork
                      key={current.deliveryId}
                      id={current.deliveryId}
                      onReviewed={next}
                    />
                  </Panel>
                ))}
            </div>
          ) : (
            <section className="card">
              <Empty
                mood={EMPTY[tab.id as keyof typeof EMPTY][0]}
                title={EMPTY[tab.id as keyof typeof EMPTY][1]}
                text={EMPTY[tab.id as keyof typeof EMPTY][2]}
              />
            </section>
          )
        }
      </Ready>
      {giving && <GiveHomework onClose={() => setGiving(false)} />}
    </>
  );
}
