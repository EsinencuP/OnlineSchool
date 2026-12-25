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
import { DirectorRoute } from '../director/guards/director-route.decorator.js';
import type { TeacherRequest } from '../teacher/context/teacher-context.js';
import { TeacherRoute } from '../teacher/guards/teacher-route.decorator.js';
import {
  CheckWithdrawalDto,
  ContractDocumentDto,
  ContractDocumentUploadDto,
  ContractDocumentUrlDto,
  ContractDto,
  ContractPageDto,
  ContractRevisionDto,
  ContractRevisionsDto,
  ContractsQueryDto,
  EndContractDto,
  OperatorVersionDto,
  OperatorVersionsDto,
  PublishContractRevisionDto,
  PublishOperatorVersionDto,
  RegisterContractDto,
  RequestContractDocumentDto,
  ContractPageQueryDto,
} from './contracts.dto.js';
import { ContractsService } from './contracts.service.js';

const NO_STORE = 'private, no-store';
const command = (type: string, resourceType: string) =>
  applyDecorators(
    Header('Cache-Control', NO_STORE),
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

@DirectorRoute()
@RequireVerifiedMfa()
@Controller('api/v1/director')
export class DirectorContractsController {
  constructor(private readonly contracts: ContractsService) {}

  @Get('operator-versions')
  @Header('Cache-Control', NO_STORE)
  @ApiOperation({ operationId: 'listOperatorVersions', summary: 'Who the operator was and when' })
  @ApiOkResponse({ type: OperatorVersionsDto })
  versions(@CurrentAccount() actor: AccountContext) {
    return this.contracts.versions(actor);
  }

  @Post('operator-versions')
  @command('director.operator-version.publish', 'OperatorVersion')
  @ApiOperation({
    operationId: 'publishOperatorVersion',
    summary: 'Name the operator for contracts that start from a given moment',
  })
  @ApiOkResponse({ type: OperatorVersionDto })
  publishVersion(
    @CurrentTransaction() ctx: CriticalContext,
    @Body() body: PublishOperatorVersionDto,
  ) {
    return this.contracts.publishVersion(ctx, body);
  }

  @Post('contract-revisions')
  @command('director.contract-revision.publish', 'ContractRevision')
  @ApiOperation({
    operationId: 'publishContractRevision',
    summary: 'Register an approved contract text',
  })
  @ApiOkResponse({ type: ContractRevisionDto })
  publishRevision(
    @CurrentTransaction() ctx: CriticalContext,
    @Body() body: PublishContractRevisionDto,
  ) {
    return this.contracts.publishRevision(ctx, body);
  }

  @Get('consent-withdrawals')
  @Header('Cache-Control', NO_STORE)
  @ApiOperation({
    operationId: 'listConsentWithdrawals',
    summary: 'Withdrawn consents that still wait for a check',
  })
  @ApiOkResponse({ type: ContractPageDto })
  withdrawals(@CurrentAccount() actor: AccountContext, @Query() query: ContractPageQueryDto) {
    return this.contracts.withdrawals(actor, query.after);
  }

  @Post('consent-withdrawals/:id/check')
  @command('director.consent-withdrawal.check', 'Contract')
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiOperation({
    operationId: 'checkConsentWithdrawal',
    summary: 'Record what was done after a consent was withdrawn',
  })
  @ApiOkResponse({ type: ContractDto })
  checkWithdrawal(
    @CurrentTransaction() ctx: CriticalContext,
    @Param('id') id: string,
    @Body() body: CheckWithdrawalDto,
  ) {
    return this.contracts.checkWithdrawal(ctx, id, body);
  }
}

@RequireRole('DIRECTOR', 'MANAGER')
@RequireMfa()
@ApiTags('Contracts')
@ApiCookieAuth('sessionCookie')
@ApiResponse({ status: 403, type: ApiError })
@Controller('api/v1')
export class ContractsController {
  constructor(private readonly contracts: ContractsService) {}

  @Get('contract-revisions')
  @Header('Cache-Control', NO_STORE)
  @ApiOperation({ operationId: 'listContractRevisions', summary: 'Approved contract texts' })
  @ApiOkResponse({ type: ContractRevisionsDto })
  revisions(@CurrentAccount() actor: AccountContext) {
    return this.contracts.revisions(actor);
  }

  @Post('contract-documents')
  @command('contract.document.upload', 'S3Object')
  @ApiOperation({
    operationId: 'requestContractDocumentUpload',
    summary: 'Register a signed file and get a short-lived address to upload it',
  })
  @ApiOkResponse({ type: ContractDocumentUploadDto })
  requestDocument(
    @CurrentTransaction() ctx: CriticalContext,
    @Body() body: RequestContractDocumentDto,
  ) {
    return this.contracts.requestDocument(ctx, body);
  }

  @Post('contract-documents/:id/confirm')
  @command('contract.document.confirm', 'S3Object')
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiOperation({
    operationId: 'confirmContractDocumentUpload',
    summary: 'Check the uploaded file and keep it as a private document',
  })
  @ApiOkResponse({ type: ContractDocumentDto })
  confirmDocument(@CurrentTransaction() ctx: CriticalContext, @Param('id') id: string) {
    return this.contracts.confirmDocument(ctx, id);
  }

  @Get('contracts')
  @Header('Cache-Control', NO_STORE)
  @ApiOperation({
    operationId: 'listContracts',
    summary: 'Contracts of one pupil, or of one teacher for the director',
  })
  @ApiOkResponse({ type: ContractPageDto })
  list(@CurrentAccount() actor: AccountContext, @Query() query: ContractsQueryDto) {
    return this.contracts.list(actor, query);
  }

  @Post('contracts')
  @command('contract.register', 'Contract')
  @ApiOperation({
    operationId: 'registerContract',
    summary: 'Record a signed contract with its sides, text and file',
  })
  @ApiOkResponse({ type: ContractDto })
  register(@CurrentTransaction() ctx: CriticalContext, @Body() body: RegisterContractDto) {
    return this.contracts.register(ctx, body);
  }

  @Post('contracts/:id/end')
  @command('contract.end', 'Contract')
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiOperation({ operationId: 'endContract', summary: 'Close a contract and keep its history' })
  @ApiOkResponse({ type: ContractDto })
  end(
    @CurrentTransaction() ctx: CriticalContext,
    @Param('id') id: string,
    @Body() body: EndContractDto,
  ) {
    return this.contracts.end(ctx, id, body);
  }

  @Get('contracts/:id/withdrawal-document')
  @Header('Cache-Control', NO_STORE)
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiOperation({
    operationId: 'getConsentWithdrawalDocumentUrl',
    summary: 'Short-lived address of the signed withdrawal; every issue is logged',
  })
  @ApiOkResponse({ type: ContractDocumentUrlDto })
  @ApiResponse({ status: 404, type: ApiError })
  withdrawalDocument(@Req() req: HttpRequest, @Param('id') id: string) {
    return this.contracts.documentUrl(req.account!, req.requestId!, id, { withdrawal: true });
  }

  @Get('contracts/:id/document')
  @Header('Cache-Control', NO_STORE)
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiOperation({
    operationId: 'getContractDocumentUrl',
    summary: 'Short-lived address of the signed file; every issue is logged',
  })
  @ApiOkResponse({ type: ContractDocumentUrlDto })
  @ApiResponse({ status: 404, type: ApiError })
  document(@Req() req: HttpRequest, @Param('id') id: string) {
    return this.contracts.documentUrl(req.account!, req.requestId!, id);
  }
}

@TeacherRoute()
@Controller('api/v1/teacher/contracts')
export class TeacherContractsController {
  constructor(private readonly contracts: ContractsService) {}

  @Get()
  @Header('Cache-Control', NO_STORE)
  @ApiOperation({ operationId: 'listTeacherContracts', summary: "The teacher's own contracts" })
  @ApiOkResponse({ type: ContractPageDto })
  list(@Req() req: TeacherRequest, @Query() query: ContractPageQueryDto) {
    return this.contracts.listOwn(req.account!, req.teacherCtx!.teacherId, query.after);
  }

  @Get(':id/document')
  @Header('Cache-Control', NO_STORE)
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @ApiOperation({
    operationId: 'getTeacherContractDocumentUrl',
    summary: 'Short-lived address of the own signed file; every issue is logged',
  })
  @ApiOkResponse({ type: ContractDocumentUrlDto })
  @ApiResponse({ status: 404, type: ApiError })
  document(@Req() req: TeacherRequest, @Param('id') id: string) {
    return this.contracts.documentUrl(req.account!, req.requestId!, id, {
      teacherId: req.teacherCtx!.teacherId,
    });
  }
}
