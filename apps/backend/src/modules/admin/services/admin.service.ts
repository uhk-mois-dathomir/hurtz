import { Transactional } from '@nestjs-cls/transactional';
import { Injectable, NotFoundException } from '@nestjs/common';

import { loadPage, type PaginatedResponseDto } from '../../../common/dto/paginated-response.dto';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import { AuditService } from '../../audit/services/audit.service';
import { AuthService, type CustomerAccount } from '../../auth/services/auth.service';
import { DriverReadinessResponseDto } from '../../customers/dto/driver-readiness.dto';
import { CustomersService } from '../../customers/services/customers.service';
import {
  ReservationsService,
  type CustomerReservationSummary,
} from '../../reservations/services/reservations.service';
import { VehicleBlocksService } from '../../reservations/services/vehicle-blocks.service';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import {
  AdminCreateCustomerDto,
  AdminCustomerDetailDto,
  AdminCustomerListItemDto,
  AdminCustomersQueryDto,
} from '../dto/admin-customers.dto';
import { AdminDashboardResponseDto } from '../dto/admin-dashboard-response.dto';

@Injectable()
export class AdminService {
  constructor(
    private readonly vehiclesService: VehiclesService,
    private readonly reservationsService: ReservationsService,
    private readonly blocks: VehicleBlocksService,
    private readonly auth: AuthService,
    private readonly customers: CustomersService,
    private readonly audit: AuditService,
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

  /** Lightweight customer directory: account, profile completeness and booking counters. */
  async listCustomers(
    query: AdminCustomersQueryDto,
  ): Promise<PaginatedResponseDto<AdminCustomerListItemDto>> {
    const includeTotal = query.includeTotal ?? true;
    const searchText = query.query?.trim();
    const matchingUserIds =
      searchText !== undefined && searchText !== ''
        ? await this.customers.findUserIdsByPhone(searchText)
        : undefined;
    return loadPage(
      async () =>
        this.describeCustomers(
          await this.auth.findCustomerAccounts({
            query: searchText,
            matchingUserIds,
            page: query.page,
            limit: query.limit,
            includeTotal,
          }),
        ),
      () => this.auth.countCustomerAccounts(searchText, matchingUserIds),
      query.page,
      query.limit,
      includeTotal,
    );
  }

  async getCustomer(userId: string): Promise<AdminCustomerDetailDto> {
    const account = await this.auth.findCustomerAccount(userId);
    if (account === null) {
      throw new NotFoundException({ message: 'Customer not found', code: 'CUSTOMER_NOT_FOUND' });
    }
    const [profiles, [summary]] = await Promise.all([
      this.customers.getProfileSummaries([userId]),
      this.reservationsService.summarizeCustomers([userId]),
    ]);
    const details = profiles.get(userId);
    if (details === undefined) throw new Error('Customer profile summary is missing');
    return {
      ...toListItem(account, details.profile.phone, details.readiness.isReady, summary),
      profile: details.profile,
      readiness: DriverReadinessResponseDto.fromReadiness(details.readiness),
    };
  }

  /** Creates a walk-in/phone customer record without online login and stores their contact phone. */
  @Transactional()
  async createCustomer(
    input: AdminCreateCustomerDto,
    actorUserId: string,
    source: AuditSource = AuditSource.REST,
  ): Promise<AdminCustomerDetailDto> {
    const account = await this.auth.createOfflineCustomer({
      fullName: input.fullName,
      email: input.email,
    });
    const profile = await this.customers.updateProfile(
      account.id,
      { phone: input.phone },
      source,
      actorUserId,
    );
    const readiness = await this.customers.getDriverReadiness(account.id);
    await this.audit.record({
      actorUserId,
      source,
      action: 'create_offline_customer',
      entityType: 'user',
      entityId: account.id,
      metadata: { accountStatus: account.accountStatus },
    });
    return {
      ...toListItem(account, profile.phone, readiness.isReady, undefined),
      profile,
      readiness: DriverReadinessResponseDto.fromReadiness(readiness),
    };
  }

  private async describeCustomers(
    accounts: readonly CustomerAccount[],
  ): Promise<AdminCustomerListItemDto[]> {
    const ids = accounts.map((account) => account.id);
    const [profiles, summaries] = await Promise.all([
      this.customers.getProfileSummaries(ids),
      this.reservationsService.summarizeCustomers(ids),
    ]);
    const summaryById = new Map(summaries.map((summary) => [summary.customerUserId, summary]));
    return accounts.map((account) => {
      const details = profiles.get(account.id);
      return toListItem(
        account,
        details?.profile.phone ?? null,
        details?.readiness.isReady ?? false,
        summaryById.get(account.id),
      );
    });
  }
}

function toListItem(
  account: CustomerAccount,
  phone: string | null,
  isProfileComplete: boolean,
  summary: CustomerReservationSummary | undefined,
): AdminCustomerListItemDto {
  return {
    userId: account.id,
    fullName: account.fullName,
    email: account.email,
    role: account.role,
    isActive: account.isActive,
    accountStatus: account.accountStatus,
    createdAt: account.createdAt,
    phone,
    isProfileComplete,
    reservationCount: summary?.reservationCount ?? 0,
    unpaidCount: summary?.unpaidCount ?? 0,
    lastReservationAt: summary?.lastReservationAt ?? null,
  };
}
