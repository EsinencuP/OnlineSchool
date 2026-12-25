import { SetMetadata } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import { STRICT_INPUT_DTO } from '../../../openapi/dto-validation.pipe.js';

const MONTH = /^20\d{2}-(?:0[1-9]|1[0-2])$/;
export const COMMISSION_REASONS = [
  'LESSON',
  'LATE_CANCELLATION',
  'NO_SHOW',
  'TEACHER_FAULT',
] as const;
export const SHARE_BASES = [
  'POINTS_LINEAR',
  'INDIVIDUAL_PROMISE',
  'FIXED_LATE_CANCELLATION',
] as const;

@SetMetadata(STRICT_INPUT_DTO, true)
export class CommissionMonthQueryDto {
  @ApiPropertyOptional({ pattern: MONTH.source, description: 'Leave out for the current month' })
  @IsOptional()
  @Matches(MONTH)
  month?: string;
}
@SetMetadata(STRICT_INPUT_DTO, true)
export class CommissionQueryDto extends CommissionMonthQueryDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID() teacherId!: string;
}
@SetMetadata(STRICT_INPUT_DTO, true)
export class CorrectPointsDto {
  @ApiProperty({ pattern: MONTH.source }) @Matches(MONTH) month!: string;
  @ApiProperty({ type: 'integer', minimum: 0, maximum: 600 })
  @IsInt()
  @Min(0)
  @Max(600)
  eligibleMonths!: number;
  @ApiProperty({ type: 'integer', minimum: 0, maximum: 1000 })
  @IsInt()
  @Min(0)
  @Max(1000)
  activeStudents!: number;
  @ApiProperty({ minLength: 5, maxLength: 500 }) @Length(5, 500) reason!: string;
}
@SetMetadata(STRICT_INPUT_DTO, true)
export class CorrectCommissionDto {
  @ApiProperty({ example: '120.00', description: 'What the commission has to be after the change' })
  @Matches(/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/)
  amount!: string;
  @ApiProperty({ minLength: 5, maxLength: 500 }) @Length(5, 500) reason!: string;
}

export class MonthPointsDto {
  @ApiProperty({ type: 'integer' }) version!: number;
  @ApiProperty({ type: 'integer', description: 'Full months of cooperation' })
  eligibleMonths!: number;
  @ApiProperty({ type: 'integer', description: 'Assigned pupils with paid lessons on the 1st' })
  activeStudents!: number;
  @ApiProperty({ type: 'integer', minimum: 0, maximum: 6 }) tenurePoints!: number;
  @ApiProperty({ type: 'integer', minimum: 0, maximum: 4 }) studentPoints!: number;
  @ApiProperty({ type: 'integer', minimum: 0, maximum: 10 }) points!: number;
  @ApiProperty({ type: String, description: 'Calculated share of one lesson' }) share!: string;
  @ApiProperty({ type: String, nullable: true, description: 'Why the points were corrected' })
  reason!: string | null;
  @ApiProperty({ format: 'date-time' }) calculatedAt!: string;
}
export class CommissionCorrectionDto {
  @ApiProperty({ type: String }) delta!: string;
  @ApiProperty() reason!: string;
  @ApiProperty({ format: 'date-time' }) at!: string;
}
export class CommissionLineDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'date-time' }) chargedAt!: string;
  @ApiProperty({ format: 'date-time' }) lessonAt!: string;
  @ApiProperty() studentName!: string;
  @ApiProperty() subjectName!: string;
  @ApiProperty({ enum: COMMISSION_REASONS }) reason!: (typeof COMMISSION_REASONS)[number];
  @ApiProperty({ type: 'integer', description: 'Number of the paid lesson in its purchase' })
  rightNumber!: number;
  @ApiProperty({ type: String }) price!: string;
  @ApiProperty({ type: 'integer' }) points!: number;
  @ApiProperty({ enum: SHARE_BASES }) shareBasis!: string;
  @ApiProperty({ type: String }) share!: string;
  @ApiProperty({ type: String, description: 'As it was first charged' }) charged!: string;
  @ApiProperty({ type: String, description: 'Now, with every correction' }) amount!: string;
  @ApiProperty() currency!: string;
  @ApiProperty() reversed!: boolean;
  @ApiProperty({ type: [CommissionCorrectionDto] }) corrections!: CommissionCorrectionDto[];
}
export class CommissionMonthDto {
  @ApiProperty() month!: string;
  @ApiProperty() teacherName!: string;
  @ApiProperty({ type: MonthPointsDto, nullable: true }) points!: MonthPointsDto | null;
  @ApiProperty({ type: String, description: 'Prices of the used lessons' }) price!: string;
  @ApiProperty({ type: String, description: 'Commission charged in the month' }) charged!: string;
  @ApiProperty({ type: String, description: 'Corrections made in the month' }) corrected!: string;
  @ApiProperty({ type: String }) total!: string;
  @ApiProperty({ type: [CommissionLineDto] }) lines!: CommissionLineDto[];
  @ApiProperty({ description: 'More than 500 lines: the sums cover all of them' })
  truncated!: boolean;
}
