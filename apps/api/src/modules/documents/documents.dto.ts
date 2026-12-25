import { SetMetadata } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsUUID,
  Length,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { STRICT_INPUT_DTO } from '../../openapi/dto-validation.pipe.js';
import { DOCUMENT_KINDS, DOCUMENT_LOCALES } from './document-data.js';
import type { DocumentKind, DocumentLocale } from './document-data.js';

@SetMetadata(STRICT_INPUT_DTO, true)
export class IssueDocumentDto {
  @ApiProperty({ enum: DOCUMENT_KINDS }) @IsIn(DOCUMENT_KINDS) kind!: DocumentKind;
  @ApiProperty({ format: 'uuid' }) @IsUUID() purchaseId!: string;
  @ApiPropertyOptional({ format: 'uuid', description: 'Checked receipt, for PAYMENT_CONFIRMATION' })
  @ValidateIf((o: IssueDocumentDto) => o.kind === 'PAYMENT_CONFIRMATION' || !!o.receiptId)
  @IsUUID()
  receiptId?: string;
}
@SetMetadata(STRICT_INPUT_DTO, true)
export class DocumentsQueryDto {
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() studentId?: string;
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() purchaseId?: string;
  @ApiPropertyOptional({ enum: DOCUMENT_KINDS })
  @IsOptional()
  @IsIn(DOCUMENT_KINDS)
  kind?: DocumentKind;
  @ApiPropertyOptional({ type: 'integer', minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  page?: number;
}
export class TemplateTextDto {
  @ApiProperty({ minLength: 5, maxLength: 1500, description: 'Under the title' })
  @Length(5, 1500)
  intro!: string;
  @ApiProperty({ minLength: 5, maxLength: 3000, description: 'After the facts' })
  @Length(5, 3000)
  note!: string;
}
@SetMetadata(STRICT_INPUT_DTO, true)
export class PublishTemplateDto {
  @ApiProperty({ enum: DOCUMENT_KINDS }) @IsIn(DOCUMENT_KINDS) kind!: DocumentKind;
  @ApiProperty({ type: 'integer', minimum: 0, description: '0 for the first text' })
  @IsInt()
  @Min(0)
  expectedVersion!: number;
  @ApiProperty({ type: TemplateTextDto })
  @ValidateNested()
  @Type(() => TemplateTextDto)
  ro!: TemplateTextDto;
  @ApiProperty({ type: TemplateTextDto })
  @ValidateNested()
  @Type(() => TemplateTextDto)
  ru!: TemplateTextDto;
  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: 30,
    description: 'Working days the payment details stay valid, for PAYMENT_DETAILS',
  })
  @ValidateIf((o: PublishTemplateDto) => o.kind === 'PAYMENT_DETAILS' || o.validDays !== undefined)
  @IsInt()
  @Min(1)
  @Max(30)
  validDays?: number;
  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: 75,
    description: 'How long papers with this text are kept. Without it the term is not decided yet',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(75)
  retentionYears?: number;
}
export class DocumentTemplateDto {
  @ApiProperty({ enum: DOCUMENT_KINDS }) kind!: DocumentKind;
  @ApiProperty({
    type: 'integer',
    description: '0: nothing is published, the texts are a suggestion',
  })
  version!: number;
  @ApiProperty({ type: TemplateTextDto }) ro!: TemplateTextDto;
  @ApiProperty({ type: TemplateTextDto }) ru!: TemplateTextDto;
  @ApiProperty({ type: 'integer', nullable: true }) validDays!: number | null;
  @ApiProperty({ type: 'integer', nullable: true }) retentionYears!: number | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) publishedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) publishedBy!: string | null;
}
export class DocumentTemplateListDto {
  @ApiProperty({ type: [DocumentTemplateDto] }) items!: DocumentTemplateDto[];
}
export class IssuedDocumentDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: DOCUMENT_KINDS }) kind!: DocumentKind;
  @ApiProperty({ example: 'DP-2026-00001' }) number!: string;
  @ApiProperty({ format: 'date-time' }) issuedAt!: string;
  @ApiProperty() issuedBy!: string;
  @ApiProperty({ format: 'uuid' }) purchaseId!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) receiptId!: string | null;
  @ApiProperty({ format: 'uuid' }) studentId!: string;
  @ApiProperty() student!: string;
  @ApiProperty({ description: 'The teacher from the contract: the party that is paid' })
  executor!: string;
  @ApiProperty() subject!: string;
  @ApiProperty() price!: string;
  @ApiProperty() paid!: string;
  @ApiProperty() currency!: string;
  @ApiProperty({ type: String, format: 'date', nullable: true }) validUntil!: string | null;
  @ApiProperty({ type: String, format: 'date', nullable: true }) retainUntil!: string | null;
  @ApiProperty({ type: 'integer' }) templateVersion!: number;
  @ApiProperty({
    enum: DOCUMENT_LOCALES,
    isArray: true,
    description: 'Files that can be opened now',
  })
  files!: DocumentLocale[];
}
export class IssuedDocumentPageDto {
  @ApiProperty({ type: [IssuedDocumentDto] }) items!: IssuedDocumentDto[];
  @ApiProperty({ type: 'integer' }) total!: number;
  @ApiProperty({ type: 'integer' }) page!: number;
  @ApiProperty({ type: 'integer' }) pageSize!: number;
}
