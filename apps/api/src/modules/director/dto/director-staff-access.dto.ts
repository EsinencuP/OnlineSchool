import { SetMetadata } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsIn, IsOptional, IsUUID, Length, Matches, MaxLength } from 'class-validator';
import { STRICT_INPUT_DTO } from '../../../openapi/dto-validation.pipe.js';
import { STAFF_KINDS } from './director-staff.dto.js';
import type { StaffKind } from './director-staff.dto.js';

export const ACCESS_STATES = [
  'INVITED',
  'INVITATION_NEEDED',
  'SECOND_FACTOR_NEEDED',
  'READY',
  'CLOSED',
] as const;

@SetMetadata(STRICT_INPUT_DTO, true)
export class InviteStaffDto {
  @ApiProperty({ enum: STAFF_KINDS }) @IsIn(STAFF_KINDS) kind!: StaffKind;
  @ApiProperty({ minLength: 2, maxLength: 200 }) @Length(2, 200) fullName!: string;
  @ApiProperty({ description: 'Used to sign in' }) @IsEmail() @MaxLength(254) email!: string;
  @ApiPropertyOptional({ example: '+37360000000' })
  @IsOptional()
  @Matches(/^\+?[0-9 ()-]{5,40}$/)
  phone?: string;
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'TEACHER: the accepted application this account comes from',
  })
  @IsOptional()
  @IsUUID()
  candidateId?: string;
}

@SetMetadata(STRICT_INPUT_DTO, true)
export class ReinviteStaffDto {
  @ApiPropertyOptional({ description: 'Corrects the address before the person has joined' })
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;
}

export class StaffInvitationDto {
  @ApiProperty({ format: 'uuid', description: 'The manager or teacher' }) id!: string;
  @ApiProperty({ enum: STAFF_KINDS }) kind!: StaffKind;
  @ApiProperty() email!: string;
  @ApiProperty({ format: 'uuid' }) invitationId!: string;
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Shown once to be handed over personally; null when the command is repeated',
  })
  token!: string | null;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
}

@SetMetadata(STRICT_INPUT_DTO, true)
export class StartTeacherDto {
  @ApiProperty({ example: '2027-01-11', description: 'First working day, counted as experience' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  startsOn!: string;
  @ApiProperty({ minLength: 5, maxLength: 300 }) @Length(5, 300) basis!: string;
}

export class TeacherStartDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) teacherId!: string;
  @ApiProperty({ example: '2027-01-11' }) startsOn!: string;
}

export class StaffAccessDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: STAFF_KINDS }) kind!: StaffKind;
  @ApiProperty() email!: string;
  @ApiProperty({ enum: ACCESS_STATES }) state!: (typeof ACCESS_STATES)[number];
  @ApiProperty({ description: 'A new invitation may be issued' }) canInvite!: boolean;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  invitationExpiresAt!: string | null;
  @ApiProperty({
    type: String,
    nullable: true,
    format: 'date-time',
    description: 'When the invitation was used',
  })
  joinedAt!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) lastSeenAt!: string | null;
  @ApiProperty({
    type: String,
    nullable: true,
    example: '2027-01-11',
    description: 'TEACHER: first working day of the current period',
  })
  startsOn!: string | null;
}
