import { Module } from '@nestjs/common';
import { CoreModule } from '../../core/core.module.js';
import { DirectorContextGuard } from '../director/guards/director-context.guard.js';
import { FinanceInfrastructureModule } from '../finance/finance-infrastructure.module.js';
import { StorageModule } from '../storage/storage.module.js';
import { TeacherContextGuard } from '../teacher/guards/teacher-context.guard.js';
import {
  ContractsController,
  DirectorContractsController,
  TeacherContractsController,
} from './contracts.controller.js';
import { ContractsService } from './contracts.service.js';

@Module({
  imports: [CoreModule, FinanceInfrastructureModule, StorageModule],
  controllers: [ContractsController, DirectorContractsController, TeacherContractsController],
  exports: [ContractsService],
  providers: [ContractsService, DirectorContextGuard, TeacherContextGuard],
})
export class ContractsModule {}
