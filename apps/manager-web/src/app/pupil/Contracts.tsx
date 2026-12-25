import {
  endContract,
  getContractDocumentUrl,
  listContractRevisions,
  listContracts,
  listPupilSubjects,
  listStudentRepresentatives,
  registerContract,
  type RegisterContractDto,
} from '@online-school/api-contracts';
import { useState } from 'react';
import { useData } from '../../api/data';
import { fmtDate } from '../../shared/format';
import { Badge, Notice } from '../../shared/ui';
import { Act, Area, Check, Input, Select } from '../form';
import { CONTRACT_KIND, CONTRACT_STATUS, LOCALE } from '../labels';
import { dayStart, Mark, openFile, Section, today } from '../parts';
import { Ready } from '../state';
import { FileInput } from '../upload';

const FAMILY_KINDS = ['TEACHER_FAMILY', 'PLATFORM_TERMS', 'DATA_CONSENT'] as const;

/** Signed papers of the family. A purchase is possible only with a contract with that teacher. */
export function PupilContracts({ studentId }: { studentId: string }) {
  const data = useData(`contracts?student=${studentId}`, (o) => listContracts({ studentId }, o));
  return (
    <Section title="Договоры и согласия">
      <Ready of={data} rows={2}>
        {({ items }) => (
          <div>
            {items.map((x) => (
              <article key={x.id} className="record">
                <div className="line">
                  <b>{CONTRACT_KIND[x.kind]}</b>
                  <Mark map={CONTRACT_STATUS} code={x.status} />
                  {x.outdated && x.status !== 'ENDED' && (
                    <Badge tone="yellow">вышла новая редакция</Badge>
                  )}
                </div>
                <span>
                  {[x.teacher?.fullName, x.representative?.fullName].filter(Boolean).join(' и ')}
                </span>
                <span className="muted">
                  Подписан {fmtDate(x.signedOn)}, редакция {x.revision.revision}{' '}
                  {LOCALE[x.revision.locale]}
                  {x.endedAt && `. Закончился ${fmtDate(x.endedAt)}: ${x.endReason}`}
                </span>
                <button
                  type="button"
                  className="link"
                  onClick={() => void openFile((o) => getContractDocumentUrl(x.id, o))}
                >
                  Открыть документ
                </button>
                {x.status !== 'ENDED' && x.kind !== 'PLATFORM_TERMS' && (
                  <Act
                    label="Завершить действие"
                    button="Завершить"
                    tone="btn-danger"
                    look="link"
                    run={(command, input) => {
                      const body = {
                        reason: input.reason ?? '',
                        ...(input.documentId ? { documentId: input.documentId } : {}),
                        ...(input.receivedAt && input.receivedAt !== today()
                          ? { receivedAt: dayStart(input.receivedAt) }
                          : {}),
                      };
                      return command.run(body, (o) => endContract(x.id, body, o), 'Завершено');
                    }}
                  >
                    <Area name="reason" label="Причина" required minLength={5} maxLength={500} />
                    {x.kind === 'DATA_CONSENT' && (
                      <>
                        <FileInput label="Заявление об отзыве" kind="CONSENT" required />
                        <Input
                          name="receivedAt"
                          label="Когда получили"
                          type="date"
                          max={today()}
                          required
                        />
                      </>
                    )}
                  </Act>
                )}
              </article>
            ))}
            {!items.length && <p>Подписанных документов пока нет.</p>}
          </div>
        )}
      </Ready>
      <Act
        label="Внести подписанный документ"
        button="Внести"
        look="btn-dark btn-sm"
        run={(command, input, form) => {
          const marks = new FormData(form).getAll('mark').map(String);
          const body: RegisterContractDto = {
            kind: input.kind as RegisterContractDto['kind'],
            revisionId: input.revisionId ?? '',
            documentId: input.documentId ?? '',
            studentId,
            representativeId: input.representativeId ?? '',
            ...(input.teacherId ? { teacherId: input.teacherId } : {}),
            signedOn: input.signedOn ?? '',
            validFrom: dayStart(input.validFrom ?? ''),
            ...(marks.length ? { marks } : {}),
          };
          return command.run(body, (o) => registerContract(body, o), 'Документ внесён');
        }}
      >
        <ContractFields studentId={studentId} />
      </Act>
    </Section>
  );
}

function ContractFields({ studentId }: { studentId: string }) {
  const [kind, setKind] = useState<(typeof FAMILY_KINDS)[number]>('TEACHER_FAMILY');
  const [revisionId, setRevision] = useState('');
  const texts = useData('contract-revisions', (o) => listContractRevisions(o));
  const family = useData(`students/${studentId}/representatives`, (o) =>
    listStudentRepresentatives(studentId, o),
  );
  const subjects = useData(`pupil-subjects?${studentId}`, (o) =>
    listPupilSubjects({ studentId }, o),
  );
  const current = texts.data?.items.filter((x) => x.kind === kind && x.current) ?? [];
  const text = current.find((x) => x.id === revisionId) ?? current[0];
  const signers = family.data?.items.filter((x) => x.canSign) ?? [];
  const teachers = new Map(
    subjects.data?.items.flatMap((s) => s.teachers.map((t) => [t.teacherId, t.fullName] as const)),
  );
  return (
    <>
      <Select
        name="kind"
        label="Документ"
        value={kind}
        onChange={(e) => setKind(e.target.value as typeof kind)}
        options={FAMILY_KINDS.map((x) => [x, CONTRACT_KIND[x]!] as const)}
      />
      {texts.data && !current.length && (
        <Notice tone="yellow">
          Руководитель ещё не опубликовал текст этого документа. Внести его пока нельзя.
        </Notice>
      )}
      <Select
        name="revisionId"
        label="Редакция"
        required
        value={text?.id ?? ''}
        onChange={(e) => setRevision(e.target.value)}
        options={current.map((x) => [x.id, `${x.revision} ${LOCALE[x.locale]}`] as const)}
      />
      {family.data && !signers.length && (
        <Notice tone="yellow">Сначала подтвердите представителя во вкладке «Семья».</Notice>
      )}
      <Select
        name="representativeId"
        label="Кто подписал от семьи"
        required
        options={signers.map((x) => [x.representativeId, x.fullName] as const)}
      />
      {kind === 'TEACHER_FAMILY' && (
        <>
          {subjects.data && !teachers.size && (
            <Notice tone="yellow">Сначала назначьте преподавателя во вкладке «Предметы».</Notice>
          )}
          <Select name="teacherId" label="Преподаватель" required options={[...teachers]} />
        </>
      )}
      <div className="form-row">
        <Input name="signedOn" label="Подписан" type="date" max={today()} required />
        <Input name="validFrom" label="Действует с" type="date" defaultValue={today()} required />
      </div>
      {text?.marks.map((mark) => (
        <Check
          key={mark}
          name="mark"
          value={mark}
          label={mark}
          required={text.requiredMarks.includes(mark)}
        />
      ))}
      <FileInput
        key={kind}
        label="Скан или фото подписанного документа"
        kind={kind === 'DATA_CONSENT' ? 'CONSENT' : 'CONTRACT'}
        required
      />
    </>
  );
}
