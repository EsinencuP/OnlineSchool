import { Module } from '@nestjs/common';
import { CoreModule } from '../../core/core.module.js';
import { DirectorContextGuard } from '../director/guards/director-context.guard.js';
import { FinanceInfrastructureModule } from '../finance/finance-infrastructure.module.js';
import { AcademyController, DirectorAcademyController } from './academy.controller.js';
import { AcademyService } from './academy.service.js';

@Module({
  imports: [CoreModule, FinanceInfrastructureModule],
  controllers: [AcademyController, DirectorAcademyController],
  providers: [AcademyService, DirectorContextGuard],
})
export class AcademyModule {}
