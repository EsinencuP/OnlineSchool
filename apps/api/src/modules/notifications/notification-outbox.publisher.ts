import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@online-school/db';
import type { NotificationChannel } from '@online-school/db';
import { err, ok } from '@online-school/shared';
import type { Result } from '@online-school/shared';
import { AppException, domainError, fail, unwrap } from '../../core/errors/domain-error.js';
import type { DomainError } from '../../core/errors/domain-error.js';
import { databaseError } from '../../core/errors/database-error.js';
import { at } from '../finance/finance-common.js';
import { renderNotification, validateNotificationLinks } from './templates.js';
import type { ManagerTemplateCode } from './templates.js';
export interface SystemNotificationEvent {
  studentId: string;
  templateCode: Exclude<ManagerTemplateCode, 'MANUAL_MESSAGE'>;
  variables: Record<string, string>;
  dedupeKey: string;
}
export type NotificationIntent = Omit<SystemNotificationEvent, 'templateCode'> & {
  templateCode: ManagerTemplateCode;
  channel?: NotificationChannel;
  managerId?: string;
  subject?: string;
  sourceKey?: string;
  operationId?: string;
  actorId?: string;
  requestId?: string;
  /** Time of the business fact; the database accepts some notices only with exactly this time. */
  occurredAt?: Date;
};
const MAIL_ADDRESS = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const same = (a: unknown, b: Record<string, string>) =>
  !!a &&
  typeof a === 'object' &&
  !Array.isArray(a) &&
  JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
@Injectable()
export class NotificationOutboxPublisher {
  async enqueueContact(
    tx: Prisma.TransactionClient,
    event: {
      leadId: string;
      lessonId: string;
      operationId: string;
      requestId: string;
      actorId: string;
    },
  ): Promise<Result<void, DomainError>> {
    try {
      const lead = await tx.lead.findUnique({
        where: { id: event.leadId },
        include: { trial_lesson: true },
      });
      if (!lead || lead.trial_lesson_id !== event.lessonId || !lead.trial_lesson)
        return err(domainError('LEAD_NOT_FOUND', 404));
      const key = `trial-contact:${event.leadId}:${event.lessonId}:${lead.trial_lesson.version}`;
      const previous = await tx.notificationDispatch.findUnique({ where: { dedupe_key: key } });
      if (previous)
        return previous.lead_id === event.leadId && previous.channel === 'EMAIL'
          ? ok(undefined)
          : err(domainError('NOTIFICATION_DEDUPE_CONFLICT', 409));
      const variables = {
          lessonId: event.lessonId,
          startsAt: lead.trial_lesson.scheduled_at.toISOString(),
        },
        content = unwrap(renderNotification('TRIAL_SCHEDULED', variables, 'ru'));
      const hasEmail = !!lead.email && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(lead.email),
        id = randomUUID(),
        auditId = randomUUID();
      await tx.notificationDispatch.create({
        data: {
          id,
          lead_id: lead.id,
          channel: 'EMAIL',
          template_code: 'TRIAL_SCHEDULED',
          variables,
          dedupe_key: key,
          recipient_email: hasEmail ? lead.email : null,
          subject: content.title,
          body: content.body,
          ...(hasEmail ? {} : { status: 'FAILED', failure_reason: 'NO_DELIVERY_CHANNEL' }),
        },
      });
      await tx.auditEvent.create({
        data: {
          id: auditId,
          actor_kind: 'ACCOUNT',
          actor_id: event.actorId,
          action: 'NOTIFICATION_QUEUED',
          resource_type: 'NotificationDispatch',
          resource_id: id,
          result: 'SUCCESS',
          request_id: event.requestId,
          source_operation_id: event.operationId,
          event_key: `notification-queued:${id}`,
          metadata: {
            recipient: 'CONTACT',
            leadId: lead.id,
            channel: 'EMAIL',
            templateCode: 'TRIAL_SCHEDULED',
          },
        },
      });
      await tx.outboxEvent.create({
        data: {
          topic: 'notification.deliver.v1',
          aggregate_type: 'NotificationDispatch',
          aggregate_id: id,
          audit_event_id: auditId,
          source_operation_id: event.operationId,
          event_key: `notification-deliver:${id}`,
          payload: { schemaVersion: 1, notificationId: id },
        },
      });
      return ok(undefined);
    } catch (e: unknown) {
      return err(e instanceof AppException ? e.domain : databaseError(e));
    }
  }
  /** A letter to somebody who works here. The address is the login of the account. */
  async enqueueAccount(
    tx: Prisma.TransactionClient,
    event: {
      accountId: string;
      templateCode: 'REQUISITES_CHANGED' | 'BACKGROUND_JOB_FAILED';
      variables: Record<string, string>;
      dedupeKey: string;
      operationId: string;
      /** Absent when the platform itself writes. */
      requestId?: string;
      actorId?: string;
    },
  ): Promise<void> {
    if (await tx.notificationDispatch.findUnique({ where: { dedupe_key: event.dedupeKey } }))
      return;
    const account = await tx.authAccount.findUniqueOrThrow({ where: { id: event.accountId } });
    const content = unwrap(renderNotification(event.templateCode, event.variables, 'ru'));
    await this.mail(tx, event, {
      account_id: account.id,
      template_code: event.templateCode,
      variables: event.variables,
      dedupe_key: event.dedupeKey,
      recipient_email: MAIL_ADDRESS.test(account.login_id) ? account.login_id : null,
      subject: content.title,
      body: content.body,
    });
  }

  /** Sends the text of a failed letter once more, to the address that is known now. */
  async retryMail(
    tx: Prisma.TransactionClient,
    id: string,
    by: { operationId: string; requestId: string; actorId: string },
  ): Promise<string> {
    const failed = await tx.notificationDispatch.findUniqueOrThrow({
      where: { id },
      include: { student: true, lead: true, account: true, retry: true },
    });
    if (failed.status !== 'FAILED' || failed.channel !== 'EMAIL')
      return fail(domainError('MAIL_NOT_FAILED', 409));
    if (failed.retry) return fail(domainError('MAIL_ALREADY_REPEATED', 409));
    const address = failed.student?.email ?? failed.lead?.email ?? failed.account?.login_id;
    if (!address || !MAIL_ADDRESS.test(address))
      return fail(domainError('NO_DELIVERY_CHANNEL', 422));
    return this.mail(tx, by, {
      student_id: failed.student_id,
      lead_id: failed.lead_id,
      account_id: failed.account_id,
      manager_id: failed.manager_id,
      template_code: failed.template_code,
      locale: failed.locale,
      variables: failed.variables as Prisma.InputJsonObject,
      dedupe_key: `retry:${failed.id}`,
      retry_of_id: failed.id,
      recipient_email: address,
      subject: failed.subject,
      body: failed.body,
    });
  }

  private async mail(
    tx: Prisma.TransactionClient,
    by: { operationId: string; requestId?: string; actorId?: string },
    data: Omit<Prisma.NotificationDispatchUncheckedCreateInput, 'id' | 'channel' | 'status'>,
  ): Promise<string> {
    const id = randomUUID();
    const auditId = randomUUID();
    await tx.notificationDispatch.create({
      data: {
        ...data,
        id,
        channel: 'EMAIL',
        ...(data.recipient_email
          ? {}
          : { status: 'FAILED', failure_reason: 'NO_DELIVERY_CHANNEL' }),
      },
    });
    await tx.auditEvent.create({
      data: {
        id: auditId,
        actor_kind: by.actorId ? 'ACCOUNT' : 'SYSTEM',
        ...(by.actorId ? { actor_id: by.actorId } : { system_actor_ref: 'notifications' }),
        action: 'NOTIFICATION_QUEUED',
        resource_type: 'NotificationDispatch',
        resource_id: id,
        result: 'SUCCESS',
        request_id: by.requestId ?? randomUUID(),
        source_operation_id: by.operationId,
        event_key: `notification-queued:${id}`,
        metadata: { channel: 'EMAIL', templateCode: data.template_code },
      },
    });
    if (data.recipient_email)
      await tx.outboxEvent.create({
        data: {
          topic: 'notification.deliver.v1',
          aggregate_type: 'NotificationDispatch',
          aggregate_id: id,
          audit_event_id: auditId,
          source_operation_id: by.operationId,
          event_key: `notification-deliver:${id}`,
          payload: { schemaVersion: 1, notificationId: id },
        },
      });
    return id;
  }
  async enqueue(
    tx: Prisma.TransactionClient,
    event: NotificationIntent,
  ): Promise<Result<void, DomainError>> {
    try {
      if (!event.dedupeKey || event.dedupeKey.length > 250)
        return err(domainError('TEMPLATE_VARIABLES_INVALID', 422));
      const student = await tx.student.findUnique({ where: { id: event.studentId } });
      if (!student || student.archived_at) return err(domainError('STUDENT_NOT_FOUND', 404));
      const content = unwrap(
        renderNotification(event.templateCode, event.variables, student.notification_locale),
      );
      const previous = await tx.notificationDispatch.findUnique({
        where: { dedupe_key: event.dedupeKey },
      });
      if (previous)
        return previous.student_id === event.studentId &&
          previous.template_code === event.templateCode &&
          same(previous.variables, event.variables) &&
          (!event.channel || previous.channel === event.channel) &&
          (!event.subject || previous.subject === event.subject)
          ? ok(undefined)
          : err(domainError('NOTIFICATION_DEDUPE_CONFLICT', 409));
      if (event.templateCode === 'MANUAL_MESSAGE') {
        if (!event.managerId) return err(domainError('INVALID_INPUT', 422));
        unwrap(validateNotificationLinks(content.body + ' ' + (event.subject ?? '')));
        const raw = process.env.MANUAL_NOTIFICATIONS_PER_HOUR ?? '10';
        if (!/^[1-9]\d*$/.test(raw) || Number(raw) > 1000)
          return err(domainError('NOTIFICATION_CONFIGURATION_INVALID', 503));
        await tx.$queryRaw`SELECT true AS locked FROM pg_advisory_xact_lock(hashtextextended(${`manual-notification:${event.managerId}:${event.studentId}`},0))`;
        const time = await at(tx),
          count = await tx.notificationDispatch.count({
            where: {
              manager_id: event.managerId,
              student_id: event.studentId,
              template_code: 'MANUAL_MESSAGE',
              created_at: { gt: new Date(+time - 3600000) },
            },
          });
        if (count >= Number(raw)) return err(domainError('NOTIFICATION_RATE_LIMITED', 429));
      }
      const profile = await tx.studentAccount.findFirst({
        where: {
          student_id: event.studentId,
          deactivated_at: null,
          account: { disabled_at: null },
        },
        select: { id: true },
      });
      const channel = event.channel ?? (profile ? 'IN_APP' : 'EMAIL');
      const hasEmail =
        typeof student.email === 'string' && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(student.email);
      const missingChannel =
        (channel === 'IN_APP' && !profile) || (channel === 'EMAIL' && !hasEmail);
      if (missingChannel && event.templateCode === 'MANUAL_MESSAGE')
        return err(domainError('NO_DELIVERY_CHANNEL', 422));
      const now = await at(tx),
        id = randomUUID(),
        operationId = event.operationId ?? randomUUID(),
        auditId = randomUUID();
      let sourceId: string | null = null;
      if (channel === 'IN_APP' && !missingChannel) {
        const sourceKey = event.sourceKey ?? event.dedupeKey;
        await tx.studentNotificationSource.createMany({
          skipDuplicates: true,
          data: [
            {
              id,
              student_id: event.studentId,
              type: event.templateCode,
              event_key: sourceKey,
              payload: event.variables,
              occurred_at: event.occurredAt ?? now,
            },
          ],
        });
        const source = await tx.studentNotificationSource.findUnique({
          where: { event_key: sourceKey },
        });
        if (
          !source ||
          source.student_id !== event.studentId ||
          source.type !== event.templateCode ||
          !same(source.payload, event.variables)
        )
          return err(domainError('INVALID_NOTIFICATION_SOURCE', 409));
        sourceId = source.id;
      }
      const row = await tx.notificationDispatch.create({
        data: {
          id,
          student_id: event.studentId,
          manager_id: event.managerId ?? null,
          channel,
          template_code: event.templateCode,
          locale: content.locale,
          variables: event.variables,
          dedupe_key: event.dedupeKey,
          recipient_email: channel === 'EMAIL' && hasEmail ? student.email : null,
          subject: event.subject ?? content.title,
          body: content.body,
          source_id: sourceId,
          created_at: now,
          ...(missingChannel ? { status: 'FAILED', failure_reason: 'NO_DELIVERY_CHANNEL' } : {}),
        },
      });
      await tx.auditEvent.create({
        data: {
          id: auditId,
          ...(event.actorId
            ? { actor_kind: 'ACCOUNT', actor_id: event.actorId }
            : { actor_kind: 'SYSTEM', system_actor_ref: 'notification-outbox' }),
          action: 'NOTIFICATION_QUEUED',
          resource_type: 'NotificationDispatch',
          resource_id: row.id,
          result: 'SUCCESS',
          request_id: event.requestId ?? randomUUID(),
          source_operation_id: operationId,
          event_key: `notification-queued:${row.id}`,
          metadata: {
            studentId: event.studentId,
            templateCode: event.templateCode,
            channel,
            textLength: content.body.length,
          },
        },
      });
      await tx.outboxEvent.create({
        data: {
          topic: 'notification.deliver.v1',
          aggregate_type: 'NotificationDispatch',
          aggregate_id: row.id,
          audit_event_id: auditId,
          source_operation_id: operationId,
          event_key: `notification-deliver:${row.id}`,
          payload: { schemaVersion: 1, notificationId: row.id },
        },
      });
      return ok(undefined);
    } catch (error: unknown) {
      return err(
        error instanceof AppException
          ? error.domain
          : error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'
            ? { ...domainError('TRANSACTION_CONFLICT', 503), retryable: true }
            : databaseError(error),
      );
    }
  }
}
