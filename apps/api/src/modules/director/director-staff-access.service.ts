import { Injectable } from '@nestjs/common';
import { Prisma } from '@online-school/db';
import { ok } from '@online-school/shared';
import { AppException, domainError, fail, unwrap } from '../../core/errors/domain-error.js';
import type { CriticalContext } from '../../core/http.js';
import { TransactionService } from '../../core/transaction/transaction.service.js';
import { FinanceAccess } from '../finance/finance-access.service.js';
import { at } from '../finance/finance-common.js';
import { IdentityService } from '../identity/identity.service.js';
import { InvitationsService } from '../identity/invitations.service.js';
import { email, string, uuid } from '../identity/input.js';
import { STAFF_KINDS } from './dto/director-staff.dto.js';
import type { StaffKind } from './dto/director-staff.dto.js';
import type {
  InviteStaffDto,
  ReinviteStaffDto,
  StaffAccessDto,
  StartTeacherDto,
} from './dto/director-staff-access.dto.js';

type Tx = Prisma.TransactionClient;
const ZONE = 'Europe/Chisinau';
const schoolDay = new Intl.DateTimeFormat('sv-SE', { timeZone: ZONE });
const accountInclude = {
  role_assignments: { where: { valid_to: null }, include: { role: { select: { code: true } } } },
  webauthn_credentials: { select: { revoked_at: true } },
  staff_invitations: { orderBy: { created_at: 'desc' } },
  sessions: { orderBy: { last_seen_at: { sort: 'desc', nulls: 'last' } }, take: 1 },
} satisfies Prisma.AuthAccountInclude;

/** Connects a manager or a teacher without a developer. Directors are never invited here. */
@Injectable()
export class DirectorStaffAccessService {
  constructor(
    private readonly transactions: TransactionService,
    private readonly access: FinanceAccess,
    private readonly identity: IdentityService,
    private readonly invitations: InvitationsService,
  ) {}

  private async person(tx: Tx, rawKind: string, rawId: string) {
    const kind = STAFF_KINDS.find((x) => x === rawKind);
    if (!kind) return fail(domainError('STAFF_NOT_FOUND', 404));
    const where = { id: uuid(rawId) };
    const profile =
      kind === 'MANAGER'
        ? await tx.staffAccount.findUnique({ where })
        : await tx.teacherAccount.findUnique({ where });
    if (!profile) return fail(domainError('STAFF_NOT_FOUND', 404));
    const account = await tx.authAccount.findUniqueOrThrow({
      where: { id: profile.account_id },
      include: accountInclude,
    });
    const roles = account.role_assignments.map((x) => x.role.code);
    if (roles.length !== 1 || roles[0] !== kind) return fail(domainError('STAFF_NOT_FOUND', 404));
    return { kind, profile, account };
  }

  private canInvite({ profile, account }: Awaited<ReturnType<typeof this.person>>) {
    // A person who joined by invitation but never had a passkey has not seen any business data.
    // Anybody else who lost access goes through the recovery with checked evidence.
    return (
      !profile.deactivated_at &&
      !account.disabled_at &&
      !account.webauthn_credentials.length &&
      (!account.password_hash || account.staff_invitations.some((x) => x.accepted_at))
    );
  }

  private async freeEmail(tx: Tx, value: string) {
    const login = email(value);
    if (await tx.authAccount.findUnique({ where: { login_id: login }, select: { id: true } }))
      return fail(domainError('EMAIL_ALREADY_USED', 409));
    return login;
  }

  private taken(error: unknown) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
      return fail(domainError('EMAIL_ALREADY_USED', 409));
    return Promise.reject(error instanceof AppException ? error : (error as Error));
  }

  async invite(ctx: CriticalContext, dto: InviteStaffDto) {
    const director = await this.access.staff(ctx, true);
    const { tx } = ctx;
    const login = await this.freeEmail(tx, dto.email);
    const role = await tx.role.findUnique({ where: { code: dto.kind } });
    if (!role) return fail(domainError('IDENTITY_CONFIGURATION_INVALID', 503));
    const account = await tx.authAccount
      .create({ data: { kind: dto.kind === 'MANAGER' ? 'STAFF' : 'TEACHER', login_id: login } })
      .catch((error: unknown) => this.taken(error));
    const data = {
      account_id: account.id,
      full_name: string(dto.fullName, 2, 200),
      phone: dto.phone?.trim() ?? null,
      email: login,
    };
    const profile =
      dto.kind === 'MANAGER'
        ? await tx.staffAccount.create({ data })
        : await tx.teacherAccount.create({ data: { ...data, admission_required: true } });
    if (dto.candidateId) await this.link(tx, dto, profile.id);
    await tx.roleAssignment.create({
      data: {
        account_id: account.id,
        role_id: role.id,
        assigned_by_staff_id: director,
        valid_from: await at(tx),
      },
    });
    return {
      id: profile.id,
      kind: dto.kind,
      email: login,
      ...(await this.invitations.issue(tx, account.id, director)),
    };
  }

  private async link(tx: Tx, dto: InviteStaffDto, teacherId: string) {
    const linked = await tx.teacherCandidate.updateMany({
      where: { id: dto.candidateId!, decision: 'ACCEPTED', teacher_id: null },
      data: { teacher_id: teacherId },
    });
    if (dto.kind !== 'TEACHER' || !linked.count)
      return fail(domainError('CANDIDATE_NOT_ACCEPTED', 409));
  }

  /** The previous invitation stops working at once. */
  async reinvite(ctx: CriticalContext, rawKind: string, rawId: string, dto: ReinviteStaffDto) {
    const director = await this.access.staff(ctx, true);
    const { tx } = ctx;
    const found = await this.person(tx, rawKind, rawId);
    await tx.$queryRaw`SELECT id FROM auth_accounts WHERE id=${found.account.id}::uuid FOR UPDATE`;
    const person = await this.person(tx, rawKind, rawId);
    const { kind, profile, account } = person;
    if (profile.deactivated_at || account.disabled_at)
      return fail(domainError('STAFF_ALREADY_INACTIVE', 409));
    if (!this.canInvite(person)) return fail(domainError('STAFF_ALREADY_JOINED', 409));
    let login = account.login_id;
    if (dto.email && email(dto.email) !== login) {
      if (account.password_hash) return fail(domainError('STAFF_ALREADY_JOINED', 409));
      login = await this.freeEmail(tx, dto.email);
      await tx.authAccount
        .update({ where: { id: account.id }, data: { login_id: login } })
        .catch((error: unknown) => this.taken(error));
      const change = { where: { id: profile.id }, data: { email: login } };
      await (kind === 'MANAGER'
        ? tx.staffAccount.update(change)
        : tx.teacherAccount.update(change));
    }
    if (account.password_hash) {
      await this.identity.revoke(tx, account.id, ctx.actor.accountId, 'INVITED_AGAIN', true);
      await tx.authAccount.update({ where: { id: account.id }, data: { password_hash: null } });
    }
    return {
      id: profile.id,
      kind,
      email: login,
      ...(await this.invitations.issue(tx, account.id, director)),
    };
  }

  async view(rawKind: string, rawId: string): Promise<StaffAccessDto> {
    return unwrap(
      await this.transactions.runReadOnly(async (tx) => {
        const person = await this.person(tx, rawKind, rawId);
        const { kind, profile, account } = person;
        const now = await at(tx);
        const open = account.staff_invitations.find(
          (x) => !x.accepted_at && !x.revoked_at && x.expires_at > now,
        );
        const engagement =
          kind === 'TEACHER'
            ? await tx.teacherEngagement.findFirst({
                where: { teacher_id: profile.id, ends_at: null },
              })
            : null;
        const joined = account.staff_invitations.find((x) => x.accepted_at)?.accepted_at;
        return ok({
          id: profile.id,
          kind,
          email: account.login_id,
          state:
            profile.deactivated_at || account.disabled_at
              ? ('CLOSED' as const)
              : !account.password_hash
                ? open
                  ? ('INVITED' as const)
                  : ('INVITATION_NEEDED' as const)
                : account.webauthn_credentials.some((x) => !x.revoked_at)
                  ? ('READY' as const)
                  : ('SECOND_FACTOR_NEEDED' as const),
          canInvite: this.canInvite(person),
          invitationExpiresAt: open?.expires_at.toISOString() ?? null,
          joinedAt: account.password_hash ? (joined?.toISOString() ?? null) : null,
          lastSeenAt: account.sessions[0]?.last_seen_at?.toISOString() ?? null,
          startsOn: engagement ? schoolDay.format(engagement.starts_at) : null,
        });
      }),
    );
  }

  /** Kept as evidence: the day cannot be rewritten later. */
  async start(ctx: CriticalContext, rawId: string, dto: StartTeacherDto) {
    const director = await this.access.staff(ctx, true);
    const { tx } = ctx;
    const { kind, profile } = await this.person(tx, 'TEACHER' satisfies StaffKind, rawId);
    if (kind !== 'TEACHER' || profile.deactivated_at)
      return fail(domainError('STAFF_ALREADY_INACTIVE', 409));
    const now = await at(tx);
    const day = new Date(`${dto.startsOn}T00:00:00Z`);
    if (
      Number.isNaN(+day) ||
      day.toISOString().slice(0, 10) !== dto.startsOn ||
      Math.abs(+day - +now) > (day > now ? 90 : 3653) * 86_400_000
    )
      return fail(domainError('START_DATE_INVALID', 422));
    const [local] = await tx.$queryRaw<{ starts_at: Date }[]>`
      SELECT ${dto.startsOn}::date::timestamp AT TIME ZONE ${ZONE} AS starts_at`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`engagement:${profile.id}`},0))`;
    const existing = await tx.teacherEngagement.findFirst({
      where: {
        teacher_id: profile.id,
        OR: [{ ends_at: null }, { ends_at: { gt: local!.starts_at } }],
      },
    });
    if (existing) return fail(domainError('TEACHER_ALREADY_STARTED', 409));
    const row = await tx.teacherEngagement.create({
      data: {
        teacher_id: profile.id,
        starts_at: local!.starts_at,
        basis: string(dto.basis, 5, 300),
        recorded_by_id: director,
        source_operation_id: ctx.operationId,
      },
    });
    return { id: row.id, teacherId: profile.id, startsOn: dto.startsOn };
  }
}
