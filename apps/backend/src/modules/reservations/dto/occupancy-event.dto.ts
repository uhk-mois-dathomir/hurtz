import { ApiProperty } from '@nestjs/swagger';
export class OccupancyEventDto {
  id!: string;
  vehicleId!: string;
  @ApiProperty({ enum: ['RESERVATION', 'RENTAL', 'MAINTENANCE'] })
  kind!: 'RESERVATION' | 'RENTAL' | 'MAINTENANCE';
  label!: string;
  startAt!: Date;
  endAt!: Date;
  @ApiProperty({ type: String, nullable: true })
  reservationId!: string | null;
}
