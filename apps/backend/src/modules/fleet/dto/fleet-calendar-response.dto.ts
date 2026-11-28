import { ApiProperty } from '@nestjs/swagger';
import { FleetVehicleResponseDto } from '../../vehicles/dto/fleet-vehicle-response.dto';
import { OccupancyEventDto } from '../../reservations/dto/occupancy-event.dto';
export class FleetCalendarResponseDto {
  @ApiProperty({ type: [FleetVehicleResponseDto] })
  items!: FleetVehicleResponseDto[];
  @ApiProperty({ type: [OccupancyEventDto] })
  events!: OccupancyEventDto[];
  page!: number;
  limit!: number;
  @ApiProperty({ type: Number, nullable: true })
  total!: number | null;
  hasMore!: boolean;
}
