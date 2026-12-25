import { listFailedMail, repeatFailedMail } from '@online-school/api-contracts';
import { useData } from '../api/data';
import { fmtDateTime } from '../shared/format';
import { Empty } from '../shared/ui';
import { Act } from './form';
import { MAIL_FAILURE } from './labels';
import { Section } from './parts';
import { Ready } from './state';

export const useFailedMail = () => useData('failed-mail', (o) => listFailedMail(o));

/** Letters that reached nobody. The new attempt goes to the address known now. */
export function FailedMail({ quiet = false }: { quiet?: boolean }) {
  const list = useFailedMail();
  if (quiet && !list.data?.items.length) return null;
  return (
    <Section title="Письма не дошли">
      <Ready of={list}>
        {({ items }) =>
          items.length ? (
            <div className="table-wrap">
              <table className="data cards">
                <thead>
                  <tr>
                    <th scope="col">Кому</th>
                    <th scope="col">Письмо</th>
                    <th scope="col">Причина</th>
                    <th scope="col">Когда</th>
                    <th scope="col">
                      <span className="sr-only">Действие</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((x) => (
                    <tr key={x.id}>
                      <td>
                        <b>{x.recipientName || '—'}</b>
                        <div className="muted">{x.email ?? 'адреса нет'}</div>
                      </td>
                      <td data-label="Письмо">{x.subject}</td>
                      <td data-label="Причина">{MAIL_FAILURE[x.reason] ?? x.reason}</td>
                      <td data-label="Когда" className="num">
                        {fmtDateTime(x.createdAt)}
                      </td>
                      <td>
                        <Act
                          label="Отправить ещё раз"
                          button="Отправить"
                          run={(command) =>
                            command.run(
                              { id: x.id },
                              (o) => repeatFailedMail(x.id, o),
                              'Отправляем',
                            )
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="Все письма дошли" text="Недоставленных писем нет." />
          )
        }
      </Ready>
    </Section>
  );
}
