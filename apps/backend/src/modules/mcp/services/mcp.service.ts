import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { DataSource } from 'typeorm';
import { z } from 'zod';

import { AuditSource } from '../../audit/entities/audit-log.entity';
import { AuditService } from '../../audit/services/audit.service';
import { BranchesService } from '../../branches/services/branches.service';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { RequestAuthContextService } from '../../auth/services/request-auth-context.service';
import { ReservationsService } from '../../reservations/services/reservations.service';
import { FuelType, Transmission, VehicleCategory } from '../../vehicles/entities/vehicle.entity';

const emptyInput = z.object({}).strict();

const vehicleDetailsInput = z.object({
  vehicleId: z.uuid(),
});

const reservationDetailsInput = z.object({
  reservationId: z.uuid(),
});

const myReservationsInput = z.object({
  page: z.number().int().min(1).default(1),
  limit: z.number().int().min(1).max(50).default(20),
});

const rentalPeriodInput = z.object({
  pickupBranchId: z.uuid().optional(),
  returnBranchId: z.uuid().optional(),
  vehicleId: z.uuid(),
  startAt: z.iso.datetime({ offset: true }),
  endAt: z.iso.datetime({ offset: true }),
});

const searchVehiclesInput = z.object({
  startAt: z.iso.datetime({ offset: true }),
  endAt: z.iso.datetime({ offset: true }),
  query: z.string().max(100).optional(),
  category: z.enum(VehicleCategory).optional(),
  transmission: z.enum(Transmission).optional(),
  fuelType: z.enum(FuelType).optional(),
  seats: z.number().int().min(1).max(20).optional(),
  maxDailyRate: z.number().nonnegative().optional(),
  branch: z.string().min(1).max(120).optional(),
  page: z.number().int().min(1).default(1),
  limit: z.number().int().min(1).max(100).default(20),
});

const createReservationInput = rentalPeriodInput.extend({
  quoteFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  quotedTotalPriceCents: z.number().int().nonnegative(),
  quotedCurrency: z.string().regex(/^[A-Z]{3}$/),
  idempotencyKey: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[!-~]+$/)
    .optional(),
});

const cancelReservationInput = z.object({
  reservationId: z.uuid(),
});

export interface McpExecutionResult {
  readonly text: string;
  readonly structuredContent?: Record<string, unknown>;
  readonly isError?: boolean;
}

/**
 * MCP is a standalone entry point. Write-tool approval belongs to the MCP host,
 * not to an untrusted model-supplied "confirmed" parameter or the removed chat UI.
 */
@Injectable()
export class McpService implements OnModuleDestroy {
  private readonly handler = createMcpHandler(() => this.buildServer(), {
    responseMode: 'json',
  });

  readonly nodeHandler = toNodeHandler(this.handler);

  constructor(
    private readonly reservationsService: ReservationsService,
    private readonly authContext: RequestAuthContextService,
    private readonly auditService: AuditService,
    private readonly dataSource: DataSource,
    private readonly vehiclesService: VehiclesService,
    private readonly branchesService: BranchesService,
  ) {}

  async executeTool(name: string, rawInput: unknown): Promise<McpExecutionResult> {
    this.authContext.requireScope(
      name === 'create_reservation' || name === 'cancel_reservation' ? 'mcp:write' : 'mcp:read',
    );
    switch (name) {
      case 'list_branches':
        return this.listBranches(rawInput);
      case 'get_vehicle_details':
        return this.getVehicleDetails(rawInput);
      case 'list_my_reservations':
        return this.listMyReservations(rawInput);
      case 'get_reservation_details':
        return this.getReservationDetails(rawInput);
      case 'search_vehicles':
        return this.searchVehicles(rawInput);
      case 'quote_reservation':
        return this.quoteReservation(rawInput);
      case 'create_reservation':
        return this.createReservation(rawInput);
      case 'cancel_reservation':
        return this.cancelReservation(rawInput);
      default:
        return { text: `Unknown MCP tool: ${name}`, isError: true };
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.handler.close();
  }

  private async listBranches(rawInput: unknown): Promise<McpExecutionResult> {
    emptyInput.parse(rawInput);
    const branches = await this.branchesService.listActive();
    return {
      text: JSON.stringify(branches),
      structuredContent: { branches },
    };
  }

  private async getVehicleDetails(rawInput: unknown): Promise<McpExecutionResult> {
    const input = vehicleDetailsInput.parse(rawInput);
    // Public DTO intentionally excludes internal fleet state, live GPS and odometer.
    const vehicle = await this.vehiclesService.getById(input.vehicleId);
    return {
      text: JSON.stringify(vehicle),
      structuredContent: { vehicle },
    };
  }

  private async listMyReservations(rawInput: unknown): Promise<McpExecutionResult> {
    const input = myReservationsInput.parse(rawInput);
    const user = this.authContext.getRequired();
    const reservations = await this.reservationsService.findByCustomerPage(user.id, input);
    return {
      text: JSON.stringify(reservations),
      structuredContent: { reservations },
    };
  }

  private async getReservationDetails(rawInput: unknown): Promise<McpExecutionResult> {
    const input = reservationDetailsInput.parse(rawInput);
    const user = this.authContext.getRequired();
    const reservation = await this.reservationsService.getByCustomerId(
      input.reservationId,
      user.id,
    );
    return {
      text: JSON.stringify(reservation),
      structuredContent: { reservation },
    };
  }

  private async searchVehicles(rawInput: unknown): Promise<McpExecutionResult> {
    const input = searchVehiclesInput.parse(rawInput);
    const vehicles = await this.reservationsService.findAvailableVehicles({
      startAt: new Date(input.startAt),
      endAt: new Date(input.endAt),
      query: input.query,
      category: input.category,
      transmission: input.transmission,
      fuelType: input.fuelType,
      seats: input.seats,
      maxDailyRate: input.maxDailyRate,
      branch: input.branch,
      page: input.page,
      limit: input.limit,
    });

    return { text: JSON.stringify(vehicles), structuredContent: { vehicles } };
  }

  private async quoteReservation(rawInput: unknown): Promise<McpExecutionResult> {
    const input = rentalPeriodInput.parse(rawInput);
    const quote = await this.reservationsService.quote({
      vehicleId: input.vehicleId,
      pickupBranchId: input.pickupBranchId,
      returnBranchId: input.returnBranchId,
      startAt: new Date(input.startAt),
      endAt: new Date(input.endAt),
    });
    return {
      text: JSON.stringify(quote),
      structuredContent: { quote },
    };
  }

  private async createReservation(rawInput: unknown): Promise<McpExecutionResult> {
    const input = createReservationInput.parse(rawInput);
    const user = this.authContext.getRequired();

    // The database transaction encompasses the rental mutation AND its audit event.
    // ReservationsService rechecks availability, quoted terms and pricing under lock.
    return this.dataSource.transaction(async (manager) => {
      const reservation = await this.reservationsService.create(
        {
          vehicleId: input.vehicleId,
          pickupBranchId: input.pickupBranchId,
          returnBranchId: input.returnBranchId,
          startAt: new Date(input.startAt),
          endAt: new Date(input.endAt),
          quotedTotalPriceCents: input.quotedTotalPriceCents,
          quotedCurrency: input.quotedCurrency,
          quoteFingerprint: input.quoteFingerprint,
          idempotencyKey: input.idempotencyKey,
          customerUserId: user.id,
          customerName: user.fullName,
          customerEmail: user.email,
        },
        manager,
      );

      await this.auditService.record(
        {
          actorUserId: user.id,
          source: AuditSource.MCP,
          action: 'create_reservation',
          entityType: 'reservation',
          entityId: reservation.id,
          metadata: { vehicleId: input.vehicleId },
        },
        manager,
      );

      return {
        text: `Reservation ${reservation.id} created.`,
        structuredContent: { reservation },
      };
    });
  }

  private async cancelReservation(rawInput: unknown): Promise<McpExecutionResult> {
    const input = cancelReservationInput.parse(rawInput);
    const user = this.authContext.getRequired();

    return this.dataSource.transaction(async (manager) => {
      const reservation = await this.reservationsService.cancel(
        input.reservationId,
        user.id,
        manager,
      );
      await this.auditService.record(
        {
          actorUserId: user.id,
          source: AuditSource.MCP,
          action: 'cancel_reservation',
          entityType: 'reservation',
          entityId: reservation.id,
        },
        manager,
      );

      return {
        text: `Reservation ${reservation.id} cancelled.`,
        structuredContent: { reservation },
      };
    });
  }

  private buildServer(): McpServer {
    const server = new McpServer(
      { name: 'hurtz-rental', version: '0.1.0' },
      {
        instructions:
          'Hurtz is a car-rental service. Use list_branches to discover valid pickup branches. ' +
          'Use search_vehicles with explicit ISO 8601 startAt and endAt to find availability; ' +
          'get_vehicle_details only describes a car and does not prove date-specific availability. ' +
          'Use quote_reservation for the chosen vehicle and period, show the final rental price, security deposit, dates and branches, ' +
          "then obtain the customer's explicit approval in the MCP host before calling create_reservation. " +
          'The host must confirm all write actions; tool annotations are not proof of user consent. ' +
          'Use list_my_reservations or get_reservation_details to identify an existing reservation before cancellation. ' +
          'A booking is confirmed only after create_reservation returns successfully. ' +
          'Do not ask the customer for their password, session token, or account ID: the OAuth login supplies identity.',
      },
    );

    server.registerTool(
      'list_branches',
      {
        description:
          'List currently active Hurtz rental locations (names and public addresses). ' +
          'Use this first when a customer asks about locations or is unsure which branch to choose. ' +
          'Use an exact returned branch name in search_vehicles.',
        inputSchema: emptyInput,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
      },
      async (input) => this.toProtocolResult(await this.executeTool('list_branches', input)),
    );

    server.registerTool(
      'get_vehicle_details',
      {
        description:
          'Get public details for a vehicle identified by vehicleId from search_vehicles. ' +
          'Returns make, model, features, public branch and daily rate without admin GPS or odometer. ' +
          'This does NOT check availability for dates; use quote_reservation before booking.',
        inputSchema: vehicleDetailsInput,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
      },
      async (input) => this.toProtocolResult(await this.executeTool('get_vehicle_details', input)),
    );

    server.registerTool(
      'list_my_reservations',
      {
        description:
          "List only the authenticated customer's reservations with pagination. " +
          'Use to answer booking-status questions or find a reservation ID before cancellation. ' +
          'Never request or supply a user ID or email.',
        inputSchema: myReservationsInput,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
      },
      async (input) => this.toProtocolResult(await this.executeTool('list_my_reservations', input)),
    );

    server.registerTool(
      'get_reservation_details',
      {
        description:
          'Read one reservation belonging to the currently authenticated customer using reservationId. ' +
          "Unknown and other customers' reservations are unavailable. Read-only.",
        inputSchema: reservationDetailsInput,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
      },
      async (input) =>
        this.toProtocolResult(await this.executeTool('get_reservation_details', input)),
    );

    server.registerTool(
      'search_vehicles',
      {
        description:
          'Search public rental vehicles actually available between startAt and endAt (ISO 8601 datetimes with timezone) and filter by branch, category, transmission, fuelType, seats, price or text. For valid pickup branches use list_branches. Paginate results; vehicle details alone do not guarantee availability.',
        inputSchema: searchVehiclesInput,
        annotations: { readOnlyHint: true, destructiveHint: false },
      },
      async (input) => this.toProtocolResult(await this.executeTool('search_vehicles', input)),
    );

    server.registerTool(
      'quote_reservation',
      {
        description:
          'Obtain a server-calculated quote for vehicleId, startAt and endAt. Returns dates, public vehicle, rental pricing, agreed security deposit, currency and a fingerprint of quoted terms. Show rental price, deposit, includedKmSnapshot (null means unlimited kilometres), extraKmRateSnapshot and lateReturnHourlyRateSnapshot (per started hour) to the customer; pass exact quotedTotalPriceCents, quotedCurrency and quoteFingerprint to create_reservation after explicit approval. Quotes do not place holds.',
        inputSchema: rentalPeriodInput,
        annotations: { readOnlyHint: true, destructiveHint: false },
      },
      async (input) => this.toProtocolResult(await this.executeTool('quote_reservation', input)),
    );

    server.registerTool(
      'create_reservation',
      {
        description:
          'WRITE: Actually book the car for the OAuth-authenticated Hurtz customer. Before calling, obtain quote_reservation and explicit customer consent to the vehicle, branches, exact dates, final rental price, agreed security deposit, mileage allowance and excess-kilometre/late-return rates. Pass the exact quoteFingerprint, quotedTotalPriceCents (minor currency units) and quotedCurrency; optionally a stable idempotencyKey for retries. The server rechecks pricing and availability. Do not claim a booking was made until this tool returns success.',
        inputSchema: createReservationInput,
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
      },
      async (input) => this.toProtocolResult(await this.executeTool('create_reservation', input)),
    );

    server.registerTool(
      'cancel_reservation',
      {
        description:
          'WRITE/DESTRUCTIVE: Cancel a reservation owned by the OAuth-authenticated customer. First locate it using list_my_reservations or get_reservation_details and obtain explicit confirmation in the MCP host. Cancellation is subject to rental status and pickup-time restrictions.',
        inputSchema: cancelReservationInput,
        annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
      },
      async (input) => this.toProtocolResult(await this.executeTool('cancel_reservation', input)),
    );

    return server;
  }

  private toProtocolResult(result: McpExecutionResult) {
    return {
      content: [{ type: 'text' as const, text: result.text }],
      structuredContent: result.structuredContent,
      isError: result.isError,
    };
  }
}
