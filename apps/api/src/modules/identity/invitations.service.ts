import { Injectable } from '@nestjs/common';
import type { Prisma } from '@online-school/db';
import type { Result } from '@online-school/shared';
import type { DomainError } from '../../core/errors/domain-error.js';
import { domainError, fail, unwrap } from '../../core/errors/domain-error.js';
import type { HttpRequest } from '../../core/http.js';
import { randomToken, SessionStore, tokenHash } from '../../core/session/session.store.js';
import { IdentityService, now } from './identity.service.js';
import type { IdentityOutcome } from './identity.service.js';
import type { AcceptInvitationDto } from './invitations.dto.js';
import { email } from './input.js';
import { Passwords } from './passwords.js';

type Tx = Prisma.TransactionClient;
const TTL_MS = 72 * 60 * 60 * 1000;

@Injectable()
export class InvitationsService {
  constructor(
    private readonly identity: IdentityService,
    private readonly passwords: Passwords,
    private readonly sessions: SessionStore,
  ) {}

  /** The token leaves the server once; the database keeps only its hash. */
  async issue(tx: Tx, accountId: string, createdById: string) {
    const at = await now(tx);
    await this.withdraw(tx, accountId, at);
    const token = randomToken();
    const row = await tx.staffInvitation.create({
      data: {
        account_id: accountId,
        token_hash: tokenHash(token),
        created_by_id: createdById,
        created_at: at,
        expires_at: new Date(+at + TTL_MS),
      },
    });
    return { invitationId: row.id, token, expiresAt: row.expires_at.toISOString() };
  }

  async withdraw(tx: Tx, accountId: string, at: Date) {
    await tx.staffInvitation.updateMany({
      where: { account_id: accountId, accepted_at: null, revoked_at: null },
      data: { revoked_at: at },
    });
  }

  /** Sets the first password. Business data stays closed until a passkey is registered. */
  accept(
    req: HttpRequest,
    dto: AcceptInvitationDto,
  ): Promise<Result<IdentityOutcome, DomainError>> {
    const login = email(dto.email);
    const hash = tokenHash(dto.token);
    // One answer for a wrong, late, used or withdrawn invitation and for a wrong address.
    const invalid = () => fail(domainError('INVITATION_INVALID', 400));
    return this.identity.execute(
      req,
      'auth.invitation.accept',
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM staff_invitations WHERE token_hash=${hash} FOR UPDATE`;
        const invitation = await tx.staffInvitation.findUnique({
          where: { token_hash: hash },
          include: {
            account: {
              include: {
                staff_profile: { select: { deactivated_at: true } },
                teacher_profile: { select: { deactivated_at: true } },
              },
            },
          },
        });
        const at = await now(tx);
        if (
          !invitation ||
          invitation.accepted_at ||
          invitation.revoked_at ||
          invitation.expires_at <= at
        )
          return invalid();
        const { account } = invitation;
        const profile = account.staff_profile ?? account.teacher_profile;
        if (
          account.login_id !== login ||
          account.password_hash ||
          account.disabled_at ||
          !profile ||
          profile.deactivated_at
        )
          return invalid();
        const subject = await this.identity.account(tx, account.id);
        await tx.authAccount.update({
          where: { id: account.id },
          data: { password_hash: unwrap(await this.passwords.hash(dto.password)) },
        });
        await tx.staffInvitation.update({
          where: { id: invitation.id },
          data: { accepted_at: at },
        });
        const issued = await this.sessions.issue(tx, account.id, null, false, req);
        return {
          actorId: account.id,
          resourceType: 'Session',
          resourceId: issued.sessionId,
          issued,
          body: await this.identity.sessionBody(tx, subject, issued, false),
        };
      },
      login,
    );
  }
}
