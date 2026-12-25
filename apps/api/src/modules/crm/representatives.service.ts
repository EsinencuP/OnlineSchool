import { Injectable } from '@nestjs/common';
import type { Prisma } from '@online-school/db';
import { ok } from '@online-school/shared';
import { domainError, fail, unwrap } from '../../core/errors/domain-error.js';
import type { AccountContext, CriticalContext } from '../../core/http.js';
import { PolicyService } from '../../core/policy/policy.service.js';
import { TransactionService } from '../../core/transaction/transaction.service.js';
import { FinanceAccess } from '../finance/finance-access.service.js';
import { at } from '../finance/finance-common.js';
import { string, uuid } from '../identity/input.js';
import { LEGAL_ROLES } from './representatives.dto.js';
import type { RevokeRepresentativeDto, VerifyRepresentativeDto } from './representatives.dto.js';

const include = {
  representative: true,
  verified_by: { select: { full_name: true } },
} satisfies Prisma.StudentRepresentativeLinkInclude;
type Link = Prisma.StudentRepresentativeLinkGetPayload<{ include: typeof include }>;
const activeAt = (now: Date) => ({
  valid_from: { lte: now },
  OR: [{ valid_to: null }, { valid_to: { gt: now } }],
});

@Injectable()
export class RepresentativesService {
  constructor(
    private readonly transactions: TransactionService,
    private readonly policy: PolicyService,
    private readonly access: FinanceAccess,
  ) {}

  /** Another manager's pupil looks like a missing one. */
  private async pupil(ctx: CriticalContext, rawId: string) {
    const staffId = await this.access.staff(ctx);
    const studentId = uuid(rawId);
    if (!(await this.policy.canAccessStudent(ctx.actor, studentId, ctx.tx)).ok)
      return fail(domainError('NOT_FOUND', 404));
    return { staffId, studentId };
  }

  private async view(tx: Prisma.TransactionClient, rows: Link[], now: Date) {
    const open = await tx.contract.groupBy({
      by: ['student_id', 'representative_id'],
      where: {
        ended_at: null,
        student_id: { in: rows.map((row) => row.student_id) },
        representative_id: { in: rows.map((row) => row.representative_id) },
      },
      _count: true,
    });
    return rows.map((row) => ({
      id: row.id,
      representativeId: row.representative_id,
      fullName: row.representative.full_name,
      phone: row.representative.phone,
      email: row.representative.email,
      role: row.role,
      verification: row.verification_status,
      canSign:
        row.verification_status === 'VERIFIED' &&
        (LEGAL_ROLES as readonly string[]).includes(row.role) &&
        row.valid_from <= now &&
        (!row.valid_to || row.valid_to > now),
      basis: row.basis,
      verifiedAt: row.verified_at?.toISOString() ?? null,
      verifiedBy: row.verified_by?.full_name ?? null,
      validFrom: row.valid_from.toISOString(),
      validTo: row.valid_to?.toISOString() ?? null,
      openContracts:
        open.find(
          (x) => x.student_id === row.student_id && x.representative_id === row.representative_id,
        )?._count ?? 0,
    }));
  }

  async list(actor: AccountContext, rawStudentId: string) {
    return unwrap(
      await this.transactions.runReadOnly(async (tx) => {
        const { studentId } = await this.pupil(
          { actor, tx, requestId: '', operationId: '' },
          rawStudentId,
        );
        const rows = await tx.studentRepresentativeLink.findMany({
          where: { student_id: studentId },
          include,
          orderBy: [{ valid_from: 'desc' }, { id: 'desc' }],
        });
        return ok({ items: await this.view(tx, rows, await at(tx)) });
      }),
    );
  }

  async verify(ctx: CriticalContext, rawStudentId: string, dto: VerifyRepresentativeDto) {
    const { staffId, studentId } = await this.pupil(ctx, rawStudentId);
    const { tx } = ctx;
    const known = dto.representativeId?.toLowerCase();
    if (known ? Boolean(dto.fullName || dto.phone || dto.email) : !dto.fullName)
      return fail(domainError('INVALID_INPUT', 422));
    const basis = string(dto.basis, 5, 300);
    await this.lock(tx, studentId);
    const now = await at(tx);
    // After a revocation a manager could bring the same person back as a new adult or through a
    // sibling, so every later check for this pupil belongs to the director.
    if (
      !ctx.actor.roles.includes('DIRECTOR') &&
      (await tx.studentRepresentativeLink.findFirst({
        where: { student_id: studentId, verification_status: { in: ['REVOKED', 'DISPUTED'] } },
        select: { id: true },
      }))
    )
      return fail(domainError('REPRESENTATIVE_REVOKED', 409));
    if (known) {
      const links = await tx.studentRepresentativeLink.findMany({
        where: {
          representative_id: known,
          representative: { archived_at: null },
          ...(ctx.actor.roles.includes('DIRECTOR')
            ? {}
            : {
                OR: [
                  { student_id: studentId },
                  {
                    ...activeAt(now),
                    student: {
                      manager_assignments: { some: { manager_id: staffId, ended_at: null } },
                    },
                  },
                ],
              }),
        },
      });
      if (!links.length) return fail(domainError('REPRESENTATIVE_NOT_FOUND', 404));
      const own = links.filter((x) => x.student_id === studentId);
      if (
        own.some((x) => x.verification_status === 'VERIFIED' && (!x.valid_to || x.valid_to > now))
      )
        return fail(domainError('REPRESENTATIVE_ALREADY_VERIFIED', 409));
      await tx.studentRepresentativeLink.updateMany({
        where: {
          student_id: studentId,
          representative_id: known,
          verification_status: 'PENDING',
          valid_from: { lt: now },
          valid_to: null,
        },
        data: { valid_to: now },
      });
    }
    const representativeId =
      known ??
      (
        await tx.representative.create({
          data: {
            full_name: string(dto.fullName, 2, 200),
            phone: dto.phone?.trim() ?? null,
            email: dto.email?.trim().toLowerCase() ?? null,
          },
        })
      ).id;
    const link = await tx.studentRepresentativeLink.create({
      data: {
        student_id: studentId,
        representative_id: representativeId,
        role: dto.role,
        basis,
        verification_status: 'VERIFIED',
        verified_at: now,
        verified_by_staff_id: staffId,
        valid_from: now,
      },
      include,
    });
    await this.record(tx, link.id, 'VERIFIED', basis, staffId, now);
    return (await this.view(tx, [link], now))[0];
  }

  /** The contracts of this adult stay open: the director ends them one by one. */
  async revoke(
    ctx: CriticalContext,
    rawStudentId: string,
    rawLinkId: string,
    dto: RevokeRepresentativeDto,
  ) {
    const staffId = await this.access.staff(ctx, true);
    const { tx } = ctx;
    const id = uuid(rawLinkId);
    const studentId = uuid(rawStudentId);
    await this.lock(tx, studentId);
    await tx.$queryRaw`SELECT id FROM student_representative_links WHERE id=${id}::uuid FOR UPDATE`;
    const row = await tx.studentRepresentativeLink.findFirst({
      where: { id, student_id: studentId },
    });
    if (!row) return fail(domainError('REPRESENTATIVE_NOT_FOUND', 404));
    const now = await at(tx);
    if (row.verification_status !== 'VERIFIED' || (row.valid_to && row.valid_to <= now))
      return fail(domainError('REPRESENTATIVE_NOT_VERIFIED', 409));
    const link = await tx.studentRepresentativeLink.update({
      where: { id },
      data: { verification_status: 'REVOKED', valid_to: now },
      include,
    });
    await this.record(tx, id, 'REVOKED', string(dto.reason, 5, 300), staffId, now);
    return (await this.view(tx, [link], now))[0];
  }

  /** Checking and revoking the adults of one pupil never run at the same time. */
  private async lock(tx: Prisma.TransactionClient, studentId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`representatives:${studentId}`},0))`;
  }

  private async record(
    tx: Prisma.TransactionClient,
    linkId: string,
    result: 'VERIFIED' | 'REVOKED',
    basis: string,
    staffId: string,
    now: Date,
  ) {
    await tx.relationshipVerification.create({
      data: { link_id: linkId, result, basis, verified_by_staff_id: staffId, verified_at: now },
    });
  }
}
