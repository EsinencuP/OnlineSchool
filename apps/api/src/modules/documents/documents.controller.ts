import {
  applyDecorators,
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Query,
  Req,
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
import type { AccountContext, CriticalContext, HttpRequest } from '../../core/http.js';
import { CriticalCommand, CurrentTransaction } from '../../core/idempotency/idempotency.module.js';
import {
  CurrentAccount,
  RequireMfa,
  RequireRole,
  RequireVerifiedMfa,
} from '../../core/rbac/decorators.js';
import { ApiError } from '../../openapi/dtos.js';
import { ContractDocumentUrlDto } from '../contracts/contracts.dto.js';
import { DirectorRoute } from '../director/guards/director-route.decorator.js';
import { DOCUMENT_LOCALES } from './document-data.js';
import {
  DocumentsQueryDto,
  DocumentTemplateDto,
  DocumentTemplateListDto,
  IssuedDocumentDto,
  IssuedDocumentPageDto,
  IssueDocumentDto,
  PublishTemplateDto,
} from './documents.dto.js';
import { DocumentsService } from './documents.service.js';

const NO_STORE = 'private, no-store';
const byId = () => ApiParam({ name: 'id', type: String, format: 'uuid' });
const command = (
  type: string,
  resourceType: string,
  operationId: string,
  summary: string,
  response: typeof IssuedDocumentDto | typeof DocumentTemplateDto,
) =>
  applyDecorators(
    Header('Cache-Control', NO_STORE),
    ApiOperation({ operationId, summary }),
    ApiOkResponse({ type: response }),
    ApiHeader({
      name: 'Idempotency-Key',
      required: true,
      schema: { type: 'string', format: 'uuid' },
    }),
    ApiHeader({ name: 'X-CSRF-Token', required: true }),
    ApiResponse({ status: 404, type: ApiError }),
    ApiResponse({ status: 409, type: ApiError }),
    ApiResponse({ status: 422, type: ApiError }),
    CriticalCommand({ type, resourceType, topic: `${type}.v1`, conflictOnPayloadMismatch: true }),
  );

@RequireRole('DIRECTOR', 'MANAGER')
@RequireMfa()
@ApiTags('Documents')
@ApiCookieAuth('sessionCookie')
@ApiResponse({ status: 403, type: ApiError })
@Controller('api/v1/documents')
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Get()
  @Header('Cache-Control', NO_STORE)
  @ApiOperation({ operationId: 'listDocuments', summary: 'Papers issued to families' })
  @ApiOkResponse({ type: IssuedDocumentPageDto })
  list(@CurrentAccount() actor: AccountContext, @Query() query: DocumentsQueryDto) {
    return this.documents.list(actor, query);
  }
  @Get(':id')
  @Header('Cache-Control', NO_STORE)
  @byId()
  @ApiOperation({ operationId: 'getDocument', summary: 'One issued paper' })
  @ApiOkResponse({ type: IssuedDocumentDto })
  @ApiResponse({ status: 404, type: ApiError })
  get(@CurrentAccount() actor: AccountContext, @Param('id') id: string) {
    return this.documents.get(actor, id);
  }
  @Get(':id/files/:locale')
  @Header('Cache-Control', NO_STORE)
  @byId()
  @ApiParam({ name: 'locale', enum: DOCUMENT_LOCALES })
  @ApiOperation({
    operationId: 'getDocumentFileUrl',
    summary: 'Short-lived address of the PDF; every issue is logged',
  })
  @ApiOkResponse({ type: ContractDocumentUrlDto })
  @ApiResponse({ status: 404, type: ApiError })
  @ApiResponse({ status: 409, type: ApiError, description: 'The file is still being prepared' })
  file(@Req() req: HttpRequest, @Param('id') id: string, @Param('locale') locale: string) {
    return this.documents.file(req.account!, req.requestId!, id, locale);
  }
  @Post()
  @command(
    'document.issue',
    'IssuedDocument',
    'issueDocument',
    'Give the next number to a paper for the family; the same facts give the same paper',
    IssuedDocumentDto,
  )
  issue(@CurrentTransaction() ctx: CriticalContext, @Body() body: IssueDocumentDto) {
    return this.documents.issue(ctx, body);
  }
}

@DirectorRoute()
@RequireVerifiedMfa()
@ApiTags('Director documents')
@ApiCookieAuth('sessionCookie')
@Controller('api/v1/director/document-templates')
export class DirectorDocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Get()
  @Header('Cache-Control', NO_STORE)
  @ApiOperation({ operationId: 'listDocumentTemplates', summary: 'Texts around the facts' })
  @ApiOkResponse({ type: DocumentTemplateListDto })
  list(@CurrentAccount() actor: AccountContext) {
    return this.documents.templates(actor);
  }
  @Post()
  @command(
    'document.template-publish',
    'DocumentTemplate',
    'publishDocumentTemplate',
    'New version of a text; issued papers do not change',
    DocumentTemplateDto,
  )
  publish(@CurrentTransaction() ctx: CriticalContext, @Body() body: PublishTemplateDto) {
    return this.documents.publish(ctx, body);
  }
}
