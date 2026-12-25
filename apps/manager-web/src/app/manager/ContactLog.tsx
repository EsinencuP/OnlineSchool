import {
  getManagerLead,
  getManagerStudentCard,
  listManagerContacts,
  recordManagerContact,
  type ContactDto,
  type RecordContactDto,
} from '@online-school/api-contracts';
import { Phone } from 'lucide-react';
import { useState } from 'react';
import type { Command } from '../../api/command';
import { useData } from '../../api/data';
import { fmtDateTime, fromSchoolInput, schoolInput } from '../../shared/format';
import { Badge } from '../../shared/ui';
import { Act, Area, Input, Select, type Values } from '../form';
import { CHANNEL, CONTACT_RESULT, label, options } from '../labels';
import { Section, useMore } from '../parts';
import { Ready } from '../state';

type Subject = Pick<RecordContactDto, 'leadId' | 'studentId' | 'teacherId'>;

/** A number that can be called at once. */
export const Call = ({ phone, who }: { phone: string; who?: string | null | undefined }) => (
  <a className="btn btn-sm call" href={`tel:${phone.replace(/[^+\d]/g, '')}`}>
    <Phone size={16} aria-hidden="true" />
    {who && `${who}, `}
    <span className="num">{phone}</span>
  </a>
);

/** Lists hide the numbers of families, so a number is asked for one person at a time. */
export function CallFamily({ studentId, leadId }: Pick<Subject, 'studentId' | 'leadId'>) {
  const pupil = useData(studentId ? `manager/students/${studentId}` : null, (o) =>
    getManagerStudentCard(studentId!, o),
  );
  const lead = useData(leadId ? `manager/leads/${leadId}` : null, (o) =>
    getManagerLead(leadId!, o),
  );
  if (pupil.error ?? lead.error)
    return <span className="muted">{(pupil.error ?? lead.error)!.message}</span>;
  if (!pupil.data && !lead.data) return <span className="muted">Ищем телефон…</span>;
  const numbers: [string | null, string | null][] = pupil.data
    ? [
        [pupil.data.contacts.guardianName, pupil.data.contacts.guardianPhone],
        [pupil.data.fullName, pupil.data.contacts.phone],
      ]
    : [[lead.data!.guardianName ?? lead.data!.contactName, lead.data!.phone]];
  const known = numbers.filter(
    ([, phone], i) => phone && numbers.findIndex((x) => x[1] === phone) === i,
  );
  return (
    <span className="line">
      {known.map(([who, phone]) => (
        <Call key={phone} who={who} phone={phone!} />
      ))}
      {!known.length && <span className="muted">Телефона нет в карточке</span>}
    </span>
  );
}
export function CallOnDemand({
  name,
  ...about
}: Parameters<typeof CallFamily>[0] & { name: string }) {
  const [shown, setShown] = useState(false);
  if (shown) return <CallFamily {...about} />;
  return (
    <button
      type="button"
      className="btn btn-sm"
      aria-label={`Показать телефон: ${name}`}
      onClick={() => setShown(true)}
    >
      <Phone size={16} aria-hidden="true" /> Телефон
    </button>
  );
}

/** Who was called, what was agreed and what comes next. A mistake is corrected by a new record. */
export function ContactLog({ about, taskId }: { about: Subject; taskId?: string }) {
  const { limit, more } = useMore(10);
  const params = { ...about, limit };
  const data = useData(`manager/contacts?${JSON.stringify(params)}`, (o) =>
    listManagerContacts(params, o),
  );
  const send = (command: Command, input: Values, extra: Partial<RecordContactDto> = {}) => {
    const body: RecordContactDto = {
      ...about,
      ...extra,
      ...(taskId ? { taskId } : {}),
      channel: input.channel as RecordContactDto['channel'],
      result: input.result as RecordContactDto['result'],
      summary: input.summary ?? '',
      ...(input.nextAction ? { nextAction: input.nextAction } : {}),
      ...(input.occurredAt ? { occurredAt: fromSchoolInput(input.occurredAt) } : {}),
    };
    return command.run(body, (o) => recordManagerContact(body, o), 'Разговор записан');
  };
  return (
    <Section title="Разговоры">
      <Act
        label="Записать разговор"
        button="Сохранить"
        look={taskId ? 'btn-ghost btn-sm' : 'btn-dark btn-sm'}
        run={(command, input) => send(command, input)}
      >
        <Fields />
      </Act>
      <Ready of={data} rows={2}>
        {({ items, nextCursor }) => (
          <div>
            {items.map((row) => (
              <article key={row.contactId} className={`record${row.supersededById ? ' old' : ''}`}>
                <div className="line">
                  <b>{CHANNEL[row.channel]}</b>
                  <Badge tone={label(CONTACT_RESULT, row.result).tone}>
                    {label(CONTACT_RESULT, row.result).text}
                  </Badge>
                  {row.supersededById && <Badge tone="neutral">исправлено</Badge>}
                </div>
                <p>{row.summary}</p>
                {row.nextAction && <p>Дальше: {row.nextAction}</p>}
                <span className="muted">
                  {fmtDateTime(row.occurredAt)}, {row.managerName}
                </span>
                {!row.supersededById && (
                  <Act
                    label="Исправить"
                    button="Сохранить исправление"
                    look="link"
                    run={(command, input) => send(command, input, { correctsId: row.contactId })}
                  >
                    <Fields of={row} />
                  </Act>
                )}
              </article>
            ))}
            {!items.length && <p className="muted">Разговоров ещё не было.</p>}
            {more(nextCursor)}
          </div>
        )}
      </Ready>
    </Section>
  );
}

function Fields({ of }: { of?: ContactDto }) {
  return (
    <>
      <div className="form-row">
        <Select
          name="channel"
          label="Как связались"
          options={options(CHANNEL)}
          defaultValue={of?.channel}
        />
        <Select
          name="result"
          label="Чем закончилось"
          options={options(CONTACT_RESULT)}
          defaultValue={of?.result}
        />
      </div>
      <Area
        name="summary"
        label="О чём говорили"
        required
        minLength={3}
        maxLength={2000}
        defaultValue={of?.summary}
      />
      <Input
        name="nextAction"
        label="Что дальше"
        maxLength={500}
        defaultValue={of?.nextAction ?? ''}
      />
      <Input
        name="occurredAt"
        label="Когда"
        type="datetime-local"
        max={schoolInput(new Date().toISOString())}
        defaultValue={of ? schoolInput(of.occurredAt) : ''}
        hint={of ? undefined : 'Если пусто, запишется текущее время'}
      />
    </>
  );
}
