import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { CustomerProfileResponseDto } from '../../customers/dto/customer-profile-response.dto';
import { DriverReadinessResponseDto } from '../../customers/dto/driver-readiness.dto';

export const MAX_CUSTOMER_QUERY_LENGTH = 120;

export class AdminCustomersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Matches the customer name or e-mail.' })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_CUSTOMER_QUERY_LENGTH)
  query?: string;
}

export class AdminCustomerListItemDto {
  @ApiProperty({ format: 'uuid' })
  userId!: string;

  fullName!: string;

  email!: string;

  isActive!: boolean;

  createdAt!: Date;

  phone!: string | null;

  @ApiProperty({ description: 'The driver profile passes every pre-booking check for today.' })
  isProfileComplete!: boolean;

  reservationCount!: number;

  @ApiProperty({ description: 'Bookings that still owe rent.' })
  unpaidCount!: number;

  @ApiProperty({ nullable: true, type: String, format: 'date-time' })
  lastReservationAt!: Date | null;
}

export class AdminCustomerDetailDto extends AdminCustomerListItemDto {
  profile!: CustomerProfileResponseDto;

  readiness!: DriverReadinessResponseDto;
}
