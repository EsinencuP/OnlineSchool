import { Body, Controller, Header, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ApiHeader, ApiOkResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { unwrap } from '../../core/errors/domain-error.js';
import type { HttpRequest, HttpResponse } from '../../core/http.js';
import { Public } from '../../core/rbac/decorators.js';
import { SessionStore } from '../../core/session/session.store.js';
import { ApiError, SessionResponse } from '../../openapi/dtos.js';
import { AcceptInvitationDto } from './invitations.dto.js';
import { InvitationsService } from './invitations.service.js';

@ApiTags('Identity')
@Controller('api/v1/auth/invitations')
export class InvitationsController {
  constructor(
    private readonly invitations: InvitationsService,
    private readonly sessions: SessionStore,
  ) {}

  @Post('accept')
  @Public()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiHeader({ name: 'X-CSRF-Token', required: true, schema: { type: 'string' } })
  @ApiOperation({
    operationId: 'acceptInvitation',
    summary: 'Set the first password by a one-time invitation; a passkey is registered next',
  })
  @ApiOkResponse({ type: SessionResponse })
  @ApiResponse({ status: 400, type: ApiError, description: 'INVITATION_INVALID' })
  @ApiResponse({ status: 429, type: ApiError })
  async accept(
    @Body() body: AcceptInvitationDto,
    @Req() req: HttpRequest,
    @Res({ passthrough: true }) res: HttpResponse,
  ): Promise<unknown> {
    const outcome = unwrap(await this.invitations.accept(req, body));
    if (outcome.issued) this.sessions.cookies(res, outcome.issued);
    return outcome.body;
  }
}
