import { Module } from '@nestjs/common';
import { CoreModule } from '../../core/core.module.js';
import { ContractsModule } from '../contracts/contracts.module.js';
import { DirectorContextGuard } from '../director/guards/director-context.guard.js';
import { FinanceInfrastructureModule } from '../finance/finance-infrastructure.module.js';
import { ManagerSubscriptionLifecycleModule } from '../finance/manager-subscriptions/lifecycle.module.js';
import { NotificationOutboxPublisher } from '../notifications/notification-outbox.publisher.js';
import { OnboardingModule } from '../onboarding/onboarding.module.js';
import { DirectorPurchasesController, PurchasesController } from './purchases.controller.js';
import { PurchasesService } from './purchases.service.js';

@Module({
  imports: [
    CoreModule,
    FinanceInfrastructureModule,
    ContractsModule,
    OnboardingModule,
    ManagerSubscriptionLifecycleModule,
  ],
  controllers: [PurchasesController, DirectorPurchasesController],
  providers: [PurchasesService, NotificationOutboxPublisher, DirectorContextGuard],
  exports: [PurchasesService],
})
export class PurchasesModule {}
