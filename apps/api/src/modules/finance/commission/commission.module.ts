import { Module } from '@nestjs/common';
import { CoreModule } from '../../../core/core.module.js';
import { DirectorContextGuard } from '../../director/guards/director-context.guard.js';
import { TeacherContextGuard } from '../../teacher/guards/teacher-context.guard.js';
import { FinanceInfrastructureModule } from '../finance-infrastructure.module.js';
import { CommissionReadService } from './commission-read.service.js';
import {
  DirectorCommissionController,
  TeacherCommissionController,
} from './commission.controller.js';

@Module({
  imports: [CoreModule, FinanceInfrastructureModule],
  controllers: [DirectorCommissionController, TeacherCommissionController],
  providers: [CommissionReadService, DirectorContextGuard, TeacherContextGuard],
})
export class CommissionModule {}
