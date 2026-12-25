import { SetMetadata } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsUUID, Length, Matches } from 'class-validator';
import { STRICT_INPUT_DTO } from '../../openapi/dto-validation.pipe.js';

export const SUBJECT_STATES = ['ACTIVE', 'PAUSED', 'ENDED'] as const;
export const SUBJECT_EVENTS = ['PAUSED', 'FINISHED', 'RETURNED'] as const;
export const REMAINDERS = ['KEEP', 'REFUND'] as const;

@SetMetadata(STRICT_INPUT_DTO, true)
export class PupilSubjectsQueryDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID() studentId!: string;
}
@SetMetadata(STRICT_INPUT_DTO, true)
export class ReturnSubjectDto {
  @ApiProperty({ minLength: 5, maxLength: 500 }) @Length(5, 500) reason!: string;
}
@SetMetadata(STRICT_INPUT_DTO, true)
export class PauseSubjectDto extends ReturnSubjectDto {
  @ApiPropertyOptional({
    format: 'date',
    description: 'Expected return: the manager gets a task on this day',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  returnOn?: string;
  @ApiPropertyOptional({
    default: false,
    description: 'Without it a subject with booked lessons is refused and nothing changes',
  })
  @IsOptional()
  @IsBoolean()
  cancelLessons?: boolean;
}
@SetMetadata(STRICT_INPUT_DTO, true)
export class FinishSubjectDto extends ReturnSubjectDto {
  @ApiPropertyOptional({ default: false }) @IsOptional() @IsBoolean() cancelLessons?: boolean;
  @ApiPropertyOptional({
    enum: REMAINDERS,
    description:
      'Required when paid lessons are left. KEEP: they wait for a return until they expire; REFUND: a refund task opens',
  })
  @IsOptional()
  @IsIn(REMAINDERS)
  remainder?: (typeof REMAINDERS)[number];
}
export class SubjectTeacherDto {
  @ApiProperty({ format: 'uuid' }) assignmentId!: string;
  @ApiProperty({ format: 'uuid' }) teacherId!: string;
  @ApiProperty() fullName!: string;
  @ApiProperty({ format: 'date-time' }) since!: string;
}
export class SubjectEventDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: SUBJECT_EVENTS }) kind!: (typeof SUBJECT_EVENTS)[number];
  @ApiProperty() reason!: string;
  @ApiProperty({ format: 'date-time' }) at!: string;
  @ApiProperty() author!: string;
  @ApiProperty({ type: String, format: 'date', nullable: true }) returnOn!: string | null;
  @ApiProperty({ type: 'integer' }) remainingLessons!: number;
  @ApiProperty({ enum: REMAINDERS, nullable: true, type: String })
  remainder!: (typeof REMAINDERS)[number] | null;
  @ApiProperty({ type: 'integer' }) cancelledLessons!: number;
}
export class PupilSubjectDto {
  @ApiProperty({ format: 'uuid' }) enrollmentId!: string;
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty({ format: 'uuid' }) subjectId!: string;
  @ApiProperty() subject!: string;
  @ApiProperty({ enum: SUBJECT_STATES }) state!: (typeof SUBJECT_STATES)[number];
  @ApiProperty({ format: 'date-time' }) since!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) endedAt!: string | null;
  @ApiProperty({ type: 'integer', description: 'Paid lessons that are not used and not expired' })
  remainingLessons!: number;
  @ApiProperty({ type: 'integer' }) bookedLessons!: number;
  @ApiProperty({ type: [SubjectTeacherDto] }) teachers!: SubjectTeacherDto[];
  @ApiProperty({ type: [SubjectEventDto], description: 'Newest first' })
  history!: SubjectEventDto[];
}
export class PupilSubjectListDto {
  @ApiProperty({ type: [PupilSubjectDto] }) items!: PupilSubjectDto[];
}
export const ARCHIVE_BLOCKERS = ['SUBJECTS', 'LESSONS', 'RECEIPTS', 'TASKS', 'LEAD'] as const;
export type ArchiveBlocker = (typeof ARCHIVE_BLOCKERS)[number];
export class ArchiveEventDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: ['ARCHIVED', 'RESTORED'] }) kind!: 'ARCHIVED' | 'RESTORED';
  @ApiProperty() reason!: string;
  @ApiProperty({ format: 'date-time' }) at!: string;
  @ApiProperty() author!: string;
}
export class PupilArchiveDto {
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) archivedAt!: string | null;
  @ApiProperty({
    enum: ARCHIVE_BLOCKERS,
    isArray: true,
    description:
      'What to close first: subjects, lessons without a result, unchecked receipts, tasks, the open lead',
  })
  blockers!: ArchiveBlocker[];
  @ApiProperty({ type: [ArchiveEventDto] }) history!: ArchiveEventDto[];
}
