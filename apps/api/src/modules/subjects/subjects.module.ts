import { Module } from '@nestjs/common';
import { CoreModule } from '../../core/core.module.js';
import { ScheduleInfrastructureModule } from '../schedule/schedule-infrastructure.module.js';
import { PupilArchiveController, SubjectsController } from './subjects.controller.js';
import { PupilArchiveService } from './pupil-archive.service.js';
import { SubjectsService } from './subjects.service.js';

@Module({
  imports: [CoreModule, ScheduleInfrastructureModule],
  controllers: [SubjectsController, PupilArchiveController],
  providers: [SubjectsService, PupilArchiveService],
})
export class SubjectsModule {}
