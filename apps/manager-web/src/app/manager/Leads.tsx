import {
  claimManagerLead,
  createManagerLead,
  getManagerLead,
  getManagerLeadSummary,
  listManagerLeads,
  listManagerLeadTeacherCandidates,
  listSubjects,
  loseManagerLead,
  reopenManagerLead,
  scheduleManagerTrial,
  transitionManagerLead,
  updateManagerLead,
  type CreateLeadDto,
  type LeadDto,
  type LeadListItemDto,
  type LoseLeadDto,
} from '@online-school/api-contracts';
import { CalendarDays, Check as Tick, Clock, Plus, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useCommand } from '../../api/command';
import { useData } from '../../api/data';
import { Segmented } from '../../shared/analytics';
import { dayKey, fmtDate, fmtDateTime, relative } from '../../shared/format';
import { Badge, Notice, Panel, SubjectSign } from '../../shared/ui';
import { Act, Area, Check, Form, Input, Select, type Values, useSeen } from '../form';
import { label, LEAD_SOURCE, LEAD_STAGE, LOST_REASON, options, TRIAL_OUTCOME } from '../labels';
import { Facts, Mark, PageHead, SearchField, Section, useMore } from '../parts';
import { Ready } from '../state';
import { query, useUrl } from '../url';
import { CallFamily, ContactLog } from './ContactLog';
import { conversionText } from './data';
import { Slots, startsIn } from './TimePick';

const OPEN = ['NEW', 'IN_PROGRESS', 'TRIAL', 'AWAITING_PAYMENT'] as const;
const CLOSED = ['CONVERTED', 'LOST'] as const;
type Stage = LeadListItemDto['stage'];
const now = () => new Date().toISOString();

/** Question of the screen: whom to answer first and what is the next step of every family. */
export function Leads() {
  const url = useUrl();
  const closed = url.get('view') === 'closed';
  const overdue = url.get('overdue') === '1';
  const summary = useData('manager/leads/summary', (o) => getManagerLeadSummary(o));
  const id = url.get('lead');
  const x = summary.data;
  return (
    <>
      <PageHead
        title="Заявки"
        {...(x
          ? {
              text: `Сегодня пришло ${x.createdToday}, пробных уроков ${x.trialsToday}. ${conversionText(x.conversion30dBp)}`,
            }
          : {})}
      >
        <button type="button" className="btn btn-dark" onClick={() => url.set({ new: '1' })}>
          <Plus size={18} aria-hidden="true" /> Новая заявка
        </button>
      </PageHead>
      <div className="toolbar">
        <Segmented<'open' | 'closed'>
          label="Какие заявки"
          value={closed ? 'closed' : 'open'}
          onChange={(v) => url.set({ view: v === 'closed' ? 'closed' : null, overdue: null })}
          options={[
            ['open', 'Открытые'],
            ['closed', 'Закрытые'],
          ]}
        />
        {!closed && (
          <button
            type="button"
            className="chip"
            aria-pressed={overdue}
            onClick={() => url.set({ overdue: overdue ? null : '1' })}
          >
            <TriangleAlert size={16} aria-hidden="true" /> Пора связаться
            {x && <span className="n">{x.overdueFollowups}</span>}
          </button>
        )}
        <span className="grow" />
        <select
          className="filter-select"
          aria-label="Источник"
          value={url.get('source')}
          onChange={(e) => url.set({ source: e.target.value || null })}
        >
          <option value="">Все источники</option>
          {options(LEAD_SOURCE).map(([code, text]) => (
            <option key={code} value={code}>
              {text}
            </option>
          ))}
        </select>
        <SearchField />
      </div>
      <div className="kanban">
        {(closed ? CLOSED : OPEN).map((stage) => (
          <Column
            key={stage}
            stage={stage}
            count={x?.countsByStage[stage as (typeof OPEN)[number]]}
          />
        ))}
      </div>
      {id && <LeadWindow key={id} id={id} onClose={() => url.set({ lead: null })} />}
      {url.get('new') && (
        <NewLead
          onClose={() => url.set({ new: null })}
          onDone={(lead) => url.set({ new: null, lead: lead.leadId })}
        />
      )}
    </>
  );
}

function Column({ stage, count }: { stage: Stage; count: number | undefined }) {
  const url = useUrl();
  const { limit, more } = useMore();
  const search = url.get('q').trim();
  const params = query({
    stage,
    limit,
    search: search.length > 1 ? search : '',
    source: url.get('source') as LeadListItemDto['source'],
    ...(url.get('overdue') === '1' ? { overdue: true } : {}),
  });
  const filtered = Object.keys(params).length > 2;
  const data = useData(`manager/leads?${JSON.stringify(params)}`, (o) =>
    listManagerLeads(params, o),
  );
  const { text, tone } = label(LEAD_STAGE, stage);
  const shown = data.data && `${data.data.items.length}${data.data.nextCursor ? '+' : ''}`;
  return (
    <section className={`kcol tone-${tone}`} aria-label={text}>
      <div className="kcol-head">
        <h2>{text}</h2>
        <span className="kcol-count num">{(!filtered && count) || (shown ?? '—')}</span>
      </div>
      <Ready of={data} rows={2}>
        {({ items, nextCursor }) => (
          <>
            {items.map((lead) => (
              <LeadCard key={lead.leadId} lead={lead} open={() => url.set({ lead: lead.leadId })} />
            ))}
            {!items.length && <p className="muted">Пусто</p>}
            {more(nextCursor)}
          </>
        )}
      </Ready>
    </section>
  );
}

function LeadCard({ lead, open }: { lead: LeadListItemDto; open: () => void }) {
  const who = lead.grade ? `${lead.grade} класс` : lead.audience === 'ADULT' ? 'взрослый' : '';
  return (
    <button type="button" className={`kcard${lead.isOverdue ? ' overdue' : ''}`} onClick={open}>
      <span className="cell-person">
        <SubjectSign name={lead.subjectName ?? ''} size={40} />
        <span>
          <b>{lead.contactName}</b>
          <span className="sub">{[lead.subjectName, who].filter(Boolean).join(', ')}</span>
        </span>
      </span>
      {lead.possibleDuplicateAtIntake && <Badge tone="violet">возможный повтор</Badge>}
      {lead.stage === 'TRIAL' && lead.trialAt && (
        <span className="meta plain">
          <CalendarDays size={16} aria-hidden="true" /> Пробный {fmtDateTime(lead.trialAt)}
        </span>
      )}
      <span className="meta">
        {lead.nextActionAt ? (
          <>
            {lead.isOverdue ? (
              <TriangleAlert size={16} aria-hidden="true" />
            ) : (
              <Clock size={16} aria-hidden="true" />
            )}
            {lead.isOverdue ? 'Срок был' : 'Связаться'} {relative(lead.nextActionAt, now())}
          </>
        ) : (
          <>
            {LEAD_SOURCE[lead.source]}, {fmtDate(lead.createdAt)}
          </>
        )}
      </span>
    </button>
  );
}

const ROAD = [...OPEN, 'CONVERTED'] as const;
/** Where the family is on its way to paid lessons. */
function Road({ stage }: { stage: Stage }) {
  const at = ROAD.indexOf(stage as (typeof ROAD)[number]);
  return (
    <ol className="road" aria-label="Путь заявки">
      {ROAD.map((x, i) => (
        <li
          key={x}
          className={i < at ? 'done' : i === at ? `now tone-${label(LEAD_STAGE, x).tone}` : ''}
          {...(i === at ? { 'aria-current': 'step' as const } : {})}
        >
          {i < at && <Tick size={15} aria-label="Пройдено" />}
          <span>{label(LEAD_STAGE, x).text}</span>
        </li>
      ))}
    </ol>
  );
}

function LeadWindow({ id, onClose }: { id: string; onClose: () => void }) {
  const data = useData(`manager/leads/${id}`, (o) => getManagerLead(id, o));
  const lead = data.data;
  return (
    <Panel
      title={lead?.contactName ?? 'Заявка'}
      header={lead && <SubjectSign name={lead.subjectName ?? ''} size={52} />}
      onClose={onClose}
    >
      <Ready of={data}>
        {(x) => (
          <>
            {x.stage === 'LOST' ? (
              <Notice tone="neutral">
                Заявка закрыта: {x.lostReason ? LOST_REASON[x.lostReason] : 'без причины'}
                {x.lostComment && `. ${x.lostComment}`}
              </Notice>
            ) : (
              <>
                <Road stage={x.stage} />
                <div className="line">
                  {x.nextActionAt && (
                    <Badge
                      tone={x.isOverdue ? 'coral' : 'blue'}
                      icon={x.isOverdue ? <TriangleAlert /> : <Clock />}
                    >
                      {x.isOverdue ? 'Пора связаться, срок был' : 'Связаться'}{' '}
                      {relative(x.nextActionAt, now())}
                    </Badge>
                  )}
                  {x.stage !== 'CONVERTED' && <CallFamily leadId={x.leadId} />}
                </div>
              </>
            )}
            {x.possibleDuplicateAtIntake && (
              <Notice tone="violet">
                Похоже на повтор: такой телефон или почта уже были.{' '}
                {(x.phone ?? x.email) && (
                  <Link
                    className="link"
                    to={`/manager/leads?q=${encodeURIComponent(x.phone ?? x.email!)}`}
                  >
                    Найти похожие заявки
                  </Link>
                )}
              </Notice>
            )}
            <div className="window-cols">
              <div className="stack">
                <NextStep lead={x} />
                {x.trial && <TrialResult of={x.trial} />}
                <Contact lead={x} />
              </div>
              <div className="stack">
                <ContactLog about={{ leadId: x.leadId }} />
                <Section title="История">
                  <ol className="history">
                    {[...x.history].reverse().map((h) => (
                      <li key={h.at + h.to} className="history-item">
                        <b>{label(LEAD_STAGE, h.to).text}</b>
                        <span className="sub">
                          {fmtDateTime(h.at)}
                          {!h.byManager && ', автоматически'}
                        </span>
                      </li>
                    ))}
                  </ol>
                </Section>
              </div>
            </div>
          </>
        )}
      </Ready>
    </Panel>
  );
}

function TrialResult({ of }: { of: NonNullable<LeadDto['trial']> }) {
  return (
    <Section title="Пробный урок">
      <Facts
        of={[
          ['Итог', <Mark key="mark" map={TRIAL_OUTCOME} code={of.outcome} />],
          ['Когда', fmtDateTime(of.startsAt)],
          ['Преподаватель', of.teacherName],
          [
            'Отзыв',
            of.feedbackSummary ?? (of.feedbackStatus === 'SUBMITTED' ? 'отправлен' : 'ещё нет'),
          ],
        ]}
      />
      <div className="steps">
        <Link
          className="btn btn-sm"
          to={`/manager/schedule?day=${dayKey(of.startsAt)}&lesson=${of.lessonId}`}
        >
          Урок в расписании
        </Link>
        {of.meetLink && (
          <a className="btn btn-ghost btn-sm" href={of.meetLink} target="_blank" rel="noreferrer">
            Открыть ссылку
          </a>
        )}
      </div>
    </Section>
  );
}

function Contact({ lead }: { lead: LeadDto }) {
  const subjects = useData('subjects', (o) => listSubjects(o));
  return (
    <Section title="Семья">
      <Facts
        of={[
          ['Предмет', lead.subjectName],
          ['Класс', lead.audience === 'ADULT' ? 'взрослый ученик' : lead.grade],
          ['Родитель', lead.guardianName],
          [
            'Телефон',
            lead.phone && <a href={`tel:${lead.phone.replace(/[^+\d]/g, '')}`}>{lead.phone}</a>,
          ],
          ['Почта', lead.email && <a href={`mailto:${lead.email}`}>{lead.email}</a>],
          ['Комментарий', lead.comment],
          ['Откуда', LEAD_SOURCE[lead.source]],
          ['Пришла', fmtDateTime(lead.createdAt)],
        ]}
      />
      {!CLOSED.includes(lead.stage as (typeof CLOSED)[number]) && (
        <Act
          label="Изменить данные"
          button="Сохранить"
          version={lead.version}
          run={(command, input, _, version) => {
            const body = {
              version,
              contactName: input.contactName ?? '',
              ...(input.guardianName ? { guardianName: input.guardianName } : {}),
              ...(input.phone ? { phone: input.phone } : {}),
              ...(input.email ? { email: input.email } : {}),
              ...(input.comment || lead.comment ? { comment: input.comment ?? '' } : {}),
              ...(input.grade ? { grade: Number(input.grade) } : {}),
              ...(input.subjectId && input.subjectId !== lead.subjectId
                ? { subjectId: input.subjectId }
                : {}),
            };
            return command.run(body, (o) => updateManagerLead(lead.leadId, body, o), 'Сохранено');
          }}
        >
          <LeadFields
            of={lead}
            subjects={(subjects.data?.items ?? []).filter(
              (s) => !s.closedAt || s.id === lead.subjectId,
            )}
            adult={lead.audience === 'ADULT'}
          />
        </Act>
      )}
    </Section>
  );
}

/** The server replaces these fields of a request but never empties them, so the form says it at once. */
const kept = (value: string | number | null | undefined) =>
  value ? { required: true, hint: 'Можно заменить, но не убрать' } : {};

function LeadFields({
  of,
  subjects,
  adult,
}: {
  of?: LeadDto;
  subjects: { id: string; name: string }[];
  adult: boolean;
}) {
  return (
    <>
      <div className="form-row">
        <Input
          name="contactName"
          label="Имя ученика"
          required
          minLength={2}
          maxLength={120}
          defaultValue={of?.contactName}
        />
        {!adult && (
          <Input
            name="guardianName"
            label="Родитель"
            required
            minLength={2}
            maxLength={120}
            defaultValue={of?.guardianName ?? ''}
          />
        )}
      </div>
      <div className="form-row">
        <Input
          name="phone"
          label="Телефон"
          type="tel"
          placeholder="+373…"
          pattern="\+?[0-9 \(\)\-]{6,20}"
          {...kept(of?.phone)}
          defaultValue={of?.phone ?? ''}
        />
        <Input
          name="email"
          label="Почта"
          type="email"
          {...kept(of?.email)}
          defaultValue={of?.email ?? ''}
        />
      </div>
      <div className="form-row">
        <Select
          name="subjectId"
          label="Предмет"
          required
          key={subjects.length}
          defaultValue={of?.subjectId ?? ''}
          options={[['', 'Выберите предмет'], ...subjects.map((s) => [s.id, s.name] as const)]}
        />
        {!adult && (
          <Input
            name="grade"
            label="Класс"
            type="number"
            min={1}
            max={11}
            {...kept(of?.grade)}
            defaultValue={of?.grade ?? ''}
          />
        )}
      </div>
      <Area name="comment" label="Комментарий" maxLength={2000} defaultValue={of?.comment ?? ''} />
    </>
  );
}

function NextStep({ lead }: { lead: LeadDto }) {
  const command = useCommand();
  const { leadId, version, stage, trial } = lead;
  const lose = (
    <Act
      label="Закрыть без оплаты"
      button="Закрыть заявку"
      tone="btn-danger"
      version={lead.version}
      run={(cmd, input, _, version) => {
        const body: LoseLeadDto = {
          version,
          reason: input.reason as LoseLeadDto['reason'],
          ...(input.comment ? { comment: input.comment } : {}),
        };
        return cmd.run(body, (o) => loseManagerLead(leadId, body, o), 'Заявка закрыта');
      }}
    >
      <Select name="reason" label="Почему" options={options(LOST_REASON)} />
      <Area name="comment" label="Подробности" maxLength={500} />
      {trial?.outcome === 'PENDING' && (
        <p className="muted">Назначенный пробный урок будет отменён.</p>
      )}
    </Act>
  );
  const toPay = (extra?: string) => {
    const body = {
      version,
      to: 'AWAITING_PAYMENT' as const,
      ...(extra ? { skipTrialReason: extra } : {}),
    };
    return [
      body,
      (o: Parameters<typeof transitionManagerLead>[2]) => transitionManagerLead(leadId, body, o),
      'Карточка ученика готова',
    ] as const;
  };
  if (stage === 'CONVERTED' || stage === 'AWAITING_PAYMENT')
    return (
      <Section title="Следующий шаг">
        <p>
          {stage === 'CONVERTED'
            ? 'Семья оплатила занятия. Дальше обучение ведётся в карточке ученика.'
            : 'Оформите в карточке ученика договор и покупку. После проверки квитанции заявка закроется сама.'}
        </p>
        <div className="steps">
          {lead.studentId && (
            <Link className="btn btn-dark" to={`/manager/students?student=${lead.studentId}`}>
              Открыть ученика
            </Link>
          )}
          {stage === 'AWAITING_PAYMENT' && (
            <>
              <Trial lead={lead} label="Назначить пробный" />
              {lose}
            </>
          )}
        </div>
      </Section>
    );
  if (stage === 'LOST')
    return (
      <Section title="Следующий шаг">
        <p>Если семья вернулась, откройте заявку снова. История сохранится.</p>
        <button
          type="button"
          className="btn btn-dark"
          disabled={command.busy}
          onClick={() =>
            void command.run(
              { version },
              (o) => reopenManagerLead(leadId, { version }, o),
              'Заявка снова в работе',
            )
          }
        >
          Вернуть в работу
        </button>
        {command.error && <Notice tone="coral">{command.error.message}</Notice>}
      </Section>
    );
  return (
    <Section title="Следующий шаг">
      <p>
        {stage === 'NEW'
          ? 'Позвоните семье и возьмите заявку в работу.'
          : stage === 'IN_PROGRESS'
            ? 'Назначьте пробный урок. Он бесплатный.'
            : trial?.outcome === 'ATTENDED'
              ? 'Пробный урок прошёл. Договоритесь об обучении и создайте карточку ученика.'
              : 'Дождитесь пробного урока. Его итог отметит преподаватель.'}
      </p>
      <div className="steps">
        {stage === 'NEW' && (
          <button
            type="button"
            className="btn btn-dark"
            disabled={command.busy}
            onClick={() =>
              void command.run(
                { version },
                (o) => claimManagerLead(leadId, { version }, o),
                'Заявка у вас в работе',
              )
            }
          >
            Взять в работу
          </button>
        )}
        {stage === 'IN_PROGRESS' && (
          <>
            <Trial lead={lead} label="Назначить пробный" look="btn-dark" />
            <Act
              label="Без пробного"
              button="Перейти к оплате"
              run={(cmd, input) => cmd.run(...toPay(input.reason))}
            >
              <Input
                name="reason"
                label="Почему пробный не нужен"
                required
                minLength={3}
                maxLength={500}
                placeholder="Например, учился у нас раньше"
              />
            </Act>
          </>
        )}
        {stage === 'TRIAL' && trial?.outcome === 'ATTENDED' && (
          <button
            type="button"
            className="btn btn-dark"
            disabled={command.busy}
            onClick={() => void command.run(...toPay())}
          >
            Перейти к оплате
          </button>
        )}
        {lose}
      </div>
      {command.error && <Notice tone="coral">{command.error.message}</Notice>}
    </Section>
  );
}

/** Teachers of the subject with their load; only free time can be chosen. */
function Trial({ lead, label: text, look }: { lead: LeadDto; label: string; look?: string }) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button type="button" className={`btn ${look ?? 'btn-ghost'}`} onClick={() => setOpen(true)}>
        {text}
      </button>
    );
  return <TrialForm lead={lead} close={() => setOpen(false)} />;
}
function TrialForm({ lead, close }: { lead: LeadDto; close: () => void }) {
  const command = useCommand();
  const [version] = useSeen(lead.version, command);
  const data = useData(`manager/leads/${lead.leadId}/candidates`, (o) =>
    listManagerLeadTeacherCandidates(lead.leadId, { days: 14 }, o),
  );
  const [teacherId, setTeacher] = useState('');
  return (
    <div className="act">
      <Ready of={data} rows={2}>
        {({ candidates, trialMinutes }) => {
          const fit = candidates.filter((c) => c.teachesSubject);
          const chosen = fit.find((c) => c.teacherId === teacherId);
          return (
            <Form
              command={command}
              button="Назначить"
              disabled={!chosen?.trialSlots.length}
              submit={async (input) => {
                const body = { version, teacherId, startsAt: input.startsAt ?? '' };
                const done = await command.run(
                  body,
                  (o) => scheduleManagerTrial(lead.leadId, body, o),
                  'Пробный урок назначен',
                );
                if (done) close();
              }}
              extra={
                <button type="button" className="btn btn-ghost" onClick={close}>
                  Отмена
                </button>
              }
            >
              {!fit.length && (
                <Notice tone="yellow">
                  Этот предмет сейчас никто не ведёт. Сообщите руководителю.
                </Notice>
              )}
              <fieldset className="pick-list">
                <legend>Преподаватель, {lead.subjectName}</legend>
                {fit.map((c) => {
                  const first = startsIn(c.trialSlots, trialMinutes, Date.now())[0];
                  return (
                    <label key={c.teacherId}>
                      <input
                        type="radio"
                        name="teacher"
                        checked={teacherId === c.teacherId}
                        onChange={() => setTeacher(c.teacherId)}
                        required
                      />
                      <span>
                        <b>{c.fullName}</b>
                        <span className="sub">
                          Учеников: {c.activeStudents}, свободно{' '}
                          {Math.floor(c.freeMinutesNext7Days / 60)} ч за неделю.
                          {first && ` Ближайшее время: ${fmtDateTime(first)}.`}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </fieldset>
              {chosen && (
                <div className="time-pick">
                  <p>Урок длится {trialMinutes} минут.</p>
                  <Slots
                    key={teacherId}
                    starts={startsIn(chosen.trialSlots, trialMinutes, Date.now())}
                  />
                </div>
              )}
            </Form>
          );
        }}
      </Ready>
    </div>
  );
}

function NewLead({ onClose, onDone }: { onClose: () => void; onDone: (lead: LeadDto) => void }) {
  const command = useCommand();
  const [adult, setAdult] = useState(false);
  const subjects = useData('subjects', (o) => listSubjects(o));
  const submit = async (input: Values) => {
    const body: CreateLeadDto = {
      audience: adult ? 'ADULT' : 'CHILD',
      contactName: input.contactName ?? '',
      subjectId: input.subjectId ?? '',
      source: input.source as CreateLeadDto['source'],
      ...(input.guardianName ? { guardianName: input.guardianName } : {}),
      ...(input.phone ? { phone: input.phone } : {}),
      ...(input.email ? { email: input.email } : {}),
      ...(input.grade ? { grade: Number(input.grade) } : {}),
      ...(input.comment ? { comment: input.comment } : {}),
      ...(input.force ? { forceCreate: true } : {}),
    };
    const lead = await command.run(body, (o) => createManagerLead(body, o), 'Заявка создана');
    if (lead) onDone(lead);
  };
  return (
    <Panel title="Новая заявка" variant="modal" onClose={onClose}>
      <Form command={command} button="Создать заявку" submit={submit}>
        <Segmented<'child' | 'adult'>
          label="Кто будет учиться"
          value={adult ? 'adult' : 'child'}
          onChange={(v) => setAdult(v === 'adult')}
          options={[
            ['child', 'Ребёнок'],
            ['adult', 'Взрослый'],
          ]}
        />
        <LeadFields
          subjects={(subjects.data?.items ?? []).filter((s) => !s.closedAt)}
          adult={adult}
        />
        <Select name="source" label="Откуда узнали" options={options(LEAD_SOURCE)} />
        {command.error?.code === 'LEAD_DUPLICATE_SUSPECTED' && (
          <Check name="force" label="Это другая семья или другой ребёнок, создать заявку" />
        )}
      </Form>
    </Panel>
  );
}
