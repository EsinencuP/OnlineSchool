import { Module } from '@nestjs/common';
import { CoreModule } from '../../core/core.module.js';
import { ScheduleInfrastructureModule } from '../schedule/schedule-infrastructure.module.js';
import { SubjectsController } from './subjects.controller.js';
import { SubjectsService } from './subjects.service.js';

@Module({
  imports: [CoreModule, ScheduleInfrastructureModule],
  controllers: [SubjectsController],
  providers: [SubjectsService],
})
export class SubjectsModule {}
