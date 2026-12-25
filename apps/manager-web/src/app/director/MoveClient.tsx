import {
  listDirectorManagerAvailability,
  reassignLeadManager,
  reassignStudentManager,
} from '@online-school/api-contracts';
import { useData } from '../../api/data';
import { Act, Input, Select } from '../form';
import { AVAILABILITY, label } from '../labels';
import { Ready } from '../state';

/** One family goes to another manager together with its open tasks. */
export function MoveClient({
  of,
  from,
  look = 'link',
}: {
  of: { id: string; kind: 'STUDENT' | 'LEAD' };
  from?: string | null;
  look?: string;
}) {
  return (
    <Act
      label="Передать другому"
      button="Передать"
      look={look}
      run={(command, input) => {
        const body = {
          managerId: input.managerId ?? '',
          ...(input.comment ? { comment: input.comment } : {}),
        };
        return command.run(
          body,
          (o) =>
            of.kind === 'LEAD'
              ? reassignLeadManager(of.id, body, o)
              : reassignStudentManager(of.id, body, o),
          'Передано вместе с задачами',
        );
      }}
    >
      <Managers except={from} />
      <Input name="comment" label="Что важно знать" minLength={3} maxLength={500} />
    </Act>
  );
}

function Managers({ except }: { except?: string | null | undefined }) {
  const data = useData('director/managers', (o) => listDirectorManagerAvailability(o));
  return (
    <Ready of={data} rows={1}>
      {({ managers }) => (
        <Select
          name="managerId"
          label="Кому"
          required
          options={managers
            .filter((m) => m.managerId !== except)
            .map((m) => [
              m.managerId,
              `${m.fullName}, ${label(AVAILABILITY, m.status).text.toLowerCase()}`,
            ])}
        />
      )}
    </Ready>
  );
}
