import { Controller, Get, Header, Module, Param, Post, Req, Res } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiHeader,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  Authenticated,
  RequireMfa,
  RequireRole,
  RequireVerifiedMfa,
} from '../../core/rbac/decorators.js';
import { DatabaseService } from '../../core/database/database.module.js';
import { AuditService } from '../../core/audit/audit.service.js';
import { domainError, fail, unwrap } from '../../core/errors/domain-error.js';
import type { CriticalContext, HttpRequest, HttpResponse } from '../../core/http.js';
import { UUID } from '../../core/http.js';
import { CriticalCommand, CurrentTransaction } from '../../core/idempotency/idempotency.module.js';
import {
  ComponentStatusResponse,
  FileAccessResponse,
  OutboxReplayResponse,
  QueueHealthResponse,
} from './qa.dto.js';
import { readQueueHealth } from './queue-health.js';
import {
  loadAuditReplaySource,
  NOT_REPEATABLE_TOPICS,
  OUTBOX_AUDIT_REPLAY_TOPIC,
} from './outbox-replay.js';
import { ApiHealthController, WorkerHealthController } from './worker-health.controller.js';

@ApiTags('QA diagnostics')
@ApiCookieAuth('sessionCookie')
@Controller('api/v1/qa')
@Authenticated()
@RequireMfa()
@RequireRole('DIRECTOR', 'MANAGER', 'TEACHER', 'TECH_OPERATOR')
export class QaController {
  constructor(private readonly database: DatabaseService) {}

  @Get('components')
  @ApiOperation({
    operationId: 'getComponentStatus',
    summary: 'Read actual API/DB/worker liveness',
    description:
      'Requires an ordinary MFA staff/teacher session. Worker heartbeat is process liveness, not queue or release readiness.',
  })
  @ApiResponse({ status: 200, type: ComponentStatusResponse })
  async components(
    @Res({ passthrough: true }) res: HttpResponse,
  ): Promise<ComponentStatusResponse> {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const rows = await this.database.client.$queryRaw<
        {
          now: Date;
          migration: string | null;
          last_seen: Date | null;
          stopped: Date | null;
          live: boolean;
        }[]
      >`SELECT clock_timestamp() AS now, runtime_migration_version() AS migration,
        h.last_seen_at AS last_seen,h.stopped_at AS stopped,
        EXISTS(SELECT 1 FROM runtime_heartbeats WHERE component='worker' AND stopped_at IS NULL
          AND last_seen_at>clock_timestamp()-interval '30 seconds') AS live
        FROM (SELECT 1) singleton LEFT JOIN LATERAL
        (SELECT last_seen_at,stopped_at FROM runtime_heartbeats WHERE component='worker'
          ORDER BY last_seen_at DESC LIMIT 1) h ON true`;
      const row = rows[0]!;
      return {
        api: 'ok',
        db: 'ok',
        worker: row.live ? 'ok' : !row.last_seen ? 'unknown' : row.stopped ? 'stopped' : 'stale',
        workerLastSeenAt: row.last_seen?.toISOString() ?? null,
        migrationVersion: row.migration,
        checkedAt: row.now.toISOString(),
      };
    } catch {
      return {
        api: 'ok',
        db: 'unavailable',
        worker: 'unknown',
        workerLastSeenAt: null,
        migrationVersion: null,
        checkedAt: new Date().toISOString(),
      };
    }
  }

  @Get('queues')
  @RequireRole('DIRECTOR', 'TECH_OPERATOR')
  @RequireVerifiedMfa()
  @ApiOperation({
    operationId: 'getQueueHealth',
    summary: 'Inspect outbox lag, job leases and outstanding reconciliation',
    description:
      'Directors and technical operators with verified MFA. Includes aggregate counts and up to 20 failure references.',
  })
  @ApiResponse({ status: 200, type: QueueHealthResponse })
  @ApiResponse({ status: 401, description: 'Session required' })
  @ApiResponse({ status: 403, description: 'Privileged role and verified MFA required' })
  @ApiResponse({ status: 503, description: 'Queue snapshot unavailable' })
  async queues(@Res({ passthrough: true }) res: HttpResponse): Promise<QueueHealthResponse> {
    res.setHeader('Cache-Control', 'no-store');
    let snapshot: QueueHealthResponse | null;
    try {
      snapshot = await readQueueHealth(this.database.client);
    } catch {
      snapshot = null;
    }
    return snapshot ?? fail(domainError('QUEUE_HEALTH_UNAVAILABLE', 503));
  }

  @Post('outbox/:id/repeat')
  @Header('Cache-Control', 'no-store')
  @RequireRole('DIRECTOR', 'TECH_OPERATOR')
  @RequireVerifiedMfa()
  @CriticalCommand({
    type: 'ops.outbox.repeat',
    resourceType: 'OutboxEvent',
    resultIdField: 'eventId',
    topic: 'ops.outbox.repeat.v1',
    successStatus: 202,
    conflictOnPayloadMismatch: true,
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', format: 'uuid' },
  })
  @ApiHeader({ name: 'X-CSRF-Token', required: true })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOperation({
    operationId: 'repeatFailedJob',
    summary: 'Return a failed background job to the queue',
  })
  @ApiResponse({ status: 202, type: OutboxReplayResponse })
  @ApiResponse({ status: 400, description: 'Invalid event identifier or command headers' })
  @ApiResponse({ status: 401, description: 'Session required' })
  @ApiResponse({ status: 403, description: 'Privileged role, verified MFA and CSRF required' })
  @ApiResponse({ status: 404, description: 'Outbox event not found' })
  @ApiResponse({ status: 409, description: 'The job is not failed or has its own way back' })
  async repeatJob(
    @Param('id') id: string,
    @CurrentTransaction() ctx: CriticalContext,
  ): Promise<OutboxReplayResponse> {
    if (!UUID.test(id)) return fail(domainError('INVALID_OUTBOX_EVENT_ID', 400));
    await ctx.tx.$queryRaw`SELECT id FROM outbox_events WHERE id=${id}::uuid FOR UPDATE`;
    const event = await ctx.tx.outboxEvent.findUnique({ where: { id } });
    if (!event) return fail(domainError('OUTBOX_EVENT_NOT_FOUND', 404));
    if (event.status !== 'DEAD' || NOT_REPEATABLE_TOPICS.includes(event.topic))
      return fail(domainError('OUTBOX_REPLAY_INELIGIBLE', 409));
    const [clock] = await ctx.tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
    await ctx.tx.outboxEvent.update({
      where: { id },
      data: { status: 'PENDING', repeats: { increment: 1 }, next_attempt_at: clock!.now },
    });
    return { eventId: id, status: 'QUEUED' };
  }

  @Post('outbox/:id/replay')
  @Header('Cache-Control', 'no-store')
  @RequireRole('DIRECTOR', 'TECH_OPERATOR')
  @RequireVerifiedMfa()
  @CriticalCommand({
    type: 'ops.outbox.audit-replay',
    resourceType: 'OutboxEvent',
    resultIdField: 'eventId',
    topic: OUTBOX_AUDIT_REPLAY_TOPIC,
    successStatus: 202,
    conflictOnPayloadMismatch: true,
    errorCodeMap: { CONFLICT: 'OUTBOX_REPLAY_ALREADY_QUEUED' },
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', format: 'uuid' },
  })
  @ApiHeader({ name: 'X-CSRF-Token', required: true })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOperation({
    operationId: 'replayAuditOutboxEvent',
    summary: 'Queue recovery of a failed demo-switch acknowledgement',
  })
  @ApiResponse({ status: 202, type: OutboxReplayResponse })
  @ApiResponse({ status: 400, description: 'Invalid event identifier or command headers' })
  @ApiResponse({ status: 401, description: 'Session required' })
  @ApiResponse({ status: 403, description: 'Privileged role, verified MFA and CSRF required' })
  @ApiResponse({ status: 404, description: 'Outbox event not found' })
  @ApiResponse({ status: 409, description: 'Replay unavailable or already queued' })
  async replayOutbox(
    @Param('id') id: string,
    @CurrentTransaction() ctx: CriticalContext,
  ): Promise<OutboxReplayResponse> {
    if (!UUID.test(id)) return fail(domainError('INVALID_OUTBOX_EVENT_ID', 400));
    const lookup = await loadAuditReplaySource(ctx.tx, id);
    if (lookup.status === 'missing') return fail(domainError('OUTBOX_EVENT_NOT_FOUND', 404));
    if (lookup.status === 'ineligible') return fail(domainError('OUTBOX_REPLAY_INELIGIBLE', 409));
    const replay = await ctx.tx.outboxEvent.findFirst({
      where: {
        topic: OUTBOX_AUDIT_REPLAY_TOPIC,
        aggregate_id: lookup.source.id,
        status: { in: ['PENDING', 'DELIVERED'] },
      },
      select: { id: true },
    });
    if (replay) return fail(domainError('OUTBOX_REPLAY_ALREADY_QUEUED', 409));
    return { eventId: lookup.source.id, status: 'QUEUED' };
  }
}

@ApiTags('Files')
@ApiCookieAuth('sessionCookie')
@Controller('api/v1/files')
@Authenticated()
@RequireMfa()
export class FileAccessController {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  @Get(':id/access')
  @ApiOperation({
    operationId: 'checkFileAccess',
    summary: 'Check the current account file grant',
    description:
      'Read-only permission check. Revoked/expired/foreign/unverified objects return 403; no signed S3 URL is issued.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse({ status: 200, type: FileAccessResponse })
  @ApiResponse({ status: 403, description: 'No current file grant' })
  async check(
    @Param('id') id: string,
    @Req() req: HttpRequest,
    @Res({ passthrough: true }) res: HttpResponse,
  ): Promise<FileAccessResponse> {
    res.setHeader('Cache-Control', 'no-store');
    const actor = req.account!;
    const rows = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)
      ? await this.database.client.$queryRaw<{ can_download: boolean }[]>`
        SELECT p.can_download FROM file_permissions p JOIN s3_objects o ON o.id=p.s3_object_id
        WHERE o.id=${id}::uuid AND o.status='VERIFIED' AND p.subject_id=${actor.accountId}::uuid
          AND p.subject_type=${actor.kind}::"AccountKind" AND p.revoked_at IS NULL
          AND p.granted_at<=clock_timestamp() AND (p.expires_at IS NULL OR p.expires_at>clock_timestamp()) LIMIT 1`
      : [];
    if (!rows.length) {
      unwrap(
        await this.audit.denial({
          requestId: req.requestId!,
          actor,
          action: 'file.access-check',
          code: 'FILE_ACCESS_DENIED',
        }),
      );
      return fail(domainError('FILE_ACCESS_DENIED', 403));
    }
    return { objectId: id, accessible: true, canDownload: rows[0]!.can_download };
  }
}

@Module({
  controllers: [QaController, FileAccessController, ApiHealthController, WorkerHealthController],
})
export class QaModule {}
