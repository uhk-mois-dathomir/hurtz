import { Injectable } from '@nestjs/common';

import { ReservationsService } from '../../reservations/services/reservations.service';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { AdminDashboardResponseDto } from '../dto/admin-dashboard-response.dto';

@Injectable()
export class AdminService {
  constructor(
    private readonly vehiclesService: VehiclesService,
    private readonly reservationsService: ReservationsService,
  ) {}

  async getDashboard(): Promise<AdminDashboardResponseDto> {
    const [fleet, reservations] = await Promise.all([
      this.vehiclesService.getFleetStats(),
      this.reservationsService.getAdminStats(),
    ]);

    return { ...fleet, ...reservations };
  }
}
