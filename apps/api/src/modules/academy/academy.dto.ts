import { SetMetadata } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SUBJECT_CATEGORIES } from '@online-school/shared';
import type { SubjectCategory } from '@online-school/shared';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsInt,
  IsOptional,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { STRICT_INPUT_DTO } from '../../openapi/dto-validation.pipe.js';

const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;

export class SubjectItemDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: SUBJECT_CATEGORIES, nullable: true }) category!: SubjectCategory | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) closedAt!: string | null;
  @ApiProperty({ type: 'integer', description: 'Pupils who study it now' }) pupils!: number;
}
export class SubjectsDto {
  @ApiProperty({ type: [SubjectItemDto] }) items!: SubjectItemDto[];
}
@SetMetadata(STRICT_INPUT_DTO, true)
export class SubjectStateDto {
  @ApiProperty({ description: 'false closes the subject for new pupils only' })
  @IsBoolean()
  open!: boolean;
}

@SetMetadata(STRICT_INPUT_DTO, true)
export class WorkingDayDto {
  @ApiProperty({ minimum: 1, maximum: 7, description: 'Monday is 1' })
  @IsInt()
  @Min(1)
  @Max(7)
  day!: number;
  @ApiProperty({ example: '09:00' }) @Matches(HH_MM) opens!: string;
  @ApiProperty({ example: '20:00' }) @Matches(HH_MM) closes!: string;
}
@SetMetadata(STRICT_INPUT_DTO, true)
export class PublishHoursDto {
  @ApiProperty({ type: [WorkingDayDto], description: 'Days that are not listed are days off' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @ValidateNested({ each: true })
  @Type(() => WorkingDayDto)
  days!: WorkingDayDto[];
  @ApiPropertyOptional({ format: 'date-time', description: 'Now when omitted; never the past' })
  @IsOptional()
  @IsDateString()
  validFrom?: string;
  @ApiProperty({ minLength: 5, maxLength: 500 }) @Length(5, 500) basis!: string;
}
export class HoursVersionDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ type: [WorkingDayDto] }) days!: WorkingDayDto[];
  @ApiProperty({ format: 'date-time' }) validFrom!: string;
  @ApiProperty() basis!: string;
  @ApiProperty({ enum: ['SCHEDULED', 'ACTIVE', 'ENDED'] }) status!: string;
}
export class HoursVersionsDto {
  @ApiProperty({ type: [HoursVersionDto], description: 'Newest first' }) items!: HoursVersionDto[];
}
export class AcademyDto {
  @ApiProperty({ type: String, nullable: true, description: 'Legal name in force now' })
  operator!: string | null;
  @ApiProperty() timezone!: string;
  @ApiProperty({ type: [WorkingDayDto], description: 'Empty until the director sets the hours' })
  hours!: WorkingDayDto[];
}
