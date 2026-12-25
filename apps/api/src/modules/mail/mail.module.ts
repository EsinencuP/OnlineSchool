import { Module } from '@nestjs/common';
import { CoreModule } from '../../core/core.module.js';
import { FinanceInfrastructureModule } from '../finance/finance-infrastructure.module.js';
import { NotificationOutboxPublisher } from '../notifications/notification-outbox.publisher.js';
import { MailController } from './mail.controller.js';
import { MailService } from './mail.service.js';

@Module({
  imports: [CoreModule, FinanceInfrastructureModule],
  controllers: [MailController],
  providers: [MailService, NotificationOutboxPublisher],
})
export class MailModule {}
