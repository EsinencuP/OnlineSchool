import { Module } from '@nestjs/common';
import { CoreModule } from '../../core/core.module.js';
import { DirectorContextGuard } from '../director/guards/director-context.guard.js';
import { FinanceInfrastructureModule } from '../finance/finance-infrastructure.module.js';
import { OnboardingModule } from '../onboarding/onboarding.module.js';
import { PurchasesModule } from '../purchases/purchases.module.js';
import { StorageModule } from '../storage/storage.module.js';
import { DirectorDocumentsController, DocumentsController } from './documents.controller.js';
import { DocumentsService } from './documents.service.js';

@Module({
  imports: [
    CoreModule,
    FinanceInfrastructureModule,
    OnboardingModule,
    PurchasesModule,
    StorageModule,
  ],
  controllers: [DocumentsController, DirectorDocumentsController],
  providers: [DocumentsService, DirectorContextGuard],
})
export class DocumentsModule {}
