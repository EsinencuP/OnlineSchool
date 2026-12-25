import {
  listManagerContacts,
  recordManagerContact,
  type ContactDto,
  type RecordContactDto,
} from '@online-school/api-contracts';
import type { Command } from '../../api/command';
import { useData } from '../../api/data';
import { fmtDateTime } from '../../shared/format';
import { Badge } from '../../shared/ui';
import { Act, Area, Input, Select, type Values } from '../form';
import { CHANNEL, CONTACT_RESULT, label, options } from '../labels';
import { localInput, Section, useMore } from '../parts';
import { Ready } from '../state';

type Subject = Pick<RecordContactDto, 'leadId' | 'studentId' | 'teacherId'>;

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
      ...(input.occurredAt ? { occurredAt: new Date(input.occurredAt).toISOString() } : {}),
    };
    return command.run(body, (o) => recordManagerContact(body, o), 'Разговор записан');
  };
  return (
    <Section title="Разговоры">
      <Act
        label="Записать разговор"
        button="Сохранить"
        look="btn-dark btn-sm"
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
        max={localInput(new Date())}
        defaultValue={of ? localInput(new Date(of.occurredAt)) : ''}
        hint={of ? undefined : 'Пусто — сейчас'}
      />
    </>
  );
}
