import { McpServer, type CallToolResult } from '@modelcontextprotocol/server';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { MAX_PAGE } from '../../../common/dto/pagination';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import { BranchesService } from '../../branches/services/branches.service';
import { CustomersService } from '../../customers/services/customers.service';
import { PaymentsService } from '../../payments/services/payments.service';
import { ReservationsService } from '../../reservations/services/reservations.service';
import { FuelType, Transmission, VehicleCategory } from '../../vehicles/entities/vehicle.entity';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { updateCustomerProfileInput } from '../schemas/customer-profile.schema';
import type { McpExecutionResult } from './mcp.service';

const emptyInput = z.object({}).strict();

const vehicleDetailsInput = z.object({
  vehicleId: z.uuid(),
});

const reservationDetailsInput = z.object({
  reservationId: z.uuid(),
});

const strictReservationDetailsInput = reservationDetailsInput.strict();

const reservationPaymentsInput = reservationDetailsInput
  .extend({
    includeTotal: z.boolean().optional(),
    page: z.number().int().min(1).max(MAX_PAGE).default(1),
    limit: z.number().int().min(1).max(100).default(50),
  })
  .strict();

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

interface CustomerTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: z.ZodType<Record<string, unknown>>;
  readonly annotations: {
    readonly readOnlyHint: boolean;
    readonly destructiveHint: boolean;
    readonly idempotentHint?: boolean;
  };
  readonly execute: (rawInput: unknown, user: AuthenticatedUser) => Promise<McpExecutionResult>;
}

function defineCustomerTool<S extends CustomerTool['inputSchema']>(
  definition: Omit<CustomerTool, 'inputSchema' | 'execute'> & {
    readonly inputSchema: S;
    readonly run: (input: z.output<S>, user: AuthenticatedUser) => Promise<McpExecutionResult>;
  },
): CustomerTool {
  const { run, ...tool } = definition;
  return {
    ...tool,
    execute: (rawInput, user) => run(tool.inputSchema.parse(rawInput), user),
  };
}

const CUSTOMER_INSTRUCTIONS =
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
  'Use get_rental_instructions for branch opening hours, key drop instructions and agreed pickup/return terms. ' +
  'A booking is confirmed only after create_reservation returns successfully. ' +
  'If a tool returns RATE_LIMITED, wait retryAfterSeconds before retrying; do not immediately repeat the call. ' +
  'Do not ask the customer for their password, session token, or account ID: the OAuth login supplies identity.';

@Injectable()
export class CustomerMcpTools {
  private readonly tools: ReadonlyMap<string, CustomerTool>;

  constructor(
    private readonly reservationsService: ReservationsService,
    private readonly vehiclesService: VehiclesService,
    private readonly branchesService: BranchesService,
    private readonly customersService: CustomersService,
    private readonly paymentsService: PaymentsService,
  ) {
    this.tools = new Map(this.defineTools().map((tool) => [tool.name, tool]));
  }

  has(name: string): boolean {
    return this.tools.has(name);
  }

  isWrite(name: string): boolean {
    return this.tools.get(name)?.annotations.readOnlyHint === false;
  }

  async execute(
    name: string,
    rawInput: unknown,
    user: AuthenticatedUser,
  ): Promise<McpExecutionResult> {
    const tool = this.tools.get(name);
    if (tool === undefined) {
      return { text: `Unknown MCP tool: ${name}`, isError: true };
    }
    return tool.execute(rawInput, user);
  }

  buildServer(callTool: (name: string, input: unknown) => Promise<CallToolResult>): McpServer {
    const server = new McpServer(
      { name: 'hurtz-rental', version: '0.1.0' },
      { instructions: CUSTOMER_INSTRUCTIONS },
    );

    for (const tool of this.tools.values()) {
      server.registerTool(
        tool.name,
        {
          description: tool.description,
          inputSchema: tool.inputSchema,
          annotations: tool.annotations,
        },
        (input) => callTool(tool.name, input),
      );
    }
    return server;
  }

  private async quoteReservationChange(
    input: z.output<typeof changePeriodInput>,
    user: AuthenticatedUser,
  ): Promise<McpExecutionResult> {
    const quote = await this.reservationsService.quoteChangeForCustomer(user.id, {
      reservationId: input.reservationId,
      startAt: new Date(input.startAt),
      endAt: new Date(input.endAt),
    });
    return { text: JSON.stringify(quote), structuredContent: { quote } };
  }

  private async changeReservation(
    input: z.output<typeof changeReservationInput>,
    user: AuthenticatedUser,
  ): Promise<McpExecutionResult> {
    const reservation = await this.reservationsService.changeForCustomer(
      user.id,
      {
        ...input,
        startAt: new Date(input.startAt),
        endAt: new Date(input.endAt),
      },
      AuditSource.MCP,
    );
    return { text: JSON.stringify(reservation), structuredContent: { reservation } };
  }

  private async getMyProfile(user: AuthenticatedUser): Promise<McpExecutionResult> {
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

  private async updateMyProfile(
    input: z.output<typeof updateCustomerProfileInput>,
    user: AuthenticatedUser,
  ): Promise<McpExecutionResult> {
    await this.customersService.updateProfile(user.id, input, AuditSource.MCP);
    return this.getMyProfile(user);
  }

  private async getReservationStatement(
    { reservationId }: z.output<typeof strictReservationDetailsInput>,
    user: AuthenticatedUser,
  ): Promise<McpExecutionResult> {
    const statement = await this.paymentsService.statement(reservationId, user);
    return { text: JSON.stringify(statement), structuredContent: { statement } };
  }

  private async listReservationPayments(
    { reservationId, page, limit, includeTotal }: z.output<typeof reservationPaymentsInput>,
    user: AuthenticatedUser,
  ): Promise<McpExecutionResult> {
    const payments = await this.paymentsService.list(
      reservationId,
      user,
      page,
      limit,
      includeTotal,
    );
    return { text: JSON.stringify(payments), structuredContent: { payments } };
  }

  private async getRentalInstructions(
    { reservationId }: z.output<typeof strictReservationDetailsInput>,
    user: AuthenticatedUser,
  ): Promise<McpExecutionResult> {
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

  private async listBranches(): Promise<McpExecutionResult> {
    const branches = await this.branchesService.listActive();
    return {
      text: JSON.stringify(branches),
      structuredContent: { branches },
    };
  }

  private async getVehicleDetails(
    input: z.output<typeof vehicleDetailsInput>,
  ): Promise<McpExecutionResult> {
    // Public DTO intentionally excludes internal fleet state, live GPS and odometer.
    const vehicle = await this.vehiclesService.getById(input.vehicleId);
    return {
      text: JSON.stringify(vehicle),
      structuredContent: { vehicle },
    };
  }

  private async listMyReservations(
    input: z.output<typeof myReservationsInput>,
    user: AuthenticatedUser,
  ): Promise<McpExecutionResult> {
    const reservations = await this.reservationsService.findByCustomerPage(user.id, input);
    return {
      text: JSON.stringify(reservations),
      structuredContent: { reservations },
    };
  }

  private async getReservationDetails(
    input: z.output<typeof reservationDetailsInput>,
    user: AuthenticatedUser,
  ): Promise<McpExecutionResult> {
    const reservation = await this.reservationsService.getByCustomerId(
      input.reservationId,
      user.id,
    );
    return {
      text: JSON.stringify(reservation),
      structuredContent: { reservation },
    };
  }

  private async searchVehicles(
    input: z.output<typeof searchVehiclesInput>,
  ): Promise<McpExecutionResult> {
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

  private async quoteReservation(
    input: z.output<typeof rentalPeriodInput>,
  ): Promise<McpExecutionResult> {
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

  private async createReservation(
    input: z.output<typeof createReservationInput>,
    user: AuthenticatedUser,
  ): Promise<McpExecutionResult> {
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
      AuditSource.MCP,
    );
    return {
      text: `Reservation ${reservation.id} created.`,
      structuredContent: { reservation },
    };
  }

  private async cancelReservation(
    input: z.output<typeof cancelReservationInput>,
    user: AuthenticatedUser,
  ): Promise<McpExecutionResult> {
    const reservation = await this.reservationsService.cancel(
      input.reservationId,
      user.id,
      undefined,
      AuditSource.MCP,
    );
    return {
      text: `Reservation ${reservation.id} cancelled.`,
      structuredContent: { reservation },
    };
  }

  private defineTools(): CustomerTool[] {
    return [
      defineCustomerTool({
        name: 'list_branches',
        description:
          'List currently active Hurtz rental locations (names and public addresses). ' +
          'Use this first when a customer asks about locations or is unsure which branch to choose. ' +
          'Use an exact returned branch name in search_vehicles.',
        inputSchema: emptyInput,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
        run: () => this.listBranches(),
      }),
      defineCustomerTool({
        name: 'get_vehicle_details',
        description:
          'Get public details for a vehicle identified by vehicleId from search_vehicles. ' +
          'Returns make, model, features, public branch and daily rate without admin GPS or odometer. ' +
          'This does NOT check availability for dates; use quote_reservation before booking.',
        inputSchema: vehicleDetailsInput,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
        run: (input) => this.getVehicleDetails(input),
      }),
      defineCustomerTool({
        name: 'list_my_reservations',
        description:
          "List only the authenticated customer's reservations with pagination. " +
          'Use to answer booking-status questions or find a reservation ID before cancellation. ' +
          'Never request or supply a user ID or email.',
        inputSchema: myReservationsInput,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
        run: (input, user) => this.listMyReservations(input, user),
      }),
      defineCustomerTool({
        name: 'get_reservation_details',
        description:
          'Read one reservation belonging to the currently authenticated customer using reservationId. ' +
          "Unknown and other customers' reservations are unavailable. Read-only.",
        inputSchema: reservationDetailsInput,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
        run: (input, user) => this.getReservationDetails(input, user),
      }),
      defineCustomerTool({
        name: 'search_vehicles',
        description:
          'Search public rental vehicles actually available between startAt and endAt (ISO 8601 datetimes with timezone) and filter by branch, category, transmission, fuelType, seats, price or text. For valid pickup branches use list_branches. Paginate results; vehicle details alone do not guarantee availability.',
        inputSchema: searchVehiclesInput,
        annotations: { readOnlyHint: true, destructiveHint: false },
        run: (input) => this.searchVehicles(input),
      }),
      defineCustomerTool({
        name: 'quote_reservation',
        description:
          'Obtain a server-calculated quote for vehicleId, startAt and endAt. Returns dates, public vehicle, rental price, currency and a fingerprint of quoted terms. Show the final rental price to the customer; pass exact quotedTotalPriceCents, quotedCurrency and quoteFingerprint to create_reservation after explicit approval. Quotes do not place holds.',
        inputSchema: rentalPeriodInput,
        annotations: { readOnlyHint: true, destructiveHint: false },
        run: (input) => this.quoteReservation(input),
      }),
      defineCustomerTool({
        name: 'create_reservation',
        description:
          'WRITE: Actually book the car for the OAuth-authenticated Hurtz customer. Before calling, obtain quote_reservation and explicit customer consent to the vehicle, branches, exact dates, final rental price. Pass the exact quoteFingerprint, quotedTotalPriceCents (minor currency units) and quotedCurrency; optionally a stable idempotencyKey for retries. The server rechecks pricing and availability. Do not claim a booking was made until this tool returns success.',
        inputSchema: createReservationInput,
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
        run: (input, user) => this.createReservation(input, user),
      }),
      defineCustomerTool({
        name: 'cancel_reservation',
        description:
          'WRITE/DESTRUCTIVE: Cancel a reservation owned by the OAuth-authenticated customer. First locate it using list_my_reservations or get_reservation_details and obtain explicit confirmation in the MCP host. Cancellation is subject to rental status and pickup-time restrictions.',
        inputSchema: cancelReservationInput,
        annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
        run: (input, user) => this.cancelReservation(input, user),
      }),
      defineCustomerTool({
        name: 'get_my_profile',
        description:
          'Read your authenticated customer profile, contact details and driver-license details. Never supply a user ID. Does not verify a license.',
        inputSchema: emptyInput,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
        run: (_input, user) => this.getMyProfile(user),
      }),
      defineCustomerTool({
        name: 'update_my_profile',
        description:
          'WRITE: Update only your phone, date of birth or driver-license details after explicit customer approval. Null clears a field. The license must be valid at pickup. Cannot change identity, email, password or roles.',
        inputSchema: updateCustomerProfileInput,
        annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
        run: (input, user) => this.updateMyProfile(input, user),
      }),
      defineCustomerTool({
        name: 'get_reservation_statement',
        description:
          'Read the billing statement for your own reservation: base rent, rental payments and remaining balance. Amounts are in major currency units.  Does not collect payments or issue refunds.',
        inputSchema: strictReservationDetailsInput,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
        run: (input, user) => this.getReservationStatement(input, user),
      }),
      defineCustomerTool({
        name: 'list_reservation_payments',
        description:
          'Read payment and refund records for your own reservation, including status, method, amount and currency in major units. Does not initiate payment; Hurtz currently has no online payment-link provider.',
        inputSchema: reservationPaymentsInput,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
        run: (input, user) => this.listReservationPayments(input, user),
      }),
      defineCustomerTool({
        name: 'get_rental_instructions',
        description:
          'Read pickup and return dates, branch addresses, opening hours, time zones, after-hours key drop instructions, agreed daily price and driver-license details for your own reservation. Does not record pickup or return. Null opening hours mean unspecified; do not invent hours or guarantee pickup eligibility.',
        inputSchema: strictReservationDetailsInput,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
        run: (input, user) => this.getRentalInstructions(input, user),
      }),
      defineCustomerTool({
        name: 'quote_reservation_change',
        description:
          'Read-only server quote for changing dates of your own reservation, keeping the vehicle and both branches. Before pickup you can reschedule; after pickup you can only extend endAt while retaining startAt. Expired, completed, cancelled and no-show rentals cannot change. Preserves the agreed daily rate. Returns previous and proposed dates, full new rental price, price difference and fingerprint. A lower price does not automatically issue a refund. No hold is placed.',
        inputSchema: changePeriodInput,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
        run: (input, user) => this.quoteReservationChange(input, user),
      }),
      defineCustomerTool({
        name: 'change_reservation',
        description:
          'WRITE: Apply a quoted date change or extension to your own reservation. First call quote_reservation_change and show previous/proposed dates, full new total, price difference, currency. Obtain explicit customer approval and pass exact quoteFingerprint, quotedTotalPriceCents (minor currency units) and quotedCurrency. Server rechecks ownership, availability and terms transactionally. Does not charge or refund money. After a lost response read reservation details before retrying; stale quotes are rejected.',
        inputSchema: changeReservationInput,
        annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
        run: (input, user) => this.changeReservation(input, user),
      }),
    ];
  }
}
