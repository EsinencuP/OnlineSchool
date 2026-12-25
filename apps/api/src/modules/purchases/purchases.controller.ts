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
import {
  AllocateReceiptDto,
  ApproveHalfDto,
  CreatePurchaseDto,
  FamilyReceiptDto,
  FamilyReceiptPageDto,
  MoveRestDto,
  OpenQuestionDto,
  PlanListDto,
  PlansQueryDto,
  PurchaseDto,
  PurchasePageDto,
  PurchasesQueryDto,
  ReceiptReasonDto,
  ReceiptsQueryDto,
  RegisterReceiptDto,
  ResolveQuestionDto,
} from './purchases.dto.js';
import { PurchasesService } from './purchases.service.js';

const NO_STORE = 'private, no-store';
const byId = () => ApiParam({ name: 'id', type: String, format: 'uuid' });
const command = (
  type: string,
  resourceType: string,
  operationId: string,
  summary: string,
  response: typeof PurchaseDto | typeof FamilyReceiptDto,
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
@ApiTags('Purchases')
@ApiCookieAuth('sessionCookie')
@ApiResponse({ status: 403, type: ApiError })
@Controller('api/v1')
export class PurchasesController {
  constructor(private readonly purchases: PurchasesService) {}

  @Get('purchases')
  @Header('Cache-Control', NO_STORE)
  @ApiOperation({ operationId: 'listPurchases', summary: 'Lessons families buy from teachers' })
  @ApiOkResponse({ type: PurchasePageDto })
  list(@CurrentAccount() actor: AccountContext, @Query() query: PurchasesQueryDto) {
    return this.purchases.list(actor, query);
  }
  @Get('purchases/plans')
  @Header('Cache-Control', NO_STORE)
  @ApiOperation({
    operationId: 'listPurchasePlans',
    summary: 'Plans on sale today for the subject of this pupil',
  })
  @ApiOkResponse({ type: PlanListDto })
  @ApiResponse({ status: 404, type: ApiError })
  plans(@CurrentAccount() actor: AccountContext, @Query() query: PlansQueryDto) {
    return this.purchases.plans(actor, query.enrollmentId);
  }
  @Get('purchases/:id')
  @Header('Cache-Control', NO_STORE)
  @byId()
  @ApiOperation({ operationId: 'getPurchase', summary: 'One purchase with its money and lessons' })
  @ApiOkResponse({ type: PurchaseDto })
  @ApiResponse({ status: 404, type: ApiError })
  get(@CurrentAccount() actor: AccountContext, @Param('id') id: string) {
    return this.purchases.get(actor, id);
  }
  @Post('purchases')
  @command(
    'purchase.create',
    'Subscription',
    'createPurchase',
    'Agree a plan with the family; needs a contract with the teacher and a checked teacher',
    PurchaseDto,
  )
  create(@CurrentTransaction() ctx: CriticalContext, @Body() body: CreatePurchaseDto) {
    return this.purchases.create(ctx, body);
  }
  @Post('purchases/:id/close')
  @byId()
  @command(
    'purchase.close',
    'Subscription',
    'closePurchase',
    'Close a purchase nobody paid for',
    PurchaseDto,
  )
  close(@CurrentTransaction() ctx: CriticalContext, @Param('id') id: string) {
    return this.purchases.close(ctx, id);
  }
  @Post('purchases/:id/receipts')
  @byId()
  @command(
    'purchase.receipt.register',
    'PaymentReceipt',
    'registerFamilyReceipt',
    'Attach the receipt of a transfer to the teacher',
    FamilyReceiptDto,
  )
  register(
    @CurrentTransaction() ctx: CriticalContext,
    @Param('id') id: string,
    @Body() body: RegisterReceiptDto,
  ) {
    return this.purchases.register(ctx, id, body);
  }
  @Post('purchases/:id/rest-date')
  @byId()
  @command(
    'purchase.half.move',
    'Subscription',
    'moveRestDate',
    'Agree another day for the rest of the price',
    PurchaseDto,
  )
  moveRest(
    @CurrentTransaction() ctx: CriticalContext,
    @Param('id') id: string,
    @Body() body: MoveRestDto,
  ) {
    return this.purchases.moveRest(ctx, id, body.restDueOn);
  }

  @Get('family-receipts')
  @Header('Cache-Control', NO_STORE)
  @ApiOperation({ operationId: 'listFamilyReceipts', summary: 'Receipts of transfers to teachers' })
  @ApiOkResponse({ type: FamilyReceiptPageDto })
  receipts(@CurrentAccount() actor: AccountContext, @Query() query: ReceiptsQueryDto) {
    return this.purchases.receipts(actor, query);
  }
  @Get('family-receipts/:id/document')
  @Header('Cache-Control', NO_STORE)
  @byId()
  @ApiOperation({
    operationId: 'getFamilyReceiptDocumentUrl',
    summary: 'Short-lived address of the receipt file; every issue is logged',
  })
  @ApiOkResponse({ type: ContractDocumentUrlDto })
  @ApiResponse({ status: 404, type: ApiError })
  document(@Req() req: HttpRequest, @Param('id') id: string) {
    return this.purchases.documentUrl(req.account!, req.requestId!, id);
  }
  @Post('family-receipts/:id/verify')
  @byId()
  @command(
    'purchase.receipt.verify',
    'PaymentReceipt',
    'verifyFamilyReceipt',
    'The receipt is clear: count the money and open the lessons at once',
    FamilyReceiptDto,
  )
  verify(@CurrentTransaction() ctx: CriticalContext, @Param('id') id: string) {
    return this.purchases.verify(ctx, id);
  }
  @Post('family-receipts/:id/allocate')
  @byId()
  @command(
    'purchase.receipt.allocate',
    'PaymentReceipt',
    'allocateFamilyReceipt',
    'Use what is left on a receipt for another purchase from the same teacher',
    FamilyReceiptDto,
  )
  allocate(
    @CurrentTransaction() ctx: CriticalContext,
    @Param('id') id: string,
    @Body() body: AllocateReceiptDto,
  ) {
    return this.purchases.allocate(ctx, id, body);
  }
  @Post('family-receipts/:id/question')
  @byId()
  @command(
    'purchase.receipt.ask',
    'PaymentReceipt',
    'questionFamilyReceipt',
    'Something is wrong with the receipt: lessons stay closed until it is answered',
    FamilyReceiptDto,
  )
  ask(
    @CurrentTransaction() ctx: CriticalContext,
    @Param('id') id: string,
    @Body() body: OpenQuestionDto,
  ) {
    return this.purchases.ask(ctx, id, body);
  }
  @Post('family-receipts/:id/question/escalate')
  @byId()
  @command(
    'purchase.receipt.escalate',
    'PaymentReceipt',
    'escalateFamilyReceipt',
    'Hand the question over to the director',
    FamilyReceiptDto,
  )
  escalate(@CurrentTransaction() ctx: CriticalContext, @Param('id') id: string) {
    return this.purchases.escalate(ctx, id);
  }
  @Post('family-receipts/:id/question/answer')
  @byId()
  @command(
    'purchase.receipt.answer',
    'PaymentReceipt',
    'answerFamilyReceipt',
    'Close the question: the receipt is clear or is not counted',
    FamilyReceiptDto,
  )
  answer(
    @CurrentTransaction() ctx: CriticalContext,
    @Param('id') id: string,
    @Body() body: ResolveQuestionDto,
  ) {
    return this.purchases.answer(ctx, id, body);
  }
}

@DirectorRoute()
@RequireVerifiedMfa()
@Controller('api/v1/director')
export class DirectorPurchasesController {
  constructor(private readonly purchases: PurchasesService) {}

  @Post('purchases/:id/half')
  @byId()
  @command(
    'director.purchase.half',
    'Subscription',
    'approveHalfPayment',
    'Open half of the lessons after half of the price; once per purchase',
    PurchaseDto,
  )
  half(
    @CurrentTransaction() ctx: CriticalContext,
    @Param('id') id: string,
    @Body() body: ApproveHalfDto,
  ) {
    return this.purchases.approveHalf(ctx, id, body);
  }
  @Post('family-receipts/:id/revoke')
  @byId()
  @command(
    'director.purchase.receipt.revoke',
    'PaymentReceipt',
    'revokeFamilyReceipt',
    'The money did not come or went back: close the unused lessons',
    FamilyReceiptDto,
  )
  revoke(
    @CurrentTransaction() ctx: CriticalContext,
    @Param('id') id: string,
    @Body() body: ReceiptReasonDto,
  ) {
    return this.purchases.revoke(ctx, id, body.reason);
  }
}
