import { Module } from '@nestjs/common';
import { CoreModule } from '../../core/core.module.js';
import { ContractsModule } from '../contracts/contracts.module.js';
import { DirectorContextGuard } from '../director/guards/director-context.guard.js';
import { FinanceInfrastructureModule } from '../finance/finance-infrastructure.module.js';
import { TeacherContextGuard } from '../teacher/guards/teacher-context.guard.js';
import { NotificationOutboxPublisher } from '../notifications/notification-outbox.publisher.js';
import { CandidatesService } from './candidates.service.js';
import { ExecutorsService } from './executors.service.js';
import {
  DirectorOnboardingController,
  OnboardingController,
  TeacherOnboardingController,
} from './onboarding.controller.js';

@Module({
  imports: [CoreModule, FinanceInfrastructureModule, ContractsModule],
  controllers: [OnboardingController, DirectorOnboardingController, TeacherOnboardingController],
  providers: [
    ExecutorsService,
    CandidatesService,
    NotificationOutboxPublisher,
    DirectorContextGuard,
    TeacherContextGuard,
  ],
  exports: [ExecutorsService],
})
export class OnboardingModule {}
