import * as ApiDto from './openapi/dtos.js';
import { ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Controller, Get, Module } from '@nestjs/common';
import type { HealthResponse } from '@online-school/api-contracts';
import { ok, SERVICE_NAMES } from '@online-school/shared';
import { FinanceModule } from './modules/finance/finance.module.js';
import { IdentityModule } from './modules/identity/identity.module.js';
import { CrmModule } from './modules/crm/crm.module.js';
import { ContractsModule } from './modules/contracts/contracts.module.js';
import { AcademyModule } from './modules/academy/academy.module.js';
import { MailModule } from './modules/mail/mail.module.js';
import { OnboardingModule } from './modules/onboarding/onboarding.module.js';
import { DocumentsModule } from './modules/documents/documents.module.js';
import { SubjectsModule } from './modules/subjects/subjects.module.js';
import { PurchasesModule } from './modules/purchases/purchases.module.js';
import { CommissionModule } from './modules/finance/commission/commission.module.js';
import { ScheduleModule } from './modules/schedule/schedule.module.js';
import { EducationModule } from './modules/education/education.module.js';
import { StorageModule } from './modules/storage/storage.module.js';
import { IntegrationsModule } from './modules/integrations/integrations.module.js';
import { CoreModule } from './core/core.module.js';
import { ManagerModule } from './modules/manager/manager.module.js';
import { TeacherModule } from './modules/teacher/teacher.module.js';
import { DirectorModule } from './modules/director/director.module.js';
import { Public } from './core/rbac/decorators.js';
import { QaModule } from './modules/qa/qa.module.js';
import { StudentModule } from './student/student.module.js';
import { PlatformModule } from './modules/platform/platform.module.js';

@Controller('health')
export class HealthController {
  @ApiOperation({
    operationId: 'getHealth',
    summary: 'Get health',
    description: 'Process liveness only; does not verify database or release readiness.',
  })
  @ApiResponse({
    status: 200,
    type: ApiDto.HealthResponse,
    description: 'Successful response',
    headers: { 'X-Request-ID': { schema: { type: 'string', format: 'uuid' } } },
  })
  @ApiResponse({ status: 400, type: ApiDto.ApiError, description: 'Unified domain/security error' })
  @ApiResponse({ status: 401, type: ApiDto.ApiError, description: 'Unified domain/security error' })
  @ApiResponse({ status: 403, type: ApiDto.ApiError, description: 'Unified domain/security error' })
  @ApiResponse({ status: 409, type: ApiDto.ApiError, description: 'Unified domain/security error' })
  @ApiResponse({ status: 422, type: ApiDto.ApiError, description: 'Unified domain/security error' })
  @ApiResponse({ status: 503, type: ApiDto.ApiError, description: 'Unified domain/security error' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    schema: { type: 'string', format: 'uuid' },
    description: 'Required for critical business commands; reuse only for identical payload',
  })
  @ApiHeader({ name: 'X-Request-ID', required: false, schema: { type: 'string', format: 'uuid' } })
  @ApiTags('Foundation')
  @Get()
  @Public()
  getHealth(): HealthResponse {
    const health = ok<HealthResponse>({ status: 'ok', service: SERVICE_NAMES.api });
    return health.value;
  }
}

@Module({
  imports: [
    CoreModule,
    ManagerModule,
    ContractsModule,
    OnboardingModule,
    PurchasesModule,
    SubjectsModule,
    DocumentsModule,
    CommissionModule,
    AcademyModule,
    MailModule,
    TeacherModule,
    DirectorModule,
    IdentityModule,
    CrmModule,
    ScheduleModule,
    FinanceModule,
    EducationModule,
    StorageModule,
    IntegrationsModule,
    QaModule,
    StudentModule,
    PlatformModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
