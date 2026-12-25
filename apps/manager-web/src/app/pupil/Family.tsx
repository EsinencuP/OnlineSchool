import {
  listStudentRepresentatives,
  revokeStudentRepresentative,
  verifyStudentRepresentative,
  type RepresentativeLinkDto,
  type VerifyRepresentativeDto,
} from '@online-school/api-contracts';
import { useData } from '../../api/data';
import { fmtDate } from '../../shared/format';
import { Act, Area, Input, Select } from '../form';
import { FAMILY_ROLE, VERIFICATION } from '../labels';
import { Mark, Section } from '../parts';
import { Ready } from '../state';

const ROLES = [
  ['PARENT', 'Родитель'],
  ['LEGAL_GUARDIAN', 'Опекун'],
] as const;
const Basis = () => (
  <>
    <Select name="role" label="Кем приходится" options={ROLES} />
    <Area
      name="basis"
      label="Что вы проверили"
      required
      minLength={5}
      maxLength={500}
      placeholder="Например, видел документ родителя и свидетельство о рождении"
    />
  </>
);

/** Who may sign and pay for the pupil. Only a person whose right was checked signs contracts. */
export function Representatives({ studentId }: { studentId: string }) {
  const data = useData(`students/${studentId}/representatives`, (o) =>
    listStudentRepresentatives(studentId, o),
  );
  const verify = (extra: Partial<VerifyRepresentativeDto>, role?: string, basis?: string) =>
    ({ ...extra, role: role ?? 'PARENT', basis: basis ?? '' }) as VerifyRepresentativeDto;
  return (
    <Section title="Представители">
      <Ready of={data} rows={2}>
        {({ items }) => (
          <div>
            {items.map((x) => (
              <Person key={x.id} of={x} studentId={studentId} verify={verify} />
            ))}
            {!items.length && <p>Представителей пока нет. Без них нельзя внести договор.</p>}
          </div>
        )}
      </Ready>
      <Act
        label="Добавить представителя"
        button="Добавить и подтвердить"
        look="btn-dark btn-sm"
        run={(command, input) => {
          const body = verify(
            {
              fullName: input.fullName ?? '',
              ...(input.phone ? { phone: input.phone } : {}),
              ...(input.email ? { email: input.email } : {}),
            },
            input.role,
            input.basis,
          );
          return command.run(
            body,
            (o) => verifyStudentRepresentative(studentId, body, o),
            'Представитель подтверждён',
          );
        }}
      >
        <Input name="fullName" label="Имя и фамилия" required minLength={2} maxLength={200} />
        <div className="form-row">
          <Input name="phone" label="Телефон" type="tel" placeholder="+373…" />
          <Input name="email" label="Почта" type="email" />
        </div>
        <Basis />
      </Act>
    </Section>
  );
}

function Person({
  of,
  studentId,
  verify,
}: {
  of: RepresentativeLinkDto;
  studentId: string;
  verify: (
    x: Partial<VerifyRepresentativeDto>,
    role?: string,
    basis?: string,
  ) => VerifyRepresentativeDto;
}) {
  return (
    <article className="record">
      <div className="line">
        <b>{of.fullName}</b>
        <Mark map={VERIFICATION} code={of.verification} />
      </div>
      <span>{[FAMILY_ROLE[of.role], of.phone, of.email].filter(Boolean).join(', ')}</span>
      {of.verifiedAt && (
        <span className="muted">
          Проверено {fmtDate(of.verifiedAt)}
          {of.verifiedBy && `, ${of.verifiedBy}`}: {of.basis}
        </span>
      )}
      {of.verification === 'PENDING' && (
        <Act
          label="Подтвердить право"
          button="Подтвердить"
          run={(command, input) => {
            const body = verify({ representativeId: of.representativeId }, input.role, input.basis);
            return command.run(
              body,
              (o) => verifyStudentRepresentative(studentId, body, o),
              'Представитель подтверждён',
            );
          }}
        >
          <Basis />
        </Act>
      )}
      {of.verification === 'VERIFIED' &&
        (of.openContracts > 0 ? (
          <span className="muted">Подписал действующие договоры: {of.openContracts}</span>
        ) : (
          <Act
            label="Отозвать право"
            button="Отозвать"
            tone="btn-danger"
            look="link"
            run={(command, input) => {
              const body = { reason: input.reason ?? '' };
              return command.run(
                body,
                (o) => revokeStudentRepresentative(studentId, of.id, body, o),
                'Право отозвано',
              );
            }}
          >
            <Area name="reason" label="Причина" required minLength={5} maxLength={500} />
          </Act>
        ))}
    </article>
  );
}
