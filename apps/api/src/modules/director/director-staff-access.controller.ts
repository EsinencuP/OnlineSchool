import { applyDecorators, Body, Controller, Get, Header, Param, Post, Req } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { CriticalContext, HttpRequest } from '../../core/http.js';
import { CriticalCommand, CurrentTransaction } from '../../core/idempotency/idempotency.module.js';
import { ApiError } from '../../openapi/dtos.js';
import { DirectorStaffAccessService } from './director-staff-access.service.js';
import { STAFF_KINDS } from './dto/director-staff.dto.js';
import {
  InviteStaffDto,
  ReinviteStaffDto,
  StaffAccessDto,
  StaffInvitationDto,
  StartTeacherDto,
  TeacherStartDto,
} from './dto/director-staff-access.dto.js';
import { DirectorRoute } from './guards/director-route.decorator.js';

const command = (type: string, resourceType: string) =>
  applyDecorators(
    Header('Cache-Control', 'private, no-store'),
    ApiHeader({
      name: 'Idempotency-Key',
      required: true,
      schema: { type: 'string', format: 'uuid' },
    }),
    ApiHeader({ name: 'X-CSRF-Token', required: true, schema: { type: 'string' } }),
    CriticalCommand({
      type: `director.${type}`,
      resourceType,
      topic: `director.${type}.v1`,
      conflictOnPayloadMismatch: true,
      redactResultFields: ['token'],
    }),
  );

/** The token leaves only after the commit and only in the first answer; nothing stores it. */
function once(req: HttpRequest, issued: StaffInvitationDto): StaffInvitationDto {
  const { token } = issued;
  req.afterCriticalCommit = (body) => {
    delete req.afterCriticalCommit;
    return Promise.resolve({ ...(body as StaffInvitationDto), token });
  };
  return { ...issued, token: null };
}

@DirectorRoute()
@Controller('api/v1/director')
export class DirectorStaffAccessController {
  constructor(private readonly access: DirectorStaffAccessService) {}

  @Post('staff')
  @command('staff.invite', 'StaffInvitation')
  @ApiOperation({
    operationId: 'inviteDirectorStaff',
    summary: 'Create a manager or a teacher and a one-time invitation for 72 hours',
  })
  @ApiOkResponse({ type: StaffInvitationDto })
  @ApiConflictResponse({ type: ApiError, description: 'EMAIL_ALREADY_USED' })
  async invite(
    @Req() req: HttpRequest,
    @CurrentTransaction() ctx: CriticalContext,
    @Body() dto: InviteStaffDto,
  ) {
    return once(req, await this.access.invite(ctx, dto));
  }

  @Post('staff/:kind/:id/invitation')
  @command('staff.reinvite', 'StaffInvitation')
  @ApiParam({ name: 'kind', enum: STAFF_KINDS })
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiOperation({
    operationId: 'reinviteDirectorStaff',
    summary: 'Replace the invitation of a person who has never registered a passkey',
  })
  @ApiOkResponse({ type: StaffInvitationDto })
  @ApiNotFoundResponse({ type: ApiError, description: 'STAFF_NOT_FOUND' })
  @ApiConflictResponse({
    type: ApiError,
    description: 'STAFF_ALREADY_JOINED, STAFF_ALREADY_INACTIVE, EMAIL_ALREADY_USED',
  })
  async reinvite(
    @Req() req: HttpRequest,
    @CurrentTransaction() ctx: CriticalContext,
    @Param('kind') kind: string,
    @Param('id') id: string,
    @Body() dto: ReinviteStaffDto,
  ) {
    return once(req, await this.access.reinvite(ctx, kind, id, dto));
  }

  @Get('staff/:kind/:id/access')
  @Header('Cache-Control', 'private, no-store')
  @ApiParam({ name: 'kind', enum: STAFF_KINDS })
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiOperation({
    operationId: 'getDirectorStaffAccess',
    summary: 'Whether the person was invited, joined and has a second factor',
  })
  @ApiOkResponse({ type: StaffAccessDto })
  @ApiNotFoundResponse({ type: ApiError, description: 'STAFF_NOT_FOUND' })
  view(@Param('kind') kind: string, @Param('id') id: string) {
    return this.access.view(kind, id);
  }

  @Post('staff/TEACHER/:id/start')
  @command('teacher.start', 'TeacherEngagement')
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiOperation({
    operationId: 'startDirectorTeacher',
    summary: 'Record the first working day of a teacher; it cannot be rewritten',
  })
  @ApiOkResponse({ type: TeacherStartDto })
  @ApiNotFoundResponse({ type: ApiError, description: 'STAFF_NOT_FOUND' })
  @ApiConflictResponse({
    type: ApiError,
    description: 'TEACHER_ALREADY_STARTED, STAFF_ALREADY_INACTIVE',
  })
  @ApiUnprocessableEntityResponse({ type: ApiError, description: 'START_DATE_INVALID' })
  start(
    @CurrentTransaction() ctx: CriticalContext,
    @Param('id') id: string,
    @Body() dto: StartTeacherDto,
  ) {
    return this.access.start(ctx, id, dto);
  }
}
