import { Controller, Get, Header, Param, Post, Req } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { CriticalContext, HttpRequest } from '../../core/http.js';
import { CriticalCommand, CurrentTransaction } from '../../core/idempotency/idempotency.module.js';
import { RequireMfa, RequireRole } from '../../core/rbac/decorators.js';
import { ApiError } from '../../openapi/dtos.js';
import { FailedMailListDto, RepeatedMailDto } from './mail.dto.js';
import { MailService } from './mail.service.js';

@ApiTags('Mail')
@ApiCookieAuth('sessionCookie')
@RequireRole('DIRECTOR', 'MANAGER')
@RequireMfa()
@Controller('api/v1/failed-mail')
export class MailController {
  constructor(private readonly mail: MailService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ operationId: 'listFailedMail', summary: 'Letters that were not delivered' })
  @ApiOkResponse({ type: FailedMailListDto })
  list(@Req() req: HttpRequest) {
    return this.mail.failed(req.account!);
  }

  @Post(':id/repeat')
  @Header('Cache-Control', 'private, no-store')
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', format: 'uuid' },
  })
  @ApiHeader({ name: 'X-CSRF-Token', required: true, schema: { type: 'string' } })
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @CriticalCommand({
    type: 'mail.repeat',
    resourceType: 'NotificationDispatch',
    topic: 'mail.repeat.v1',
    conflictOnPayloadMismatch: true,
  })
  @ApiOperation({ operationId: 'repeatFailedMail', summary: 'Send the letter once more' })
  @ApiOkResponse({ type: RepeatedMailDto })
  @ApiResponse({ status: 409, type: ApiError })
  @ApiResponse({ status: 422, type: ApiError })
  repeat(@CurrentTransaction() ctx: CriticalContext, @Param('id') id: string) {
    return this.mail.repeat(ctx, id);
  }
}
