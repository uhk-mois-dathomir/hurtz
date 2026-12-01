import { ApiProperty } from '@nestjs/swagger';

import { VehicleThumbnailDto } from '../../vehicles/dto/public-vehicle-list-item.dto';
import { ReservationResponseDto } from './reservation-response.dto';

/** "My reservations" card: the booking plus the vehicle photo, loaded once per page. */
export class CustomerReservationListItemDto extends ReservationResponseDto {
  @ApiProperty({ type: VehicleThumbnailDto, nullable: true })
  vehicleThumbnail!: VehicleThumbnailDto | null;
}
