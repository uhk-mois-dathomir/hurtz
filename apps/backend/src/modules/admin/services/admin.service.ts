import { VehicleBlocksService } from '../../reservations/services/vehicle-blocks.service';
import { Injectable } from '@nestjs/common';

import { ReservationsService } from '../../reservations/services/reservations.service';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { AdminDashboardResponseDto } from '../dto/admin-dashboard-response.dto';

@Injectable()
export class AdminService {
  constructor(
    private readonly vehiclesService: VehiclesService,
    private readonly reservationsService: ReservationsService,
    private readonly blocks: VehicleBlocksService,
  ) {}

  async getDashboard(): Promise<AdminDashboardResponseDto> {
    const [fleet, reservations, upcomingReturns, upcomingMaintenance] = await Promise.all([
      this.vehiclesService.getFleetStats(),
      this.reservationsService.getAdminStats(),
      this.reservationsService.getUpcomingReturns(),
      this.blocks.getUpcoming(),
    ]);

    return { ...fleet, ...reservations, upcomingReturns, upcomingMaintenance };
  }
}
