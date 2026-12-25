import { Injectable } from '@nestjs/common';
import type { Prisma } from '@online-school/db';
import { ok } from '@online-school/shared';
import { domainError, fail, unwrap } from '../../core/errors/domain-error.js';
import type { AccountContext, CriticalContext } from '../../core/http.js';
import { TransactionService } from '../../core/transaction/transaction.service.js';
import { FinanceAccess } from '../finance/finance-access.service.js';
import { uuid } from '../identity/input.js';
import { NotificationOutboxPublisher } from '../notifications/notification-outbox.publisher.js';
import type { FailedMailDto, FailedMailListDto } from './mail.dto.js';

/** Letters that did not reach anybody: a person sees them and sends them again. */
@Injectable()
export class MailService {
  constructor(
    private readonly transactions: TransactionService,
    private readonly access: FinanceAccess,
    private readonly publisher: NotificationOutboxPublisher,
  ) {}

  /** A manager sees letters of the own pupils and leads, the director sees all of them. */
  private async scope(ctx: CriticalContext): Promise<Prisma.NotificationDispatchWhereInput> {
    const staff = await this.access.staff(ctx);
    if (ctx.actor.roles.includes('DIRECTOR')) return {};
    const own = { some: { manager_id: staff, ended_at: null } };
    return {
      OR: [{ student: { manager_assignments: own } }, { lead: { manager_assignments: own } }],
    };
  }

  failed(actor: AccountContext): Promise<FailedMailListDto> {
    return this.transactions
      .runReadOnly(async (tx) => {
        const scope = await this.scope({ actor, tx, requestId: '', operationId: '' });
        const rows = await tx.notificationDispatch.findMany({
          where: { AND: [{ channel: 'EMAIL', status: 'FAILED', retry: null }, scope] },
          include: {
            student: true,
            lead: true,
            account: { include: { teacher_profile: true, staff_profile: true } },
          },
          orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
          take: 100,
        });
        return ok({
          items: rows.map((row): FailedMailDto => ({
            id: row.id,
            recipientKind: row.student ? 'STUDENT' : row.lead ? 'LEAD' : 'STAFF',
            recipientName:
              row.student?.full_name ??
              row.lead?.full_name ??
              row.account?.teacher_profile?.full_name ??
              row.account?.staff_profile?.full_name ??
              '',
            email: row.student?.email ?? row.lead?.email ?? row.account?.login_id ?? null,
            subject: row.subject,
            reason: row.failure_reason as FailedMailDto['reason'],
            createdAt: row.created_at.toISOString(),
          })),
        });
      })
      .then(unwrap);
  }

  async repeat(ctx: CriticalContext, rawId: string) {
    const id = uuid(rawId);
    const visible = await ctx.tx.notificationDispatch.findFirst({
      where: { AND: [{ id }, await this.scope(ctx)] },
      select: { id: true },
    });
    if (!visible) return fail(domainError('NOT_FOUND', 404));
    return {
      id: await this.publisher.retryMail(ctx.tx, id, {
        operationId: ctx.operationId,
        requestId: ctx.requestId,
        actorId: ctx.actor.accountId,
      }),
    };
  }
}
