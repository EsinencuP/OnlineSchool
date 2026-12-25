import { SetMetadata } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { STRICT_INPUT_DTO } from '../../openapi/dto-validation.pipe.js';

export const CONTRACT_KINDS = [
  'TEACHER_OPERATOR',
  'TEACHER_FAMILY',
  'PLATFORM_TERMS',
  'DATA_CONSENT',
] as const;
/** TEACHER_RULES is accepted in the cabinet and never signed as a contract. */
export const REVISION_KINDS = [...CONTRACT_KINDS, 'TEACHER_RULES'] as const;
export const DOCUMENT_KINDS = ['CONTRACT', 'CONSENT', 'EXECUTOR_STATUS', 'RECEIPT'] as const;
export type ContractKindDto = (typeof CONTRACT_KINDS)[number];
export const CONTRACT_LOCALES = ['ro', 'ru'] as const;
export const DOCUMENT_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;
export const MAX_DOCUMENT_BYTES = 20971520;
const instant = { strict: true, strictSeparator: true };
const MARK = /^[a-z0-9_]{2,60}$/;
const INSTANT = /(?:Z|[+-]\d{2}:\d{2})$/;

@SetMetadata(STRICT_INPUT_DTO, true)
export class PublishOperatorVersionDto {
  @ApiProperty({ minLength: 2, maxLength: 200 }) @Length(2, 200) legalName!: string;
  @ApiProperty({ minLength: 2, maxLength: 100 }) @Length(2, 100) legalForm!: string;
  @ApiPropertyOptional({ minLength: 2, maxLength: 40, description: 'State registration number' })
  @IsOptional()
  @Length(2, 40)
  registrationNumber?: string;
  @ApiProperty({ format: 'date-time', description: 'Closes the previous version at this moment' })
  @IsISO8601(instant)
  @Matches(INSTANT)
  validFrom!: string;
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'The version this one follows; leave out only for the first one',
  })
  @IsOptional()
  @IsUUID()
  previousId?: string;
}

@SetMetadata(STRICT_INPUT_DTO, true)
export class PublishContractRevisionDto {
  @ApiProperty({ enum: REVISION_KINDS })
  @IsIn(REVISION_KINDS)
  kind!: (typeof REVISION_KINDS)[number];
  @ApiProperty({ example: '1.0' }) @Matches(/^[0-9A-Za-z][0-9A-Za-z._-]{0,39}$/) revision!: string;
  @ApiProperty({ enum: CONTRACT_LOCALES }) @IsIn(CONTRACT_LOCALES) locale!: string;
  @ApiProperty({
    format: 'date-time',
    description: 'When the text was approved; not in the future',
  })
  @IsISO8601(instant)
  @Matches(INSTANT)
  publishedAt!: string;
  @ApiPropertyOptional({ description: 'SHA-256 of the approved text; accepted together with it' })
  @IsOptional()
  @Matches(/^[0-9a-f]{64}$/)
  textSha256?: string;
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'A confirmed CONTRACT file with the text; its fingerprint is used',
  })
  @IsOptional()
  @IsUUID()
  documentId?: string;
  @ApiPropertyOptional({ type: [String], description: 'Marks a person may set under the text' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ArrayUnique()
  @Matches(MARK, { each: true })
  marks?: string[];
  @ApiPropertyOptional({ type: [String], description: 'Marks without which it is not accepted' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ArrayUnique()
  @Matches(MARK, { each: true })
  requiredMarks?: string[];
}

@SetMetadata(STRICT_INPUT_DTO, true)
export class RequestContractDocumentDto {
  @ApiPropertyOptional({
    enum: DOCUMENT_KINDS,
    default: 'CONTRACT',
    description: 'CONSENT is for a consent to data processing and for its withdrawal',
  })
  @IsOptional()
  @IsIn(DOCUMENT_KINDS)
  kind?: (typeof DOCUMENT_KINDS)[number];
  @ApiProperty({ minLength: 1, maxLength: 255 }) @Length(1, 255) fileName!: string;
  @ApiProperty({ type: 'integer', minimum: 1, maximum: MAX_DOCUMENT_BYTES })
  @IsInt()
  @Min(1)
  @Max(MAX_DOCUMENT_BYTES)
  fileSizeBytes!: number;
  @ApiProperty({ enum: DOCUMENT_MIME_TYPES }) @IsIn(DOCUMENT_MIME_TYPES) mimeType!: string;
}

@SetMetadata(STRICT_INPUT_DTO, true)
export class RegisterContractDto {
  @ApiProperty({ enum: CONTRACT_KINDS }) @IsIn(CONTRACT_KINDS) kind!: ContractKindDto;
  @ApiProperty({ format: 'uuid' }) @IsUUID() revisionId!: string;
  @ApiProperty({ format: 'uuid', description: 'A confirmed file uploaded by the same person' })
  @IsUUID()
  documentId!: string;
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() teacherId?: string;
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() studentId?: string;
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() representativeId?: string;
  @ApiProperty({ format: 'date' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsISO8601({ strict: true })
  signedOn!: string;
  @ApiProperty({ format: 'date-time', description: 'Picks the operator version of that moment' })
  @IsISO8601(instant)
  @Matches(INSTANT)
  validFrom!: string;
  @ApiPropertyOptional({ type: [String], description: 'Marks set in the signed file' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ArrayUnique()
  @Matches(MARK, { each: true })
  marks?: string[];
}

@SetMetadata(STRICT_INPUT_DTO, true)
export class EndContractDto {
  @ApiProperty({ minLength: 5, maxLength: 500 }) @Length(5, 500) reason!: string;
  @ApiPropertyOptional({ format: 'uuid', description: 'The signed withdrawal of a consent' })
  @IsOptional()
  @IsUUID()
  documentId?: string;
  @ApiPropertyOptional({
    format: 'date-time',
    description: 'When the withdrawal was received, if earlier than now',
  })
  @IsOptional()
  @IsISO8601(instant)
  @Matches(INSTANT)
  receivedAt?: string;
}

@SetMetadata(STRICT_INPUT_DTO, true)
export class CheckWithdrawalDto {
  @ApiProperty({ minLength: 5, maxLength: 500, description: 'What was done about the data' })
  @Length(5, 500)
  note!: string;
}

@SetMetadata(STRICT_INPUT_DTO, true)
export class ContractsQueryDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Exactly one of studentId and teacherId' })
  @IsOptional()
  @IsUUID()
  studentId?: string;
  @ApiPropertyOptional({ format: 'uuid', description: 'Only for the director' })
  @IsOptional()
  @IsUUID()
  teacherId?: string;
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() after?: string;
}

@SetMetadata(STRICT_INPUT_DTO, true)
export class ContractPageQueryDto {
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() after?: string;
}

export class OperatorVersionDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() legalName!: string;
  @ApiProperty() legalForm!: string;
  @ApiProperty({ type: String, nullable: true }) registrationNumber!: string | null;
  @ApiProperty({ format: 'date-time' }) validFrom!: string;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) validTo!: string | null;
  @ApiProperty({ enum: ['SCHEDULED', 'ACTIVE', 'ENDED'] }) status!: string;
}
export class OperatorVersionsDto {
  @ApiProperty({ type: [OperatorVersionDto] }) items!: OperatorVersionDto[];
}

export class ContractRevisionDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: REVISION_KINDS }) kind!: string;
  @ApiProperty() revision!: string;
  @ApiProperty({ enum: CONTRACT_LOCALES }) locale!: string;
  @ApiProperty({ format: 'date-time' }) publishedAt!: string;
  @ApiProperty({ type: String, nullable: true }) textSha256!: string | null;
  @ApiProperty({ type: [String] }) marks!: string[];
  @ApiProperty({ type: [String] }) requiredMarks!: string[];
}
export class ContractRevisionViewDto extends ContractRevisionDto {
  @ApiProperty({ description: 'The latest text of this kind and language' }) current!: boolean;
}
export class ContractRevisionsDto {
  @ApiProperty({ type: [ContractRevisionViewDto] }) items!: ContractRevisionViewDto[];
}

export class ContractDocumentUploadDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ description: 'Short-lived address for a PUT of the file' }) uploadUrl!: string;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
}
export class ContractDocumentDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: ['VERIFIED'] }) status!: string;
}
export class ContractDocumentUrlDto {
  @ApiProperty() url!: string;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
}

export class ContractOperatorDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() legalName!: string;
  @ApiProperty() legalForm!: string;
}
export class ContractPersonDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() fullName!: string;
}
export class ContractDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: CONTRACT_KINDS }) kind!: string;
  @ApiProperty({ enum: ['SCHEDULED', 'ACTIVE', 'ENDED'] }) status!: string;
  @ApiProperty({ type: ContractRevisionDto }) revision!: ContractRevisionDto;
  @ApiProperty({ type: ContractOperatorDto, nullable: true }) operator!: ContractOperatorDto | null;
  @ApiProperty({ type: ContractPersonDto, nullable: true }) teacher!: ContractPersonDto | null;
  @ApiProperty({ type: ContractPersonDto, nullable: true }) student!: ContractPersonDto | null;
  @ApiProperty({ type: ContractPersonDto, nullable: true })
  representative!: ContractPersonDto | null;
  @ApiProperty({ format: 'date' }) signedOn!: string;
  @ApiProperty({ format: 'date-time' }) validFrom!: string;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) endedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) endReason!: string | null;
  @ApiProperty({
    type: String,
    nullable: true,
    format: 'date-time',
    description: 'When the director checked the withdrawal of a consent',
  })
  endCheckedAt!: string | null;
  @ApiProperty({ type: [String], description: 'Marks accepted together with the text' })
  acceptedMarks!: string[];
  @ApiProperty({ description: 'A newer text of this kind and language waits for acceptance' })
  outdated!: boolean;
}
export class TermsAcceptanceDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) revisionId!: string;
  @ApiProperty({ format: 'date-time' }) acceptedAt!: string;
}
export class ContractPageDto {
  @ApiProperty({ type: [ContractDto] }) items!: ContractDto[];
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) next!: string | null;
}
