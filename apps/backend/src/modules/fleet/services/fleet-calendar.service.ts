import { BadRequestException, Injectable } from '@nestjs/common';
import { ReservationsService } from '../../reservations/services/reservations.service';
import { VehicleBlocksService } from '../../reservations/services/vehicle-blocks.service';
import { FleetCalendarQueryDto } from '../dto/fleet-calendar-query.dto';
import { FleetCalendarResponseDto } from '../dto/fleet-calendar-response.dto';
import { FleetService } from './fleet.service';
const MAX_CALENDAR_WINDOW_MS = 31 * 24 * 60 * 60 * 1000;
@Injectable()
export class FleetCalendarService {
  constructor(
    private readonly fleet: FleetService,
    private readonly reservations: ReservationsService,
    private readonly blocks: VehicleBlocksService,
  ) {}
  async getCalendar(query: FleetCalendarQueryDto): Promise<FleetCalendarResponseDto> {
    const start = new Date(query.startAt),
      end = new Date(query.endAt);
    if (
      !Number.isFinite(start.getTime()) ||
      !Number.isFinite(end.getTime()) ||
      end <= start ||
      end.getTime() - start.getTime() > MAX_CALENDAR_WINDOW_MS
    )
      throw new BadRequestException('Calendar window must be positive and at most 31 days');
    const page = await this.fleet.listPage(query);
    const ids = page.items.map((vehicle) => vehicle.id);
    const [rentals, maintenance] = await Promise.all([
      this.reservations.getOccupancy(ids, start, end),
      this.blocks.getOccupancy(ids, start, end),
    ]);
    return { ...page, events: [...rentals, ...maintenance] };
  }
}
