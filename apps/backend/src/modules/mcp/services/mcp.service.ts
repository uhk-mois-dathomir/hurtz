import { PostgresRateLimiter } from '../../../common/security/postgres-rate-limiter';
import { MAX_PAGE } from '../../../common/dto/pagination';
import { WriteRateLimitException } from '../../../common/security/user-write-rate-limiter';
import { ForbiddenException, Injectable, OnModuleDestroy } from '@nestjs/common';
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

import { UserRole } from '../../auth/entities/user.entity';
import { CustomersService } from '../../customers/services/customers.service';
import { PaymentsService } from '../../payments/services/payments.service';
import { updateCustomerProfileInput } from '../schemas/customer-profile.schema';
import { type RateLimitRule, type RateLimiter } from '../../../common/security/rate-limit';

const MCP_TOOL_RULE: RateLimitRule = {
  method: 'tools/call',
  path: '/mcp',
  limit: 240,
  windowMs: 60_000,
};
const MCP_WRITE_RULE: RateLimitRule = { ...MCP_TOOL_RULE, limit: 30 };

const writeTools = new Set([
  'create_reservation',
  'cancel_reservation',
  'update_my_profile',
  'change_reservation',
]);

const emptyInput = z.object({}).strict();

const vehicleDetailsInput = z.object({
  vehicleId: z.uuid(),
});

const reservationDetailsInput = z.object({
  reservationId: z.uuid(),
});

const myReservationsInput = z.object({
  includeTotal: z.boolean().optional(),
  page: z.number().int().min(1).max(MAX_PAGE).default(1),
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
  page: z.number().int().min(1).max(MAX_PAGE).default(1),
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

const changePeriodInput = z
  .object({
    reservationId: z.uuid(),
    startAt: z.iso.datetime({ offset: true }),
    endAt: z.iso.datetime({ offset: true }),
  })
  .strict();
const changeReservationInput = changePeriodInput.extend({
  quoteFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  quotedTotalPriceCents: z.number().int().nonnegative(),
  quotedCurrency: z.string().regex(/^[A-Z]{3}$/),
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
  private readonly toolLimiter: RateLimiter;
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
    private readonly customersService: CustomersService,
    private readonly paymentsService: PaymentsService,
    rateLimiter: PostgresRateLimiter,
  ) {
    this.toolLimiter = rateLimiter;
  }

  async executeTool(name: string, rawInput: unknown): Promise<McpExecutionResult> {
    this.authContext.requireScope(writeTools.has(name) ? 'mcp:write' : 'mcp:read');
    const user = this.authContext.getRequired();
    if (user.role !== UserRole.CUSTOMER) {
      throw new ForbiddenException('MCP tools are available only to customers');
    }
    // Count actual tool executions, independently of REST, transport handshakes,
    // IP addresses and OAuth token rotation. All clients of one account share a budget.
    let decision = await this.toolLimiter.consume(`tools:${user.id}`, MCP_TOOL_RULE, Date.now());
    if (decision.status === 'allowed' && writeTools.has(name)) {
      decision = await this.toolLimiter.consume(`writes:${user.id}`, MCP_WRITE_RULE, Date.now());
    }
    if (decision.status === 'throttled') {
      return {
        text: `Too many MCP tool calls. Wait ${decision.retryAfterSeconds} seconds before retrying.`,
        structuredContent: { code: 'RATE_LIMITED', retryAfterSeconds: decision.retryAfterSeconds },
        isError: true,
      };
    }
    try {
      return await this.dispatchTool(name, rawInput);
    } catch (error: unknown) {
      if (!(error instanceof WriteRateLimitException)) throw error;
      return {
        text: error.message,
        structuredContent: { code: 'RATE_LIMITED', retryAfterSeconds: error.retryAfterSeconds },
        isError: true,
      };
    }
  }

  private dispatchTool(name: string, rawInput: unknown): Promise<McpExecutionResult> {
    switch (name) {
      case 'quote_reservation_change':
        return this.quoteReservationChange(rawInput);
      case 'change_reservation':
        return this.changeReservation(rawInput);
      case 'get_my_profile':
        return this.getMyProfile(rawInput);
      case 'update_my_profile':
        return this.updateMyProfile(rawInput);
      case 'get_reservation_statement':
        return this.getReservationStatement(rawInput);
      case 'list_reservation_payments':
        return this.listReservationPayments(rawInput);
      case 'get_rental_instructions':
        return this.getRentalInstructions(rawInput);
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
        return Promise.resolve({ text: `Unknown MCP tool: ${name}`, isError: true });
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.handler.close();
  }

  private async quoteReservationChange(rawInput: unknown): Promise<McpExecutionResult> {
    const input = changePeriodInput.parse(rawInput);
    const quote = await this.reservationsService.quoteChangeForCustomer(
      this.authContext.getRequired().id,
      {
        reservationId: input.reservationId,
        startAt: new Date(input.startAt),
        endAt: new Date(input.endAt),
      },
    );
    return { text: JSON.stringify(quote), structuredContent: { quote } };
  }

  private async changeReservation(rawInput: unknown): Promise<McpExecutionResult> {
    const input = changeReservationInput.parse(rawInput);
    const reservation = await this.reservationsService.changeForCustomer(
      this.authContext.getRequired().id,
      {
        ...input,
        startAt: new Date(input.startAt),
        endAt: new Date(input.endAt),
      },
      AuditSource.MCP,
    );
    return { text: JSON.stringify(reservation), structuredContent: { reservation } };
  }

  private async getMyProfile(rawInput: unknown): Promise<McpExecutionResult> {
    emptyInput.parse(rawInput);
    const user = this.authContext.getRequired();
    const profile = await this.customersService.getProfile(user.id);
    const result = {
      fullName: user.fullName,
      email: user.email,
      phone: profile.phone,
      dateOfBirth: profile.dateOfBirth,
      driverLicenseNumber: profile.driverLicenseNumber,
      driverLicenseValidUntil: profile.driverLicenseValidUntil,
      driverLicenseCategories: profile.driverLicenseCategories,
    };
    return { text: JSON.stringify(result), structuredContent: { profile: result } };
  }

  private async updateMyProfile(rawInput: unknown): Promise<McpExecutionResult> {
    const input = updateCustomerProfileInput.parse(rawInput);
    const user = this.authContext.getRequired();
    await this.customersService.updateProfile(user.id, input, AuditSource.MCP);
    return this.getMyProfile({});
  }

  private async getReservationStatement(rawInput: unknown): Promise<McpExecutionResult> {
    const { reservationId } = reservationDetailsInput.strict().parse(rawInput);
    const user = this.authContext.getRequired();
    const statement = await this.paymentsService.statement(reservationId, user);
    return { text: JSON.stringify(statement), structuredContent: { statement } };
  }

  private async listReservationPayments(rawInput: unknown): Promise<McpExecutionResult> {
    const { reservationId, page, limit, includeTotal } = reservationDetailsInput
      .extend({
        includeTotal: z.boolean().optional(),
        page: z.number().int().min(1).max(MAX_PAGE).default(1),
        limit: z.number().int().min(1).max(100).default(50),
      })
      .strict()
      .parse(rawInput);
    const payments = await this.paymentsService.list(
      reservationId,
      this.authContext.getRequired(),
      page,
      limit,
      includeTotal,
    );
    return { text: JSON.stringify(payments), structuredContent: { payments } };
  }

  private async getRentalInstructions(rawInput: unknown): Promise<McpExecutionResult> {
    const { reservationId } = reservationDetailsInput.strict().parse(rawInput);
    const user = this.authContext.getRequired();
    const reservation = await this.reservationsService.getByCustomerId(reservationId, user.id);
    const [pickupBranch, returnBranch, profile] = await Promise.all([
      this.branchesService.getPublicById(reservation.pickupBranchId),
      this.branchesService.getPublicById(reservation.returnBranchId),
      this.customersService.getProfile(user.id),
    ]);
    const instructions = {
      reservationId,
      reservationNumber: reservation.reservationNumber,
      status: reservation.status,
      pickup: { at: reservation.startAt, branch: pickupBranch },
      return: { at: reservation.endAt, branch: returnBranch },
      terms: { dailyRate: reservation.dailyRateSnapshot, currency: reservation.currency },
      driverLicense: {
        validUntil: profile.driverLicenseValidUntil,
        categories: profile.driverLicenseCategories,
      },
      guidance:
        'Pick-up requires a current category B driver license. ' +
        'Branch opening hours and timeZone are local to each branch; null openingHours means unspecified. ' +
        'License details shown here do not guarantee eligibility on the pickup date. ' +
        'Only the rental desk can record actual pickup and return.',
    };
    return { text: JSON.stringify(instructions), structuredContent: { instructions } };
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
          'Use quote_reservation for the chosen vehicle and period, show the final rental price, dates and branches, ' +
          "then obtain the customer's explicit approval in the MCP host before calling create_reservation. " +
          'The host must confirm all write actions; tool annotations are not proof of user consent. ' +
          'Use list_my_reservations or get_reservation_details to identify an existing reservation before cancellation. ' +
          'Use get_my_profile and update_my_profile for customer profile details; license details are checked on pickup. ' +
          'Use get_reservation_statement and list_reservation_payments for billing; no online payment links are available. ' +
          'For date changes or extensions use quote_reservation_change, present all new terms, obtain explicit approval, then change_reservation. ' +
          'Use get_rental_instructions for branch opening hours and agreed pickup/return terms. ' +
          'A booking is confirmed only after create_reservation returns successfully. ' +
          'If a tool returns RATE_LIMITED, wait retryAfterSeconds before retrying; do not immediately repeat the call. ' +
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
          'Obtain a server-calculated quote for vehicleId, startAt and endAt. Returns dates, public vehicle, rental price, currency and a fingerprint of quoted terms. Show the final rental price to the customer; pass exact quotedTotalPriceCents, quotedCurrency and quoteFingerprint to create_reservation after explicit approval. Quotes do not place holds.',
        inputSchema: rentalPeriodInput,
        annotations: { readOnlyHint: true, destructiveHint: false },
      },
      async (input) => this.toProtocolResult(await this.executeTool('quote_reservation', input)),
    );

    server.registerTool(
      'create_reservation',
      {
        description:
          'WRITE: Actually book the car for the OAuth-authenticated Hurtz customer. Before calling, obtain quote_reservation and explicit customer consent to the vehicle, branches, exact dates, final rental price. Pass the exact quoteFingerprint, quotedTotalPriceCents (minor currency units) and quotedCurrency; optionally a stable idempotencyKey for retries. The server rechecks pricing and availability. Do not claim a booking was made until this tool returns success.',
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

    server.registerTool(
      'get_my_profile',
      {
        description:
          'Read your authenticated customer profile, contact details and driver-license details. Never supply a user ID. Does not verify a license.',
        inputSchema: emptyInput,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
      },
      async (input) => this.toProtocolResult(await this.executeTool('get_my_profile', input)),
    );
    server.registerTool(
      'update_my_profile',
      {
        description:
          'WRITE: Update only your phone, date of birth or driver-license details after explicit customer approval. Null clears a field. The license must be valid at pickup. Cannot change identity, email, password or roles.',
        inputSchema: updateCustomerProfileInput,
        annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
      },
      async (input) => this.toProtocolResult(await this.executeTool('update_my_profile', input)),
    );
    server.registerTool(
      'get_reservation_statement',
      {
        description:
          'Read the billing statement for your own reservation: base rent, rental payments and remaining balance. Amounts are in major currency units.  Does not collect payments or issue refunds.',
        inputSchema: reservationDetailsInput.strict(),
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
      },
      async (input) =>
        this.toProtocolResult(await this.executeTool('get_reservation_statement', input)),
    );
    server.registerTool(
      'list_reservation_payments',
      {
        description:
          'Read payment and refund records for your own reservation, including status, method, amount and currency in major units. Does not initiate payment; Hurtz currently has no online payment-link provider.',
        inputSchema: reservationDetailsInput
          .extend({
            includeTotal: z.boolean().optional(),
            page: z.number().int().min(1).max(MAX_PAGE).default(1),
            limit: z.number().int().min(1).max(100).default(50),
          })
          .strict(),
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
      },
      async (input) =>
        this.toProtocolResult(await this.executeTool('list_reservation_payments', input)),
    );
    server.registerTool(
      'get_rental_instructions',
      {
        description:
          'Read pickup and return dates, branch addresses, opening hours and time zones, agreed daily price and driver-license details for your own reservation. Does not record pickup or return. Null opening hours mean unspecified; do not invent hours or guarantee pickup eligibility.',
        inputSchema: reservationDetailsInput.strict(),
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
      },
      async (input) =>
        this.toProtocolResult(await this.executeTool('get_rental_instructions', input)),
    );

    server.registerTool(
      'quote_reservation_change',
      {
        description:
          'Read-only server quote for changing dates of your own reservation, keeping the vehicle and both branches. Before pickup you can reschedule; after pickup you can only extend endAt while retaining startAt. Expired, completed, cancelled and no-show rentals cannot change. Preserves the agreed daily rate. Returns previous and proposed dates, full new rental price, price difference and fingerprint. A lower price does not automatically issue a refund. No hold is placed.',
        inputSchema: changePeriodInput,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
      },
      async (input) =>
        this.toProtocolResult(await this.executeTool('quote_reservation_change', input)),
    );
    server.registerTool(
      'change_reservation',
      {
        description:
          'WRITE: Apply a quoted date change or extension to your own reservation. First call quote_reservation_change and show previous/proposed dates, full new total, price difference, currency. Obtain explicit customer approval and pass exact quoteFingerprint, quotedTotalPriceCents (minor currency units) and quotedCurrency. Server rechecks ownership, availability and terms transactionally. Does not charge or refund money. After a lost response read reservation details before retrying; stale quotes are rejected.',
        inputSchema: changeReservationInput,
        annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
      },
      async (input) => this.toProtocolResult(await this.executeTool('change_reservation', input)),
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
