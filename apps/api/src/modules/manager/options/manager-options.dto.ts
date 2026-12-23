import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SUBJECT_CATEGORIES } from '@online-school/shared';
import type { SubjectCategory } from '@online-school/shared';
import { IsOptional, IsUUID } from 'class-validator';
import { SetMetadata } from '@nestjs/common';
import { STRICT_INPUT_DTO } from '../../../openapi/dto-validation.pipe.js';

@SetMetadata(STRICT_INPUT_DTO, true)
export class ManagerOptionsQueryDto {
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() studentId?: string;
}
export class ManagerNamedOptionDto {
  @ApiProperty() id!: string;
  @ApiProperty() label!: string;
}
export class ManagerSubjectOptionDto extends ManagerNamedOptionDto {
  @ApiProperty({ enum: SUBJECT_CATEGORIES, nullable: true }) category!: SubjectCategory | null;
}
export class ManagerPlanOptionDto extends ManagerSubjectOptionDto {
  @ApiProperty() price!: string;
  @ApiProperty() currency!: string;
  @ApiProperty({ type: 'integer' }) lessonCount!: number;
  @ApiProperty({ type: 'integer', nullable: true }) lessonMinutes!: number | null;
}
export class ManagerEnrollmentOptionDto extends ManagerSubjectOptionDto {
  @ApiProperty() subjectId!: string;
  @ApiProperty({ type: [ManagerNamedOptionDto] }) teachers!: ManagerNamedOptionDto[];
}
export class ManagerFinancialSubscriptionOptionDto extends ManagerNamedOptionDto {
  @ApiProperty() enrollmentId!: string;
  @ApiProperty() currency!: string;
  @ApiProperty({ format: 'date-time' }) startsAt!: string;
}
export class ManagerOptionsDto {
  @ApiProperty({ type: [ManagerNamedOptionDto] }) teachers!: ManagerNamedOptionDto[];
  @ApiProperty({ type: [ManagerNamedOptionDto] }) students!: ManagerNamedOptionDto[];
  @ApiProperty({ type: [ManagerSubjectOptionDto] }) subjects!: ManagerSubjectOptionDto[];
  @ApiProperty({ type: [ManagerPlanOptionDto] }) plans!: ManagerPlanOptionDto[];
  @ApiProperty({ type: [ManagerEnrollmentOptionDto] }) enrollments!: ManagerEnrollmentOptionDto[];
  @ApiProperty({ type: [ManagerFinancialSubscriptionOptionDto] })
  financialSubscriptions!: ManagerFinancialSubscriptionOptionDto[];
}
