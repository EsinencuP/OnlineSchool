import { applyDecorators, Body, Controller, Get, Header, Param, Post } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { CriticalContext } from '../../core/http.js';
import { CriticalCommand, CurrentTransaction } from '../../core/idempotency/idempotency.module.js';
import { RequireMfa, RequireRole, RequireVerifiedMfa } from '../../core/rbac/decorators.js';
import { ApiError } from '../../openapi/dtos.js';
import { DirectorRoute } from '../director/guards/director-route.decorator.js';
import {
  AcademyDto,
  HoursVersionDto,
  HoursVersionsDto,
  PublishHoursDto,
  SubjectItemDto,
  SubjectsDto,
  SubjectStateDto,
} from './academy.dto.js';
import { AcademyService } from './academy.service.js';

const NO_STORE = 'private, no-store';
const command = (type: string, resourceType: string) =>
  applyDecorators(
    Header('Cache-Control', NO_STORE),
    ApiHeader({
      name: 'Idempotency-Key',
      required: true,
      schema: { type: 'string', format: 'uuid' },
    }),
    ApiHeader({ name: 'X-CSRF-Token', required: true, schema: { type: 'string' } }),
    ApiResponse({ status: 409, type: ApiError }),
    ApiResponse({ status: 422, type: ApiError }),
    CriticalCommand({ type, resourceType, topic: `${type}.v1`, conflictOnPayloadMismatch: true }),
  );

@ApiTags('Academy')
@ApiCookieAuth('sessionCookie')
@Controller('api/v1')
export class AcademyController {
  constructor(private readonly academy: AcademyService) {}

  @Get('academy')
  @RequireRole('DIRECTOR', 'MANAGER', 'TEACHER', 'STUDENT')
  @Header('Cache-Control', NO_STORE)
  @ApiOperation({ operationId: 'getAcademy', summary: 'Legal name and working hours of today' })
  @ApiOkResponse({ type: AcademyDto })
  get() {
    return this.academy.academy();
  }

  @Get('subjects')
  @RequireRole('DIRECTOR', 'MANAGER')
  @RequireMfa()
  @Header('Cache-Control', NO_STORE)
  @ApiOperation({ operationId: 'listSubjects', summary: 'Every subject, closed ones included' })
  @ApiOkResponse({ type: SubjectsDto })
  subjects() {
    return this.academy.subjects();
  }
}

@DirectorRoute()
@RequireVerifiedMfa()
@Controller('api/v1/director')
export class DirectorAcademyController {
  constructor(private readonly academy: AcademyService) {}

  @Post('subjects/:id/state')
  @command('director.subject.state', 'Subject')
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiOperation({
    operationId: 'setSubjectState',
    summary: 'Open or close a subject for new pupils; current pupils keep their lessons',
  })
  @ApiOkResponse({ type: SubjectItemDto })
  setSubjectState(
    @CurrentTransaction() ctx: CriticalContext,
    @Param('id') id: string,
    @Body() dto: SubjectStateDto,
  ) {
    return this.academy.setSubjectState(ctx, id, dto);
  }

  @Get('academy-hours')
  @Header('Cache-Control', NO_STORE)
  @ApiOperation({ operationId: 'listAcademyHours', summary: 'Versions of the working hours' })
  @ApiOkResponse({ type: HoursVersionsDto })
  hours() {
    return this.academy.hours();
  }

  @Post('academy-hours')
  @command('director.academy-hours.publish', 'AcademyHours')
  @ApiOperation({ operationId: 'publishAcademyHours', summary: 'Working hours from a date' })
  @ApiOkResponse({ type: HoursVersionDto })
  publishHours(@CurrentTransaction() ctx: CriticalContext, @Body() dto: PublishHoursDto) {
    return this.academy.publishHours(ctx, dto);
  }
}
