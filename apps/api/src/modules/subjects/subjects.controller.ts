import {
  applyDecorators,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { AccountContext, CriticalContext } from '../../core/http.js';
import { CriticalCommand, CurrentTransaction } from '../../core/idempotency/idempotency.module.js';
import { CurrentAccount, RequireMfa, RequireRole } from '../../core/rbac/decorators.js';
import { ApiError } from '../../openapi/dtos.js';
import {
  FinishSubjectDto,
  PauseSubjectDto,
  PupilSubjectDto,
  PupilSubjectListDto,
  PupilSubjectsQueryDto,
  ReturnSubjectDto,
} from './subjects.dto.js';
import { SubjectsService } from './subjects.service.js';

const NO_STORE = 'private, no-store';
const command = (type: string, operationId: string, summary: string) =>
  applyDecorators(
    HttpCode(200),
    Header('Cache-Control', NO_STORE),
    ApiParam({ name: 'id', type: String, format: 'uuid' }),
    ApiOperation({ operationId, summary }),
    ApiOkResponse({ type: PupilSubjectDto }),
    ApiHeader({
      name: 'Idempotency-Key',
      required: true,
      schema: { type: 'string', format: 'uuid' },
    }),
    ApiHeader({ name: 'X-CSRF-Token', required: true }),
    ApiResponse({ status: 404, type: ApiError }),
    ApiResponse({ status: 409, type: ApiError }),
    ApiResponse({ status: 422, type: ApiError }),
    CriticalCommand({
      type,
      resourceType: 'StudentSubjectEnrollment',
      topic: `${type}.v1`,
      resultIdField: 'enrollmentId',
      successStatus: 200,
      conflictOnPayloadMismatch: true,
    }),
  );

@RequireRole('DIRECTOR', 'MANAGER')
@RequireMfa()
@ApiTags('Pupil subjects')
@ApiCookieAuth('sessionCookie')
@ApiResponse({ status: 403, type: ApiError })
@Controller('api/v1/pupil-subjects')
export class SubjectsController {
  constructor(private readonly subjects: SubjectsService) {}

  @Get()
  @Header('Cache-Control', NO_STORE)
  @ApiOperation({
    operationId: 'listPupilSubjects',
    summary: 'Subjects of one pupil with teachers, paid lessons left and the journal',
  })
  @ApiOkResponse({ type: PupilSubjectListDto })
  list(@CurrentAccount() actor: AccountContext, @Query() query: PupilSubjectsQueryDto) {
    return this.subjects.list(actor, query.studentId);
  }
  @Post(':id/pause')
  @command(
    'subject.pause',
    'pausePupilSubject',
    'Stop lessons for a while; the paid term is not extended, that is what a freeze does',
  )
  pause(
    @CurrentTransaction() ctx: CriticalContext,
    @Param('id') id: string,
    @Body() body: PauseSubjectDto,
  ) {
    return this.subjects.pause(ctx, id, body);
  }
  @Post(':id/finish')
  @command('subject.finish', 'finishPupilSubject', 'End the subject and its teacher assignments')
  finish(
    @CurrentTransaction() ctx: CriticalContext,
    @Param('id') id: string,
    @Body() body: FinishSubjectDto,
  ) {
    return this.subjects.finish(ctx, id, body);
  }
  @Post(':id/return')
  @command('subject.return', 'returnPupilSubject', 'Continue a paused or finished subject')
  comeBack(
    @CurrentTransaction() ctx: CriticalContext,
    @Param('id') id: string,
    @Body() body: ReturnSubjectDto,
  ) {
    return this.subjects.comeBack(ctx, id, body);
  }
}
