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
import { ContractDocumentUrlDto, TermsAcceptanceDto } from '../contracts/contracts.dto.js';
import { DirectorRoute } from '../director/guards/director-route.decorator.js';
import { uuid } from '../identity/input.js';
import type { TeacherRequest } from '../teacher/context/teacher-context.js';
import { TeacherRoute } from '../teacher/guards/teacher-route.decorator.js';
import { CandidatesService } from './candidates.service.js';
import { ExecutorsService } from './executors.service.js';
import {
  AcceptRulesDto,
  AdmitTeacherDto,
  CandidateDto,
  CandidatesDto,
  CandidatesQueryDto,
  CreateCandidateDto,
  DecideCandidateDto,
  DecideExecutorStatusDto,
  DecidePaperDto,
  ExecutorStatusDto,
  RecordCandidateStepDto,
  RequisitesDto,
  SubmitExecutorStatusDto,
  SubmitRequisitesDto,
  TeacherAdmissionDto,
  TeacherOnboardingDto,
} from './onboarding.dto.js';

const NO_STORE = 'private, no-store';
const id = (name: string) => ApiParam({ name, type: String, format: 'uuid' });
const command = (type: string, resourceType: string) =>
  applyDecorators(
    Header('Cache-Control', NO_STORE),
    ApiHeader({
      name: 'Idempotency-Key',
      required: true,
      schema: { type: 'string', format: 'uuid' },
    }),
    ApiHeader({ name: 'X-CSRF-Token', required: true, schema: { type: 'string' } }),
    ApiResponse({ status: 404, type: ApiError }),
    ApiResponse({ status: 409, type: ApiError }),
    ApiResponse({ status: 422, type: ApiError }),
    CriticalCommand({ type, resourceType, topic: `${type}.v1`, conflictOnPayloadMismatch: true }),
  );

@DirectorRoute()
@RequireVerifiedMfa()
@Controller('api/v1/director')
export class DirectorOnboardingController {
  constructor(
    private readonly executors: ExecutorsService,
    private readonly candidates: CandidatesService,
  ) {}

  @Post('teachers/:id/executor-statuses/:statusId/decision')
  @command('director.executor-status.decide', 'TeacherExecutorStatus')
  @id('id')
  @id('statusId')
  @ApiOperation({
    operationId: 'decideExecutorStatus',
    summary: 'Confirm or refuse the standing of a teacher; a confirmed one replaces the previous',
  })
  @ApiOkResponse({ type: ExecutorStatusDto })
  decideStatus(
    @CurrentTransaction() ctx: CriticalContext,
    @Param('id') teacher: string,
    @Param('statusId') status: string,
    @Body() dto: DecideExecutorStatusDto,
  ) {
    return this.executors.decideStatus(ctx, teacher, status, dto);
  }

  @Post('teachers/:id/requisites/:requisitesId/decision')
  @command('director.requisites.decide', 'TeacherRequisites')
  @id('id')
  @id('requisitesId')
  @ApiOperation({
    operationId: 'decideRequisites',
    summary: 'Confirm or refuse the bank account of a teacher',
  })
  @ApiOkResponse({ type: RequisitesDto })
  decideRequisites(
    @CurrentTransaction() ctx: CriticalContext,
    @Param('id') teacher: string,
    @Param('requisitesId') requisites: string,
    @Body() dto: DecidePaperDto,
  ) {
    return this.executors.decideRequisites(ctx, teacher, requisites, dto);
  }

  @Post('teachers/:id/admission')
  @command('director.teacher.admit', 'TeacherAdmission')
  @id('id')
  @ApiOperation({
    operationId: 'admitTeacher',
    summary: 'Let a checked teacher get pupils and lessons',
  })
  @ApiOkResponse({ type: TeacherAdmissionDto })
  admit(
    @CurrentTransaction() ctx: CriticalContext,
    @Param('id') teacher: string,
    @Body() dto: AdmitTeacherDto,
  ) {
    return this.executors.admit(ctx, teacher, dto);
  }

  @Post('teacher-candidates/:id/decision')
  @command('director.candidate.decide', 'TeacherCandidate')
  @id('id')
  @ApiOperation({ operationId: 'decideTeacherCandidate', summary: 'Accept or refuse a candidate' })
  @ApiOkResponse({ type: CandidateDto })
  decideCandidate(
    @CurrentTransaction() ctx: CriticalContext,
    @Param('id') candidate: string,
    @Body() dto: DecideCandidateDto,
  ) {
    return this.candidates.decide(ctx, candidate, dto);
  }
}

@RequireRole('DIRECTOR', 'MANAGER')
@RequireMfa()
@ApiTags('Onboarding')
@ApiCookieAuth('sessionCookie')
@ApiResponse({ status: 403, type: ApiError })
@Controller('api/v1')
export class OnboardingController {
  constructor(
    private readonly executors: ExecutorsService,
    private readonly candidates: CandidatesService,
  ) {}

  @Get('teacher-candidates')
  @Header('Cache-Control', NO_STORE)
  @ApiOperation({
    operationId: 'listTeacherCandidates',
    summary: 'Candidates: own ones for a manager, all for the director',
  })
  @ApiOkResponse({ type: CandidatesDto })
  list(@CurrentAccount() actor: AccountContext, @Query() query: CandidatesQueryDto) {
    return this.candidates.list(actor, query.status);
  }

  @Post('teacher-candidates')
  @command('candidate.create', 'TeacherCandidate')
  @ApiOperation({ operationId: 'createTeacherCandidate', summary: 'Start checking a candidate' })
  @ApiOkResponse({ type: CandidateDto })
  create(@CurrentTransaction() ctx: CriticalContext, @Body() dto: CreateCandidateDto) {
    return this.candidates.create(ctx, dto);
  }

  @Post('teacher-candidates/:id/steps')
  @command('candidate.step', 'TeacherCandidate')
  @id('id')
  @ApiOperation({
    operationId: 'recordCandidateStep',
    summary: 'Record the check of papers, the interview or the demo lesson',
  })
  @ApiOkResponse({ type: CandidateDto })
  step(
    @CurrentTransaction() ctx: CriticalContext,
    @Param('id') candidate: string,
    @Body() dto: RecordCandidateStepDto,
  ) {
    return this.candidates.step(ctx, candidate, dto);
  }

  @Get('teachers/:id/onboarding')
  @Header('Cache-Control', NO_STORE)
  @id('id')
  @ApiOperation({
    operationId: 'getTeacherOnboarding',
    summary: 'Standing, account, contract, rules and what is missing for the admission',
  })
  @ApiOkResponse({ type: TeacherOnboardingDto })
  @ApiResponse({ status: 404, type: ApiError })
  view(@CurrentAccount() actor: AccountContext, @Param('id') teacher: string) {
    return this.executors.view(actor, teacher);
  }

  @Post('teachers/:id/executor-statuses')
  @command('executor-status.submit', 'TeacherExecutorStatus')
  @id('id')
  @ApiOperation({
    operationId: 'submitExecutorStatus',
    summary: 'Prepare the standing for a check',
  })
  @ApiOkResponse({ type: ExecutorStatusDto })
  submitStatus(
    @CurrentTransaction() ctx: CriticalContext,
    @Param('id') teacher: string,
    @Body() dto: SubmitExecutorStatusDto,
  ) {
    return this.executors.staffSubmit(ctx, teacher, () =>
      this.executors.submitStatus(ctx, teacher, dto),
    );
  }

  @Post('teachers/:id/requisites')
  @command('requisites.submit', 'TeacherRequisites')
  @id('id')
  @ApiOperation({ operationId: 'submitRequisites', summary: 'Prepare a bank account for a check' })
  @ApiOkResponse({ type: RequisitesDto })
  submitRequisites(
    @CurrentTransaction() ctx: CriticalContext,
    @Param('id') teacher: string,
    @Body() dto: SubmitRequisitesDto,
  ) {
    return this.executors.staffSubmit(ctx, teacher, () =>
      this.executors.submitRequisites(ctx, teacher, dto),
    );
  }

  @Get('teachers/:id/executor-statuses/:statusId/document')
  @Header('Cache-Control', NO_STORE)
  @id('id')
  @id('statusId')
  @ApiOperation({
    operationId: 'getExecutorStatusDocumentUrl',
    summary: 'Short-lived address of the paper about the standing; every issue is logged',
  })
  @ApiOkResponse({ type: ContractDocumentUrlDto })
  @ApiResponse({ status: 404, type: ApiError })
  statusDocument(
    @Req() req: HttpRequest,
    @Param('id') teacher: string,
    @Param('statusId') status: string,
  ) {
    return this.executors.document(
      req.account!,
      req.requestId!,
      async (tx) =>
        (
          await tx.teacherExecutorStatus.findFirst({
            where: { id: uuid(status), teacher_id: uuid(teacher) },
          })
        )?.document_id,
      teacher,
    );
  }
}

@TeacherRoute()
@Controller('api/v1/teacher/onboarding')
export class TeacherOnboardingController {
  constructor(private readonly executors: ExecutorsService) {}

  @Get()
  @Header('Cache-Control', NO_STORE)
  @ApiOperation({
    operationId: 'getOwnOnboarding',
    summary: "The teacher's own standing, account, rules and admission",
  })
  @ApiOkResponse({ type: TeacherOnboardingDto })
  view(@Req() req: TeacherRequest) {
    return this.executors.view(req.account!, req.teacherCtx!.teacherId, true);
  }

  @Post('executor-status')
  @command('teacher.executor-status.submit', 'TeacherExecutorStatus')
  @ApiOperation({ operationId: 'submitOwnExecutorStatus', summary: 'Send the own standing' })
  @ApiOkResponse({ type: ExecutorStatusDto })
  submitStatus(
    @Req() req: TeacherRequest,
    @CurrentTransaction() ctx: CriticalContext,
    @Body() dto: SubmitExecutorStatusDto,
  ) {
    return this.executors.submitStatus(ctx, req.teacherCtx!.teacherId, dto);
  }

  @Post('requisites')
  @command('teacher.requisites.submit', 'TeacherRequisites')
  @ApiOperation({ operationId: 'submitOwnRequisites', summary: 'Send the own bank account' })
  @ApiOkResponse({ type: RequisitesDto })
  submitRequisites(
    @Req() req: TeacherRequest,
    @CurrentTransaction() ctx: CriticalContext,
    @Body() dto: SubmitRequisitesDto,
  ) {
    return this.executors.submitRequisites(ctx, req.teacherCtx!.teacherId, dto);
  }

  @Post('requisites/:requisitesId/confirm')
  @command('teacher.requisites.confirm', 'TeacherRequisites')
  @id('requisitesId')
  @ApiOperation({
    operationId: 'confirmOwnRequisites',
    summary: 'Confirm an account that the staff has prepared',
  })
  @ApiOkResponse({ type: RequisitesDto })
  confirmRequisites(
    @Req() req: TeacherRequest,
    @CurrentTransaction() ctx: CriticalContext,
    @Param('requisitesId') requisites: string,
  ) {
    return this.executors.confirmRequisites(ctx, req.teacherCtx!.teacherId, requisites);
  }

  @Post('rules/:revisionId/accept')
  @command('teacher.rules.accept', 'TermsAcceptance')
  @id('revisionId')
  @ApiOperation({ operationId: 'acceptTeacherRules', summary: 'Accept the current rules' })
  @ApiOkResponse({ type: TermsAcceptanceDto })
  accept(
    @Req() req: TeacherRequest,
    @CurrentTransaction() ctx: CriticalContext,
    @Param('revisionId') revision: string,
    @Body() dto: AcceptRulesDto,
  ) {
    return this.executors.acceptRules(ctx, req.teacherCtx!.teacherId, revision, dto);
  }

  @Get('rules/:revisionId/document')
  @Header('Cache-Control', NO_STORE)
  @id('revisionId')
  @ApiOperation({ operationId: 'getTeacherRulesUrl', summary: 'Short-lived address of the rules' })
  @ApiOkResponse({ type: ContractDocumentUrlDto })
  @ApiResponse({ status: 404, type: ApiError })
  document(@Req() req: TeacherRequest, @Param('revisionId') revision: string) {
    return this.executors.document(
      req.account!,
      req.requestId!,
      async (tx) =>
        (
          await tx.contractRevision.findFirst({
            where: { id: uuid(revision), kind: 'TEACHER_RULES' },
          })
        )?.document_id,
    );
  }
}
