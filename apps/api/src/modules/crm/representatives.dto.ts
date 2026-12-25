import { SetMetadata } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsIn, IsOptional, IsUUID, Length, Matches, MaxLength } from 'class-validator';
import { STRICT_INPUT_DTO } from '../../openapi/dto-validation.pipe.js';

export const LEGAL_ROLES = ['PARENT', 'LEGAL_GUARDIAN'] as const;

@SetMetadata(STRICT_INPUT_DTO, true)
export class VerifyRepresentativeDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'An adult already known through this pupil or another own one',
  })
  @IsOptional()
  @IsUUID()
  representativeId?: string;
  @ApiPropertyOptional({ minLength: 2, maxLength: 200, description: 'For a new adult' })
  @IsOptional()
  @Length(2, 200)
  fullName?: string;
  @ApiPropertyOptional({ example: '+37360000000' })
  @IsOptional()
  @Matches(/^\+?[0-9 ()-]{5,40}$/)
  phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsEmail() @MaxLength(254) email?: string;
  @ApiProperty({ enum: LEGAL_ROLES }) @IsIn(LEGAL_ROLES) role!: (typeof LEGAL_ROLES)[number];
  @ApiProperty({
    minLength: 5,
    maxLength: 300,
    description: 'Which document was checked, without its number',
  })
  @Length(5, 300)
  basis!: string;
}

@SetMetadata(STRICT_INPUT_DTO, true)
export class RevokeRepresentativeDto {
  @ApiProperty({ minLength: 5, maxLength: 300 }) @Length(5, 300) reason!: string;
}

export class RepresentativeLinkDto {
  @ApiProperty({ format: 'uuid', description: 'The link between the adult and the pupil' })
  id!: string;
  @ApiProperty({ format: 'uuid' }) representativeId!: string;
  @ApiProperty() fullName!: string;
  @ApiProperty({ type: String, nullable: true }) phone!: string | null;
  @ApiProperty({ type: String, nullable: true }) email!: string | null;
  @ApiProperty({ enum: [...LEGAL_ROLES, 'AUTHORIZED_CONTACT', 'OTHER'] }) role!: string;
  @ApiProperty({ enum: ['PENDING', 'VERIFIED', 'REJECTED', 'DISPUTED', 'REVOKED'] })
  verification!: string;
  @ApiProperty({ description: 'May sign and pay for this pupil today' }) canSign!: boolean;
  @ApiProperty() basis!: string;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) verifiedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) verifiedBy!: string | null;
  @ApiProperty({ format: 'date-time' }) validFrom!: string;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) validTo!: string | null;
  @ApiProperty({ description: 'Open contracts and consents signed by this adult for this pupil' })
  openContracts!: number;
}
export class RepresentativeLinksDto {
  @ApiProperty({ type: [RepresentativeLinkDto] }) items!: RepresentativeLinkDto[];
}
