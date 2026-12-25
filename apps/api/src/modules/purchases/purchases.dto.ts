import { SetMetadata } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { STRICT_INPUT_DTO } from '../../openapi/dto-validation.pipe.js';

export const PURCHASE_STATES = [
  'AWAITING_PAYMENT',
  'CHECKING',
  'PARTLY_PAID',
  'HALF_OPEN',
  'PAID',
  'CLOSED',
] as const;
export const RECEIPT_STATES = ['CHECKING', 'QUESTION', 'VERIFIED', 'REJECTED', 'REVOKED'] as const;
export const RECEIPT_QUESTIONS = [
  'UNCLEAR',
  'DUPLICATE',
  'FAKE',
  'OTHER_RECIPIENT',
  'DISPUTE',
] as const;
export const QUESTION_RESULTS = ['CLEARED', 'REJECTED'] as const;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const AMOUNT = /^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/;

@SetMetadata(STRICT_INPUT_DTO, true)
export class CreatePurchaseDto {
  @ApiProperty({ format: 'uuid', description: 'Subject of the pupil' })
  @IsUUID()
  enrollmentId!: string;
  @ApiProperty({ format: 'uuid', description: 'Plan from the price list' })
  @IsUUID()
  planId!: string;
  @ApiProperty({ format: 'uuid', description: 'The teacher the family pays' })
  @IsUUID()
  teacherId!: string;
}
@SetMetadata(STRICT_INPUT_DTO, true)
export class PurchasesQueryDto {
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() studentId?: string;
  @ApiPropertyOptional({ enum: ['OPEN', 'ALL'], description: 'OPEN: money is still expected' })
  @IsOptional()
  @IsIn(['OPEN', 'ALL'])
  scope?: 'OPEN' | 'ALL';
  @ApiPropertyOptional({ type: 'integer', minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  page?: number;
}
@SetMetadata(STRICT_INPUT_DTO, true)
export class ReceiptsQueryDto {
  @ApiPropertyOptional({ enum: RECEIPT_STATES })
  @IsOptional()
  @IsIn(RECEIPT_STATES)
  state?: (typeof RECEIPT_STATES)[number];
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() studentId?: string;
  @ApiPropertyOptional({ type: 'integer', minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  page?: number;
}
@SetMetadata(STRICT_INPUT_DTO, true)
export class RegisterReceiptDto {
  @ApiProperty({ format: 'uuid', description: 'Representative who made the transfer' })
  @IsUUID()
  payerId!: string;
  @ApiProperty({ example: '2800.00', pattern: AMOUNT.source })
  @Matches(AMOUNT)
  amount!: string;
  @ApiProperty({ format: 'date', description: 'Day of the transfer on the receipt' })
  @Matches(DAY)
  @IsDateString()
  paidOn!: string;
  @ApiProperty({ format: 'uuid', description: 'A checked RECEIPT file' })
  @IsUUID()
  documentId!: string;
  @ApiPropertyOptional({
    minLength: 3,
    maxLength: 100,
    description: 'Number of the bank operation; one operation is counted once per teacher',
  })
  @IsOptional()
  @Length(3, 100)
  bankOperationRef?: string;
}
@SetMetadata(STRICT_INPUT_DTO, true)
export class AllocateReceiptDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID() purchaseId!: string;
  @ApiProperty({ example: '350.00', pattern: AMOUNT.source }) @Matches(AMOUNT) amount!: string;
}
@SetMetadata(STRICT_INPUT_DTO, true)
export class OpenQuestionDto {
  @ApiProperty({ enum: RECEIPT_QUESTIONS })
  @IsIn(RECEIPT_QUESTIONS)
  kind!: (typeof RECEIPT_QUESTIONS)[number];
  @ApiProperty({ minLength: 5, maxLength: 500 }) @Length(5, 500) note!: string;
}
@SetMetadata(STRICT_INPUT_DTO, true)
export class ResolveQuestionDto {
  @ApiProperty({ enum: QUESTION_RESULTS, description: 'REJECTED: the receipt is not counted' })
  @IsIn(QUESTION_RESULTS)
  result!: (typeof QUESTION_RESULTS)[number];
  @ApiProperty({ minLength: 5, maxLength: 500 }) @Length(5, 500) note!: string;
}
@SetMetadata(STRICT_INPUT_DTO, true)
export class ReceiptReasonDto {
  @ApiProperty({ minLength: 5, maxLength: 500 }) @Length(5, 500) reason!: string;
}
@SetMetadata(STRICT_INPUT_DTO, true)
export class ApproveHalfDto {
  @ApiProperty({ format: 'date', description: 'Day by which the family pays the rest' })
  @Matches(DAY)
  @IsDateString()
  restDueOn!: string;
  @ApiProperty({ minLength: 5, maxLength: 500 }) @Length(5, 500) reason!: string;
}
@SetMetadata(STRICT_INPUT_DTO, true)
export class MoveRestDto {
  @ApiProperty({ format: 'date' }) @Matches(DAY) @IsDateString() restDueOn!: string;
}

export class NamedDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
}
export class ReceiptQuestionDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: RECEIPT_QUESTIONS }) kind!: (typeof RECEIPT_QUESTIONS)[number];
  @ApiProperty() note!: string;
  @ApiProperty() openedBy!: string;
  @ApiProperty({ format: 'date-time' }) openedAt!: string;
  @ApiProperty({ description: 'Only a director can answer it' }) directorRequired!: boolean;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) resolvedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) resolution!: string | null;
}
export class ReceiptRevocationDto {
  @ApiProperty() reason!: string;
  @ApiProperty({ format: 'date-time' }) revokedAt!: string;
  @ApiProperty({ type: 'integer', description: 'Unused lessons that were closed' })
  retiredLessons!: number;
  @ApiProperty({ type: 'integer', description: 'Lessons used before; their history stays' })
  usedLessons!: number;
}
export class ReceiptAllocationDto {
  @ApiProperty({ format: 'uuid' }) purchaseId!: string;
  @ApiProperty() planCode!: string;
  @ApiProperty({ type: String }) amount!: string;
  @ApiProperty() counted!: boolean;
}
export class FamilyReceiptDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: RECEIPT_STATES }) state!: (typeof RECEIPT_STATES)[number];
  @ApiProperty({ type: NamedDto }) student!: NamedDto;
  @ApiProperty({ type: NamedDto }) teacher!: NamedDto;
  @ApiProperty({ type: NamedDto }) payer!: NamedDto;
  @ApiProperty({ type: String }) amount!: string;
  @ApiProperty() currency!: string;
  @ApiProperty({ format: 'date' }) paidOn!: string;
  @ApiProperty({ type: String, nullable: true }) bankOperationRef!: string | null;
  @ApiProperty({ description: 'Beneficiary the family was given' }) beneficiaryName!: string;
  @ApiProperty({ description: 'Last digits of the account' }) accountEnd!: string;
  @ApiProperty() registeredBy!: string;
  @ApiProperty({ format: 'date-time' }) registeredAt!: string;
  @ApiProperty({ type: String, nullable: true }) verifiedBy!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) verifiedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) rejectionReason!: string | null;
  @ApiProperty({ type: [ReceiptAllocationDto] }) allocations!: ReceiptAllocationDto[];
  @ApiProperty({
    type: String,
    description: 'Paid to the teacher but not used for lessons: the teacher owes it to the family',
  })
  unallocated!: string;
  @ApiProperty({ type: [ReceiptQuestionDto] }) questions!: ReceiptQuestionDto[];
  @ApiProperty({ type: ReceiptRevocationDto, nullable: true })
  revocation!: ReceiptRevocationDto | null;
  @ApiProperty({
    type: 'integer',
    description: 'Other receipts to this teacher with the same sum within three days; only a hint',
  })
  similar!: number;
}
export class FamilyReceiptPageDto {
  @ApiProperty({ type: [FamilyReceiptDto] }) items!: FamilyReceiptDto[];
  @ApiProperty({ type: 'integer' }) total!: number;
  @ApiProperty({ type: 'integer' }) page!: number;
  @ApiProperty({ type: 'integer' }) pageSize!: number;
}
export class PurchaseRequisitesDto {
  @ApiProperty() beneficiaryName!: string;
  @ApiProperty() accountNumber!: string;
  @ApiProperty() bankName!: string;
}
export class HalfPaymentDto {
  @ApiProperty({ format: 'date' }) restDueOn!: string;
  @ApiProperty() reason!: string;
  @ApiProperty({ format: 'date-time' }) approvedAt!: string;
  @ApiProperty() overdue!: boolean;
}
@SetMetadata(STRICT_INPUT_DTO, true)
export class PlansQueryDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID() enrollmentId!: string;
}
export class PlanDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() code!: string;
  @ApiProperty({ type: 'integer' }) lessons!: number;
  @ApiProperty({ type: 'integer', nullable: true }) lessonMinutes!: number | null;
  @ApiProperty({ type: 'integer', nullable: true }) durationDays!: number | null;
  @ApiProperty({ type: String }) lessonPrice!: string;
  @ApiProperty({ type: String }) price!: string;
  @ApiProperty() currency!: string;
}
export class PlanListDto {
  @ApiProperty({ type: [PlanDto] }) items!: PlanDto[];
}
export class PurchaseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: PURCHASE_STATES }) state!: (typeof PURCHASE_STATES)[number];
  @ApiProperty({ type: NamedDto }) student!: NamedDto;
  @ApiProperty({ type: NamedDto }) subject!: NamedDto;
  @ApiProperty({ type: NamedDto }) teacher!: NamedDto;
  @ApiProperty({ format: 'uuid' }) enrollmentId!: string;
  @ApiProperty({ format: 'uuid' }) contractId!: string;
  @ApiProperty() planCode!: string;
  @ApiProperty({ type: 'integer' }) lessons!: number;
  @ApiProperty({ type: String }) listLessonPrice!: string;
  @ApiProperty({ type: String }) lessonPrice!: string;
  @ApiProperty({ type: String }) price!: string;
  @ApiProperty() currency!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: String, description: 'Checked money only' }) paid!: string;
  @ApiProperty({ type: String }) due!: string;
  @ApiProperty({ type: 'integer', description: 'Lessons opened so far' }) opened!: number;
  @ApiProperty({ type: 'integer', description: 'Opened and not used' }) remaining!: number;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) expiresAt!: string | null;
  @ApiProperty({
    type: PurchaseRequisitesDto,
    nullable: true,
    description: 'Null until the teacher passed both checks: nothing may be paid then',
  })
  requisites!: PurchaseRequisitesDto | null;
  @ApiProperty({ type: HalfPaymentDto, nullable: true }) half!: HalfPaymentDto | null;
  @ApiProperty({ type: [FamilyReceiptDto] }) receipts!: FamilyReceiptDto[];
}
export class PurchasePageDto {
  @ApiProperty({ type: [PurchaseDto] }) items!: PurchaseDto[];
  @ApiProperty({ type: 'integer' }) total!: number;
  @ApiProperty({ type: 'integer' }) page!: number;
  @ApiProperty({ type: 'integer' }) pageSize!: number;
}
