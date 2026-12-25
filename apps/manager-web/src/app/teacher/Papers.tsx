import {
  getExecutorStatusDocumentUrl,
  type ExecutorStatusDto,
  type RequisitesDto,
} from '@online-school/api-contracts';
import type { ReactNode } from 'react';
import { fmtDate } from '../../shared/format';
import { Badge } from '../../shared/ui';
import { PAPER, label } from '../labels';
import { Facts, openFile } from '../parts';

function Paper({
  of,
  facts,
  children,
}: {
  of: ExecutorStatusDto | RequisitesDto;
  facts: [string, ReactNode][];
  children?: ReactNode;
}) {
  return (
    <article className="paper">
      <div className="line">
        <Badge tone={label(PAPER, of.state).tone}>{label(PAPER, of.state).text}</Badge>
        <span className="muted">
          отправлено {fmtDate(of.submittedAt)}, {of.submittedBy.fullName}
          {of.submittedBy.teacher ? '' : ' (сотрудник академии)'}
        </span>
      </div>
      <Facts
        of={[
          ...facts,
          ...(of.decisionReason ? [['Причина', of.decisionReason] as [string, ReactNode]] : []),
        ]}
      />
      {children}
    </article>
  );
}

export function ExecutorStatusView({
  of,
  teacherId,
  children,
}: {
  of: ExecutorStatusDto;
  /** Staff open the file through the card of the teacher. */
  teacherId?: string;
  children?: ReactNode;
}) {
  return (
    <Paper
      of={of}
      facts={[
        ['Форма', of.legalForm],
        ['Деятельность', of.activity],
        ['Номер регистрации', of.registrationNumber],
        ['Проверить снова', of.checkDueOn ? fmtDate(of.checkDueOn) : null],
      ]}
    >
      {of.overdue && <Badge tone="coral">Срок проверки прошёл</Badge>}
      {teacherId && of.hasDocument && (
        <button
          type="button"
          className="link"
          onClick={() => void openFile((o) => getExecutorStatusDocumentUrl(teacherId, of.id, o))}
        >
          Открыть документ
        </button>
      )}
      {children}
    </Paper>
  );
}

export function RequisitesView({ of, children }: { of: RequisitesDto; children?: ReactNode }) {
  return (
    <Paper
      of={of}
      facts={[
        ['Получатель', of.beneficiaryName],
        [
          'Счёт',
          <span key="a" className="num">
            {of.accountNumber}
          </span>,
        ],
        ['Банк', of.bankName],
      ]}
    >
      {children}
    </Paper>
  );
}
