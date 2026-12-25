import { ApiProperty } from '@nestjs/swagger';

export const MAIL_FAILURES = [
  'NO_DELIVERY_CHANNEL',
  'DELIVERY_FAILED',
  'DELIVERY_UNCONFIRMED',
] as const;

export class FailedMailDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: ['STUDENT', 'LEAD', 'STAFF'] }) recipientKind!: 'STUDENT' | 'LEAD' | 'STAFF';
  @ApiProperty() recipientName!: string;
  @ApiProperty({ type: String, nullable: true }) email!: string | null;
  @ApiProperty() subject!: string;
  @ApiProperty({ enum: MAIL_FAILURES }) reason!: (typeof MAIL_FAILURES)[number];
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}
export class FailedMailListDto {
  @ApiProperty({ type: [FailedMailDto], maxItems: 100 }) items!: FailedMailDto[];
}
export class RepeatedMailDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
}
