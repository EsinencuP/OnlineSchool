import { Module } from '@nestjs/common';
import { CoreModule } from '../../core/core.module.js';
import { FinanceInfrastructureModule } from '../finance/finance-infrastructure.module.js';
import { RegistryService } from './registry.service.js';
import { RegistryController } from './registry.controller.js';
import { RepresentativesController } from './representatives.controller.js';
import { RepresentativesService } from './representatives.service.js';
@Module({
  imports: [CoreModule, FinanceInfrastructureModule],
  controllers: [RegistryController, RepresentativesController],
  providers: [RegistryService, RepresentativesService],
})
export class CrmModule {}
