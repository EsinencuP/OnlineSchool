import { SetMetadata } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, Length, Matches, MaxLength } from 'class-validator';
import { STRICT_INPUT_DTO } from '../../openapi/dto-validation.pipe.js';

@SetMetadata(STRICT_INPUT_DTO, true)
export class AcceptInvitationDto {
  @ApiProperty({ minLength: 43, maxLength: 43 }) @Matches(/^[A-Za-z0-9_-]{43}$/) token!: string;
  @ApiProperty({ description: 'The address the director invited; the link does not contain it' })
  @IsEmail()
  @MaxLength(254)
  email!: string;
  @ApiProperty({ minLength: 12, maxLength: 256 }) @Length(12, 256) password!: string;
}
