import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';

import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { AccountStatus, UserRole } from '../../auth/entities/user.entity';
import { CustomerProfileResponseDto } from '../../customers/dto/customer-profile-response.dto';
import { DriverReadinessResponseDto } from '../../customers/dto/driver-readiness.dto';
import { CUSTOMER_PHONE_MAX_LENGTH } from '../../customers/dto/update-customer-profile.dto';

export const MAX_CUSTOMER_QUERY_LENGTH = 120;

export class AdminCustomersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Matches the customer name, e-mail or phone number.' })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_CUSTOMER_QUERY_LENGTH)
  query?: string;
}

export class AdminCreateCustomerDto {
  @ApiProperty({ example: 'Jan Novak' })
  @IsString()
  @Length(2, 120)
  fullName!: string;

  @ApiProperty({ example: 'jan.novak@example.com' })
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ example: '+420 777 123 456' })
  @IsString()
  @MaxLength(CUSTOMER_PHONE_MAX_LENGTH)
  @Matches(/^\+?[0-9][0-9 ()-]{5,30}[0-9]$/)
  phone!: string;
}

export class AdminCustomerListItemDto {
  @ApiProperty({ format: 'uuid' })
  userId!: string;

  fullName!: string;

  email!: string;

  @ApiProperty({ enum: UserRole, enumName: 'UserRole' })
  role!: UserRole;

  isActive!: boolean;

  @ApiProperty({
    enum: AccountStatus,
    enumName: 'AccountStatus',
    description: 'ENABLED for online accounts, PENDING for walk-in/phone customers without login.',
  })
  accountStatus!: AccountStatus;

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
