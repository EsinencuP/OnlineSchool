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
import type { AccountContext, CriticalContext } from '../../core/http.js';
import { CriticalCommand, CurrentTransaction } from '../../core/idempotency/idempotency.module.js';
import { CurrentAccount, RequireMfa, RequireRole } from '../../core/rbac/decorators.js';
import { ApiError } from '../../openapi/dtos.js';
import {
  RepresentativeLinkDto,
  RepresentativeLinksDto,
  RevokeRepresentativeDto,
  VerifyRepresentativeDto,
} from './representatives.dto.js';
import { RepresentativesService } from './representatives.service.js';

const command = (type: string) =>
  applyDecorators(
    Header('Cache-Control', 'private, no-store'),
    ApiHeader({
      name: 'Idempotency-Key',
      required: true,
      schema: { type: 'string', format: 'uuid' },
    }),
    ApiHeader({ name: 'X-CSRF-Token', required: true }),
    ApiResponse({ status: 409, type: ApiError }),
    ApiResponse({ status: 422, type: ApiError }),
    CriticalCommand({
      type,
      resourceType: 'StudentRepresentativeLink',
      topic: `${type}.v1`,
      conflictOnPayloadMismatch: true,
    }),
  );

@RequireRole('DIRECTOR', 'MANAGER')
@RequireMfa()
@ApiTags('Registry')
@ApiCookieAuth('sessionCookie')
@ApiParam({ name: 'studentId', type: String, format: 'uuid' })
@ApiResponse({ status: 403, type: ApiError })
@ApiResponse({ status: 404, type: ApiError })
@Controller('api/v1/students/:studentId/representatives')
export class RepresentativesController {
  constructor(private readonly representatives: RepresentativesService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    operationId: 'listStudentRepresentatives',
    summary: 'Adults of a pupil, who checked them and who may sign',
  })
  @ApiOkResponse({ type: RepresentativeLinksDto })
  list(@CurrentAccount() actor: AccountContext, @Param('studentId') studentId: string) {
    return this.representatives.list(actor, studentId);
  }

  @Post()
  @command('student.representative.verify')
  @ApiOperation({
    operationId: 'verifyStudentRepresentative',
    summary: 'Record that a document of a parent or guardian was checked',
  })
  @ApiOkResponse({ type: RepresentativeLinkDto })
  verify(
    @CurrentTransaction() ctx: CriticalContext,
    @Param('studentId') studentId: string,
    @Body() body: VerifyRepresentativeDto,
  ) {
    return this.representatives.verify(ctx, studentId, body);
  }

  @Post(':linkId/revoke')
  @RequireRole('DIRECTOR')
  @command('student.representative.revoke')
  @ApiParam({ name: 'linkId', type: String, format: 'uuid' })
  @ApiOperation({
    operationId: 'revokeStudentRepresentative',
    summary: 'Close the right of an adult to act for a pupil',
  })
  @ApiOkResponse({ type: RepresentativeLinkDto })
  revoke(
    @CurrentTransaction() ctx: CriticalContext,
    @Param('studentId') studentId: string,
    @Param('linkId') linkId: string,
    @Body() body: RevokeRepresentativeDto,
  ) {
    return this.representatives.revoke(ctx, studentId, linkId, body);
  }
}
