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
import { ApiHeader, ApiOkResponse, ApiOperation, ApiParam, ApiResponse } from '@nestjs/swagger';
import type { CriticalContext } from '../../../core/http.js';
import {
  CriticalCommand,
  CurrentTransaction,
} from '../../../core/idempotency/idempotency.module.js';
import { RequireVerifiedMfa } from '../../../core/rbac/decorators.js';
import { ApiError } from '../../../openapi/dtos.js';
import { DirectorRoute } from '../../director/guards/director-route.decorator.js';
import { uuid } from '../../identity/input.js';
import type { TeacherRequest } from '../../teacher/context/teacher-context.js';
import { TeacherRoute } from '../../teacher/guards/teacher-route.decorator.js';
import { Decimal } from '../finance-common.js';
import { CommissionReadService, pointsView } from './commission-read.service.js';
import {
  CommissionMonthDto,
  CommissionMonthQueryDto,
  CommissionQueryDto,
  CorrectCommissionDto,
  CorrectPointsDto,
  MonthPointsDto,
} from './commission.dto.js';
import { CommissionService } from './commission.service.js';

const NO_STORE = 'private, no-store';
const command = (type: string, resourceType: string) =>
  applyDecorators(
    Header('Cache-Control', NO_STORE),
    ApiParam({ name: 'id', type: String, format: 'uuid' }),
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
export class DirectorCommissionController {
  constructor(
    private readonly commission: CommissionService,
    private readonly reads: CommissionReadService,
  ) {}
  @Get('commission')
  @Header('Cache-Control', NO_STORE)
  @ApiOperation({ operationId: 'getDirectorCommission', summary: 'Commission of one teacher' })
  @ApiOkResponse({ type: CommissionMonthDto })
  month(@Query() query: CommissionQueryDto) {
    return this.reads.month(query.teacherId, query.month);
  }
  @Post('teachers/:id/points')
  @command('director.teacher-points.correct', 'TeacherMonthPoints')
  @ApiOperation({
    operationId: 'correctTeacherPoints',
    summary: 'Correct the points of a month; commission already charged gets the difference',
  })
  @ApiOkResponse({ type: MonthPointsDto })
  async points(
    @CurrentTransaction() ctx: CriticalContext,
    @Param('id') id: string,
    @Body() body: CorrectPointsDto,
  ) {
    const { row } = await this.commission.correctPoints(ctx, uuid(id), body.month, {
      eligibleMonths: body.eligibleMonths,
      activeStudents: body.activeStudents,
      reason: body.reason.trim(),
    });
    return pointsView(row);
  }
  @Post('commission/:id/correct')
  @command('director.commission.correct', 'CommissionCharge')
  @ApiOperation({
    operationId: 'correctCommission',
    summary: 'Change one commission with a reason; the first record stays',
  })
  @ApiOkResponse({ type: CommissionMonthDto })
  async correct(
    @CurrentTransaction() ctx: CriticalContext,
    @Param('id') id: string,
    @Body() body: CorrectCommissionDto,
  ) {
    const charge = await this.commission.correct(
      ctx,
      uuid(id),
      new Decimal(body.amount),
      body.reason.trim(),
    );
    return this.reads.view(ctx.tx, charge.teacher_id);
  }
}

@TeacherRoute()
@Controller('api/v1/teacher/commission')
export class TeacherCommissionController {
  constructor(private readonly reads: CommissionReadService) {}
  @Get()
  @Header('Cache-Control', NO_STORE)
  @ApiOperation({ operationId: 'getTeacherCommission', summary: "The teacher's own commission" })
  @ApiOkResponse({ type: CommissionMonthDto })
  month(@Req() req: TeacherRequest, @Query() query: CommissionMonthQueryDto) {
    return this.reads.month(req.teacherCtx!.teacherId, query.month);
  }
}
