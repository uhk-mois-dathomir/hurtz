import { McpServer, type CallToolResult } from '@modelcontextprotocol/server';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import {
  DEFAULT_PAGE,
  DEFAULT_PAGE_LIMIT,
  MAX_PAGE,
  MAX_PAGE_LIMIT,
} from '../../../common/dto/pagination';
import { MAX_MONEY_AMOUNT } from '../../../common/validation/money';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import { UserRole } from '../../auth/entities/user.entity';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import { BranchesService } from '../../branches/services/branches.service';
import { CustomersService } from '../../customers/services/customers.service';
import { PaymentsService } from '../../payments/services/payments.service';
import { AfterHoursReturnsService } from '../../reservations/services/after-hours-returns.service';
import { VehicleInspectionItem } from '../../reservations/dto/vehicle-handover.dto';
import { HandoverStage } from '../../reservations/entities/handover-report.entity';
import { HandoverReportsService } from '../../reservations/services/handover-reports.service';
import { ReservationChangeService } from '../../reservations/services/reservation-change.service';
import { ReservationQuoteService } from '../../reservations/services/reservation-quote.service';
import {
  IDEMPOTENCY_KEY_PATTERN,
  ReservationsService,
} from '../../reservations/services/reservations.service';
import { VehicleSort } from '../../vehicles/dto/search-vehicles-query.dto';
import { FuelType, Transmission, VehicleCategory } from '../../vehicles/entities/vehicle.entity';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { updateCustomerProfileInput } from '../schemas/customer-profile.schema';
import {
  emptyObjectInput,
  jsonResult,
  MCP_ANNOTATIONS,
  type McpToolAnnotations,
} from './mcp-tool-helpers';
import type { McpExecutionResult } from './mcp.service';

const vehicleDetailsInput = z.object({
  vehicleId: z.uuid(),
});

const reservationIdInput = z.object({ reservationId: z.uuid() }).strict();

const reservationPaymentsInput = reservationIdInput
  .extend({
    includeTotal: z.boolean().optional(),
    page: z.number().int().min(1).max(MAX_PAGE).default(DEFAULT_PAGE),
    limit: z.number().int().min(1).max(MAX_PAGE_LIMIT).default(DEFAULT_PAGE_LIMIT),
  })
  .strict();

const myReservationsInput = z.object({
  includeTotal: z.boolean().optional(),
  page: z.number().int().min(1).max(MAX_PAGE).default(DEFAULT_PAGE),
  limit: z.number().int().min(1).max(DEFAULT_PAGE_LIMIT).default(20),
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
  maxTotalPrice: z.number().nonnegative().max(MAX_MONEY_AMOUNT).optional(),
  branch: z.string().min(1).max(120).optional(),
  sort: z.enum(VehicleSort).optional(),
  page: z.number().int().min(1).max(MAX_PAGE).default(DEFAULT_PAGE),
  limit: z.number().int().min(1).max(MAX_PAGE_LIMIT).default(20),
});

const driverReadinessInput = z
  .object({
    startAt: z.iso.datetime({ offset: true }).optional(),
    endAt: z.iso.datetime({ offset: true }).optional(),
  })
  .strict();

const reportAfterHoursReturnInput = reservationIdInput
  .extend({
    notes: z.string().max(500).optional(),
  })
  .strict();

const submitHandoverReportInput = reservationIdInput
  .extend({
    stage: z.enum(HandoverStage),
    odometerKm: z.number().int().min(0).max(2_147_483_647),
    fuelPercent: z.number().int().min(0).max(100).optional(),
    checklist: z
      .array(z.enum(VehicleInspectionItem))
      .refine((values) => new Set(values).size === values.length, 'Checklist items must be unique'),
    conditionNotes: z.string().max(2000).optional(),
  })
  .strict();

const approvedQuoteFields = {
  quoteFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  quotedTotalPriceCents: z.number().int().nonnegative(),
  quotedCurrency: z.string().regex(/^[A-Z]{3}$/),
};

const createReservationInput = rentalPeriodInput.extend({
  ...approvedQuoteFields,
  idempotencyKey: z.string().regex(IDEMPOTENCY_KEY_PATTERN).optional(),
});

const changePeriodInput = reservationIdInput
  .extend({
    startAt: z.iso.datetime({ offset: true }),
    endAt: z.iso.datetime({ offset: true }),
  })
  .strict();

const changeReservationInput = changePeriodInput.extend(approvedQuoteFields).strict();

interface CustomerTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: z.ZodType<Record<string, unknown>>;
  readonly annotations: McpToolAnnotations;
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
  'Use search_vehicles with explicit ISO 8601 startAt and endAt to find availability (supports sort and maxTotalPrice); ' +
  'get_vehicle_details only describes a car and does not prove date-specific availability. ' +
  'Use quote_reservation for the chosen vehicle and period, show the final rental price, dates and branches, ' +
  "then obtain the customer's explicit approval in the MCP host before calling create_reservation. " +
  'The host must confirm all write actions; tool annotations are not proof of user consent. ' +
  'Use list_my_reservations or get_reservation_details to identify an existing reservation before cancellation. ' +
  'Use get_my_profile, update_my_profile and get_my_driver_readiness for customer profile and pickup readiness; physical licence verification still happens at the counter. ' +
  'Use get_reservation_statement and list_reservation_payments for billing; card payments (Stripe Checkout or the web demo gateway) are completed only in the Hurtz web app and never through MCP. ' +
  'Never ask the customer for a card number, CVV, password, session token, or account ID: OAuth supplies identity. ' +
  'For date changes or extensions use quote_reservation_change, present all new terms, obtain explicit approval, then change_reservation. ' +
  'Use get_rental_instructions for branch opening hours, key drop instructions and agreed pickup/return terms, and report_after_hours_return after dropping off keys outside opening hours. ' +
  'Use list_handover_reports to check submitted customer hand-over reports and open stages, and submit_handover_report (after explicit customer approval) to record a pick-up or return checklist, odometer, fuel level and condition notes. ' +
  'A booking is confirmed only after create_reservation returns successfully. ' +
  'If a tool returns RATE_LIMITED, wait retryAfterSeconds before retrying; do not immediately repeat the call.';

@Injectable()
export class CustomerMcpTools {
  private readonly tools: ReadonlyMap<string, CustomerTool>;

  constructor(
    private readonly reservationsService: ReservationsService,
    private readonly quoteService: ReservationQuoteService,
    private readonly changeService: ReservationChangeService,
    private readonly afterHoursReturnsService: AfterHoursReturnsService,
    private readonly handoverReportsService: HandoverReportsService,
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

    this.registerTools(server, callTool);
    return server;
  }

  registerTools(
    server: McpServer,
    callTool: (name: string, input: unknown) => Promise<CallToolResult>,
  ): void {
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
  }

  private async getMyProfile(user: AuthenticatedUser): Promise<McpExecutionResult> {
    const profile = await this.customersService.getProfile(user.id);
    return jsonResult('profile', {
      fullName: user.fullName,
      email: user.email,
      phone: profile.phone,
      dateOfBirth: profile.dateOfBirth,
      driverLicenseNumber: profile.driverLicenseNumber,
      driverLicenseValidUntil: profile.driverLicenseValidUntil,
      driverLicenseCategories: profile.driverLicenseCategories,
    });
  }

  private async getRentalInstructions(
    { reservationId }: z.output<typeof reservationIdInput>,
    user: AuthenticatedUser,
  ): Promise<McpExecutionResult> {
    const reservation = await this.reservationsService.getByCustomerId(reservationId, user.id);
    const [pickupBranch, returnBranch, profile] = await Promise.all([
      this.branchesService.getPublicById(reservation.pickupBranchId),
      this.branchesService.getPublicById(reservation.returnBranchId),
      this.customersService.getProfile(user.id),
    ]);
    return jsonResult('instructions', {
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
    });
  }

  private defineTools(): CustomerTool[] {
    return [
      defineCustomerTool({
        name: 'list_branches',
        description:
          'List currently active Hurtz rental locations (names and public addresses). ' +
          'Use this first when a customer asks about locations or is unsure which branch to choose. ' +
          'Use an exact returned branch name in search_vehicles.',
        inputSchema: emptyObjectInput,
        annotations: MCP_ANNOTATIONS.readOnlyIdempotent,
        run: async () => jsonResult('branches', await this.branchesService.listActive()),
      }),
      defineCustomerTool({
        name: 'get_vehicle_details',
        description:
          'Get public details for a vehicle identified by vehicleId from search_vehicles. ' +
          'Returns make, model, features, public branch and daily rate without admin GPS or odometer. ' +
          'This does NOT check availability for dates; use quote_reservation before booking.',
        inputSchema: vehicleDetailsInput,
        annotations: MCP_ANNOTATIONS.readOnlyIdempotent,
        // Public DTO intentionally excludes internal fleet state, live GPS and odometer.
        run: async ({ vehicleId }) =>
          jsonResult('vehicle', await this.vehiclesService.getById(vehicleId)),
      }),
      defineCustomerTool({
        name: 'list_my_reservations',
        description:
          "List only the authenticated customer's reservations with pagination. " +
          'Use to answer booking-status questions or find a reservation ID before cancellation. ' +
          'Never request or supply a user ID or email.',
        inputSchema: myReservationsInput,
        annotations: MCP_ANNOTATIONS.readOnlyIdempotent,
        run: async (input, user) =>
          jsonResult(
            'reservations',
            await this.reservationsService.findByCustomerPage(user.id, input),
          ),
      }),
      defineCustomerTool({
        name: 'get_reservation_details',
        description:
          'Read one reservation belonging to the currently authenticated customer using reservationId. ' +
          "Unknown and other customers' reservations are unavailable. Read-only.",
        inputSchema: reservationIdInput,
        annotations: MCP_ANNOTATIONS.readOnlyIdempotent,
        run: async ({ reservationId }, user) =>
          jsonResult(
            'reservation',
            await this.reservationsService.getByCustomerId(reservationId, user.id),
          ),
      }),
      defineCustomerTool({
        name: 'search_vehicles',
        description:
          'Search public rental vehicles actually available between startAt and endAt (ISO 8601 datetimes with timezone) and filter by branch, category, transmission, fuelType, seats, price or text. For valid pickup branches use list_branches. Paginate results; vehicle details alone do not guarantee availability.',
        inputSchema: searchVehiclesInput,
        annotations: MCP_ANNOTATIONS.readOnly,
        run: async (input) =>
          jsonResult(
            'vehicles',
            await this.reservationsService.findAvailableVehicles({
              ...input,
              startAt: new Date(input.startAt),
              endAt: new Date(input.endAt),
            }),
          ),
      }),
      defineCustomerTool({
        name: 'quote_reservation',
        description:
          'Obtain a server-calculated quote for vehicleId, startAt and endAt. Returns dates, public vehicle, rental price, currency and a fingerprint of quoted terms. Show the final rental price to the customer; pass exact quotedTotalPriceCents, quotedCurrency and quoteFingerprint to create_reservation after explicit approval. Quotes do not place holds.',
        inputSchema: rentalPeriodInput,
        annotations: MCP_ANNOTATIONS.readOnly,
        run: async (input) =>
          jsonResult(
            'quote',
            await this.quoteService.quote({
              vehicleId: input.vehicleId,
              pickupBranchId: input.pickupBranchId,
              returnBranchId: input.returnBranchId,
              startAt: new Date(input.startAt),
              endAt: new Date(input.endAt),
            }),
          ),
      }),
      defineCustomerTool({
        name: 'create_reservation',
        description:
          'WRITE: Actually book the car for the OAuth-authenticated Hurtz customer. Before calling, obtain quote_reservation and explicit customer consent to the vehicle, branches, exact dates, final rental price. Pass the exact quoteFingerprint, quotedTotalPriceCents (minor currency units) and quotedCurrency; optionally a stable idempotencyKey for retries. The server rechecks pricing and availability. Do not claim a booking was made until this tool returns success.',
        inputSchema: createReservationInput,
        annotations: MCP_ANNOTATIONS.writeCreate,
        run: async (input, user) => {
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
        },
      }),
      defineCustomerTool({
        name: 'cancel_reservation',
        description:
          'WRITE/DESTRUCTIVE: Cancel a reservation owned by the OAuth-authenticated customer. First locate it using list_my_reservations or get_reservation_details and obtain explicit confirmation in the MCP host. Cancellation is subject to rental status and pickup-time restrictions.',
        inputSchema: reservationIdInput,
        annotations: MCP_ANNOTATIONS.writeDestructiveIdempotent,
        run: async ({ reservationId }, user) => {
          const reservation = await this.reservationsService.cancel(
            reservationId,
            user.id,
            undefined,
            AuditSource.MCP,
          );
          return {
            text: `Reservation ${reservation.id} cancelled.`,
            structuredContent: { reservation },
          };
        },
      }),
      defineCustomerTool({
        name: 'get_my_profile',
        description:
          'Read your authenticated customer profile, contact details and driver-license details. Never supply a user ID. Does not verify a license.',
        inputSchema: emptyObjectInput,
        annotations: MCP_ANNOTATIONS.readOnlyIdempotent,
        run: (_input, user) => this.getMyProfile(user),
      }),
      defineCustomerTool({
        name: 'update_my_profile',
        description:
          'WRITE: Update only your phone, date of birth or driver-license details after explicit customer approval. Null clears a field. The license must be valid at pickup. Cannot change identity, email, password or roles.',
        inputSchema: updateCustomerProfileInput,
        annotations: MCP_ANNOTATIONS.writeDestructiveIdempotent,
        run: async (input, user) => {
          await this.customersService.updateProfile(user.id, input, AuditSource.MCP);
          return this.getMyProfile(user);
        },
      }),
      defineCustomerTool({
        name: 'get_reservation_statement',
        description:
          'Read the billing statement for your own reservation: booked and current price, paid and refunded amounts, remaining balance or overpayment and payment status. Amounts are in major currency units. Does not collect payments or issue refunds.',
        inputSchema: reservationIdInput,
        annotations: MCP_ANNOTATIONS.readOnlyIdempotent,
        run: async ({ reservationId }, user) => {
          if (user.role === UserRole.ADMIN) {
            await this.reservationsService.getByCustomerId(reservationId, user.id);
          }
          return jsonResult('statement', await this.paymentsService.statement(reservationId, user));
        },
      }),
      defineCustomerTool({
        name: 'list_reservation_payments',
        description:
          'Read payment and refund records for your own reservation, including status, method, provider, amount and currency in major units. Does not initiate payment; card payments (Stripe Checkout or the demo gateway) are completed only in the Hurtz web app.',
        inputSchema: reservationPaymentsInput,
        annotations: MCP_ANNOTATIONS.readOnlyIdempotent,
        run: async ({ reservationId, page, limit, includeTotal }, user) => {
          if (user.role === UserRole.ADMIN) {
            await this.reservationsService.getByCustomerId(reservationId, user.id);
          }
          return jsonResult(
            'payments',
            await this.paymentsService.list(reservationId, user, page, limit, includeTotal),
          );
        },
      }),
      defineCustomerTool({
        name: 'get_rental_instructions',
        description:
          'Read pickup and return dates, branch addresses, opening hours, time zones, after-hours key drop instructions, agreed daily price and driver-license details for your own reservation. Does not record pickup or return. Null opening hours mean unspecified; do not invent hours or guarantee pickup eligibility.',
        inputSchema: reservationIdInput,
        annotations: MCP_ANNOTATIONS.readOnlyIdempotent,
        run: (input, user) => this.getRentalInstructions(input, user),
      }),
      defineCustomerTool({
        name: 'quote_reservation_change',
        description:
          'Read-only server quote for changing dates of your own reservation, keeping the vehicle and both branches. Before pickup you can reschedule; after pickup you can only extend endAt while retaining startAt. Expired, completed, cancelled and no-show rentals cannot change. Preserves the agreed daily rate. Returns previous and proposed dates, full new rental price, price difference and fingerprint. A lower price does not automatically issue a refund. No hold is placed.',
        inputSchema: changePeriodInput,
        annotations: MCP_ANNOTATIONS.readOnlyIdempotent,
        run: async (input, user) =>
          jsonResult(
            'quote',
            await this.changeService.quoteChangeForCustomer(user.id, {
              reservationId: input.reservationId,
              startAt: new Date(input.startAt),
              endAt: new Date(input.endAt),
            }),
          ),
      }),
      defineCustomerTool({
        name: 'change_reservation',
        description:
          'WRITE: Apply a quoted date change or extension to your own reservation. First call quote_reservation_change and show previous/proposed dates, full new total, price difference, currency. Obtain explicit customer approval and pass exact quoteFingerprint, quotedTotalPriceCents (minor currency units) and quotedCurrency. Server rechecks ownership, availability and terms transactionally. Does not charge or refund money. After a lost response read reservation details before retrying; stale quotes are rejected.',
        inputSchema: changeReservationInput,
        annotations: MCP_ANNOTATIONS.writeDestructive,
        run: async (input, user) =>
          jsonResult(
            'reservation',
            await this.changeService.changeForCustomer(
              user.id,
              {
                ...input,
                startAt: new Date(input.startAt),
                endAt: new Date(input.endAt),
              },
              AuditSource.MCP,
            ),
          ),
      }),
      defineCustomerTool({
        name: 'get_my_driver_readiness',
        description:
          'Check whether your driver profile is complete for a planned rental interval (optional startAt and endAt ISO 8601 datetimes; defaults to today). Read-only; physical licence inspection still happens at pickup.',
        inputSchema: driverReadinessInput,
        annotations: MCP_ANNOTATIONS.readOnlyIdempotent,
        run: async (input, user) => {
          const startAt = input.startAt !== undefined ? new Date(input.startAt) : undefined;
          const endAt = input.endAt !== undefined ? new Date(input.endAt) : startAt;
          return jsonResult(
            'readiness',
            await this.customersService.getDriverReadiness(user.id, startAt, endAt),
          );
        },
      }),
      defineCustomerTool({
        name: 'report_after_hours_return',
        description:
          'WRITE: Report that you dropped off the vehicle and keys outside opening hours for your own active picked-up rental. Obtain explicit customer confirmation first. Does not complete the rental; staff must still inspect and close it.',
        inputSchema: reportAfterHoursReturnInput,
        annotations: MCP_ANNOTATIONS.writeDestructiveIdempotent,
        run: async ({ reservationId, notes }, user) =>
          jsonResult(
            'reservation',
            await this.afterHoursReturnsService.report(
              reservationId,
              user.id,
              { notes },
              AuditSource.MCP,
            ),
          ),
      }),
      defineCustomerTool({
        name: 'list_handover_reports',
        description:
          'Read your own submitted hand-over reports (PICKUP / RETURN checklist, odometer, fuel level and condition notes) and which stages are currently open for reporting. Read-only.',
        inputSchema: reservationIdInput,
        annotations: MCP_ANNOTATIONS.readOnlyIdempotent,
        run: async ({ reservationId }, user) =>
          jsonResult(
            'handoverReports',
            await this.handoverReportsService.listForCustomer(reservationId, user.id),
          ),
      }),
      defineCustomerTool({
        name: 'submit_handover_report',
        description:
          'WRITE: Submit your own immutable hand-over report (PICKUP or RETURN) with inspection checklist, odometer reading, optional fuel percent and condition notes for your own reservation after explicit customer approval. ' +
          'Each stage can be submitted once within the reporting window; conditionNotes is required whenever any inspection item is left unticked. Does not complete the rental or change vehicle state.',
        inputSchema: submitHandoverReportInput,
        annotations: MCP_ANNOTATIONS.writeCreate,
        run: async ({ reservationId, ...input }, user) =>
          jsonResult(
            'handoverReport',
            await this.handoverReportsService.submit(
              reservationId,
              user.id,
              input,
              AuditSource.MCP,
            ),
          ),
      }),
    ];
  }
}
