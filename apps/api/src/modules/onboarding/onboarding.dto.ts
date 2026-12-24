import { SetMetadata } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
} from 'class-validator';
import { STRICT_INPUT_DTO } from '../../openapi/dto-validation.pipe.js';

export const PAPER_DECISIONS = ['VERIFIED', 'REJECTED'] as const;
export const PAPER_STATES = ['PENDING', 'VERIFIED', 'REJECTED', 'REPLACED'] as const;
export const CANDIDATE_STEPS = ['DOCUMENTS', 'INTERVIEW', 'DEMO_LESSON'] as const;
export const CANDIDATE_DECISIONS = ['ACCEPTED', 'REJECTED'] as const;
export const ADMISSION_NEEDS = [
  'EXECUTOR_STATUS',
  'REQUISITES',
  'CONTRACT',
  'RULES',
  'SECOND_FACTOR',
] as const;
const INSTANT = /(?:Z|[+-]\d{2}:\d{2})$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

@SetMetadata(STRICT_INPUT_DTO, true)
export class SubmitExecutorStatusDto {
  @ApiProperty({ minLength: 2, maxLength: 100, description: 'How the teacher is registered' })
  @Length(2, 100)
  legalForm!: string;
  @ApiProperty({ minLength: 2, maxLength: 200, description: 'The registered kind of activity' })
  @Length(2, 200)
  activity!: string;
  @ApiPropertyOptional({ minLength: 2, maxLength: 40 })
  @IsOptional()
  @Length(2, 40)
  registrationNumber?: string;
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'A checked EXECUTOR_STATUS file uploaded by the staff',
  })
  @IsOptional()
  @IsUUID()
  documentId?: string;
}

@SetMetadata(STRICT_INPUT_DTO, true)
export class SubmitRequisitesDto {
  @ApiProperty({ minLength: 2, maxLength: 200 }) @Length(2, 200) beneficiaryName!: string;
  @ApiProperty({ description: 'IBAN; spaces are ignored' })
  @IsString()
  @Length(15, 42)
  accountNumber!: string;
  @ApiProperty({ minLength: 2, maxLength: 200 }) @Length(2, 200) bankName!: string;
}

@SetMetadata(STRICT_INPUT_DTO, true)
export class DecidePaperDto {
  @ApiProperty({ enum: PAPER_DECISIONS })
  @IsIn(PAPER_DECISIONS)
  decision!: (typeof PAPER_DECISIONS)[number];
  @ApiPropertyOptional({ minLength: 5, maxLength: 500, description: 'Required for a refusal' })
  @IsOptional()
  @Length(5, 500)
  reason?: string;
}

@SetMetadata(STRICT_INPUT_DTO, true)
export class DecideExecutorStatusDto extends DecidePaperDto {
  @ApiPropertyOptional({
    format: 'date',
    description: 'When the standing must be checked again; required when verified, up to a year',
  })
  @IsOptional()
  @Matches(DAY)
  @IsISO8601({ strict: true })
  checkDueOn?: string;
}

export class PaperAuthorDto {
  @ApiProperty() fullName!: string;
  @ApiProperty({ description: 'The teacher sent it from the own cabinet' }) teacher!: boolean;
}
class PaperDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: PAPER_STATES }) state!: (typeof PAPER_STATES)[number];
  @ApiProperty({ type: PaperAuthorDto }) submittedBy!: PaperAuthorDto;
  @ApiProperty({ format: 'date-time' }) submittedAt!: string;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) decidedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) decisionReason!: string | null;
}
export class ExecutorStatusDto extends PaperDto {
  @ApiProperty() legalForm!: string;
  @ApiProperty() activity!: string;
  @ApiProperty({ type: String, nullable: true }) registrationNumber!: string | null;
  @ApiProperty() hasDocument!: boolean;
  @ApiProperty({ type: String, nullable: true, format: 'date' }) checkDueOn!: string | null;
  @ApiProperty({ description: 'The check date has passed' }) overdue!: boolean;
}
export class RequisitesDto extends PaperDto {
  @ApiProperty({
    type: String,
    nullable: true,
    format: 'date-time',
    description: 'Without it an account prepared by the staff cannot be verified',
  })
  teacherConfirmedAt!: string | null;
  @ApiProperty() beneficiaryName!: string;
  @ApiProperty() accountNumber!: string;
  @ApiProperty() bankName!: string;
}

export class TeacherRulesDto {
  @ApiProperty({ format: 'uuid' }) revisionId!: string;
  @ApiProperty() revision!: string;
  @ApiProperty({ enum: ['ro', 'ru'] }) locale!: string;
  @ApiProperty({ type: String, nullable: true }) textSha256!: string | null;
  @ApiProperty({ type: [String] }) marks!: string[];
  @ApiProperty({ type: [String] }) requiredMarks!: string[];
  @ApiProperty({ description: 'The text can be opened' }) hasDocument!: boolean;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) acceptedAt!: string | null;
}

export class TeacherOnboardingDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() fullName!: string;
  @ApiProperty({ description: 'May get pupils and lessons' }) admitted!: boolean;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) admittedAt!: string | null;
  @ApiProperty({ enum: ADMISSION_NEEDS, isArray: true, description: 'What is still missing' })
  missing!: (typeof ADMISSION_NEEDS)[number][];
  @ApiProperty({ type: [ExecutorStatusDto] }) executorStatuses!: ExecutorStatusDto[];
  @ApiProperty({ type: [RequisitesDto] }) requisites!: RequisitesDto[];
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) contractId!: string | null;
  @ApiProperty({ type: [TeacherRulesDto] }) rules!: TeacherRulesDto[];
}

@SetMetadata(STRICT_INPUT_DTO, true)
export class AcceptRulesDto {
  @ApiPropertyOptional({
    description: 'The fingerprint of the text that was shown; required when the text has one',
  })
  @IsOptional()
  @Matches(/^[0-9a-f]{64}$/)
  textSha256?: string;
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(20)
  @ArrayUnique()
  @Matches(/^[a-z0-9_]{2,60}$/, { each: true })
  marks!: string[];
}

@SetMetadata(STRICT_INPUT_DTO, true)
export class AdmitTeacherDto {
  @ApiPropertyOptional({ minLength: 5, maxLength: 500 })
  @IsOptional()
  @Length(5, 500)
  note?: string;
}
export class TeacherAdmissionDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) teacherId!: string;
  @ApiProperty({ format: 'date-time' }) admittedAt!: string;
}

@SetMetadata(STRICT_INPUT_DTO, true)
export class CreateCandidateDto {
  @ApiProperty({ minLength: 2, maxLength: 200 }) @Length(2, 200) fullName!: string;
  @ApiProperty() @IsEmail() @MaxLength(254) email!: string;
  @ApiPropertyOptional() @IsOptional() @Matches(/^\+?[0-9 ()-]{5,40}$/) phone?: string;
  @ApiPropertyOptional({ minLength: 2, maxLength: 2000 })
  @IsOptional()
  @Length(2, 2000)
  experience?: string;
  @ApiProperty({ type: [String], format: 'uuid' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(16)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  subjectIds!: string[];
}
@SetMetadata(STRICT_INPUT_DTO, true)
export class RecordCandidateStepDto {
  @ApiProperty({ enum: CANDIDATE_STEPS })
  @IsIn(CANDIDATE_STEPS)
  step!: (typeof CANDIDATE_STEPS)[number];
  @ApiProperty() @IsBoolean() passed!: boolean;
  @ApiProperty({ minLength: 5, maxLength: 1000, description: 'No numbers of personal documents' })
  @Length(5, 1000)
  note!: string;
  @ApiProperty({ format: 'date-time' })
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(INSTANT)
  heldAt!: string;
}
@SetMetadata(STRICT_INPUT_DTO, true)
export class DecideCandidateDto {
  @ApiProperty({ enum: CANDIDATE_DECISIONS })
  @IsIn(CANDIDATE_DECISIONS)
  decision!: (typeof CANDIDATE_DECISIONS)[number];
  @ApiPropertyOptional({ minLength: 5, maxLength: 500, description: 'Required for a refusal' })
  @IsOptional()
  @Length(5, 500)
  reason?: string;
}
@SetMetadata(STRICT_INPUT_DTO, true)
export class CandidatesQueryDto {
  @ApiPropertyOptional({ enum: ['OPEN', ...CANDIDATE_DECISIONS] })
  @IsOptional()
  @IsIn(['OPEN', ...CANDIDATE_DECISIONS])
  status?: string;
}

export class CandidateStepDto {
  @ApiProperty({ enum: CANDIDATE_STEPS }) step!: string;
  @ApiProperty() passed!: boolean;
  @ApiProperty() note!: string;
  @ApiProperty({ format: 'date-time' }) heldAt!: string;
}
export class CandidateSubjectDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
}
export class CandidateDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() fullName!: string;
  @ApiProperty() email!: string;
  @ApiProperty({ type: String, nullable: true }) phone!: string | null;
  @ApiProperty({ type: String, nullable: true }) experience!: string | null;
  @ApiProperty({ type: [CandidateSubjectDto] }) subjects!: CandidateSubjectDto[];
  @ApiProperty({ enum: ['OPEN', ...CANDIDATE_DECISIONS] }) status!: string;
  @ApiProperty({ type: String, nullable: true }) decisionReason!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) decidedAt!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) teacherId!: string | null;
  @ApiProperty() responsibleName!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: [CandidateStepDto] }) steps!: CandidateStepDto[];
}
export class CandidatesDto {
  @ApiProperty({ type: [CandidateDto] }) items!: CandidateDto[];
}
