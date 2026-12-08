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
import { MAX_CUSTOMER_QUERY_LENGTH } from '../../admin/dto/admin-customers.dto';
import { AdminService } from '../../admin/services/admin.service';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import {
  CUSTOMER_PHONE_MAX_LENGTH,
  CUSTOMER_PHONE_PATTERN,
} from '../../customers/dto/update-customer-profile.dto';
import { CustomersService } from '../../customers/services/customers.service';
import { FleetService } from '../../fleet/services/fleet.service';
import { PaymentMethod } from '../../payments/entities/payment.entity';
import { PaymentsService } from '../../payments/services/payments.service';
import { AdminReservationView } from '../../reservations/domain/admin-reservation-view';
import { MAX_CANCELLATION_REASON_LENGTH } from '../../reservations/domain/reservation-helpers';
import { VehicleInspectionItem } from '../../reservations/dto/vehicle-handover.dto';
import { ReservationStatus } from '../../reservations/entities/reservation.entity';
import { HandoverReportsService } from '../../reservations/services/handover-reports.service';
import { RentalLifecycleService } from '../../reservations/services/rental-lifecycle.service';
import { ReservationChangeService } from '../../reservations/services/reservation-change.service';
import { ReservationQuoteService } from '../../reservations/services/reservation-quote.service';
import {
  IDEMPOTENCY_KEY_PATTERN,
  ReservationsService,
} from '../../reservations/services/reservations.service';
import { VehicleSort } from '../../vehicles/dto/search-vehicles-query.dto';
import {
  MAX_IMAGE_DESCRIPTION_LENGTH,
  MAX_IMAGE_URL_LENGTH,
  MAX_VEHICLE_IMAGES,
} from '../../vehicles/dto/vehicle-images.dto';
import {
  FuelType,
  Transmission,
  VehicleCategory,
  VehicleStatus,
} from '../../vehicles/entities/vehicle.entity';
import { VehicleImagesService } from '../../vehicles/services/vehicle-images.service';
import { normalizeVin, VIN_PATTERN } from '../../vehicles/validation/vin';
import { updateCustomerProfileInput } from '../schemas/customer-profile.schema';
import {
  emptyObjectInput,
  jsonResult,
  MCP_ANNOTATIONS,
  type McpToolAnnotations,
} from './mcp-tool-helpers';
import type { McpExecutionResult } from './mcp.service';

const pageFields = {
  includeTotal: z.boolean().default(true),
  page: z.number().int().min(1).max(MAX_PAGE).default(DEFAULT_PAGE),
  limit: z.number().int().min(1).max(MAX_PAGE_LIMIT).default(DEFAULT_PAGE_LIMIT),
};

const vehicleIdInput = z.object({ vehicleId: z.uuid() }).strict();
const reservationIdInput = z.object({ reservationId: z.uuid() }).strict();
const customerUserIdInput = z.object({ userId: z.uuid() }).strict();
const fleetListInput = z.object(pageFields).strict();
const overdueRentalsInput = z.object(pageFields).strict();

const customersListInput = z
  .object({
    ...pageFields,
    query: z.string().max(MAX_CUSTOMER_QUERY_LENGTH).optional(),
  })
  .strict();

const createCustomerInput = z
  .object({
    fullName: z.string().trim().min(2).max(120),
    email: z.email().max(254),
    phone: z.string().max(CUSTOMER_PHONE_MAX_LENGTH).regex(CUSTOMER_PHONE_PATTERN),
  })
  .strict();

const adminUpdateCustomerProfileInput = z
  .object({
    userId: z.uuid(),
    ...updateCustomerProfileInput.shape,
  })
  .strict()
  .refine((input) => Object.keys(input).some((field) => field !== 'userId'), {
    message: 'Provide at least one profile field',
  });

const customerDriverReadinessInput = customerUserIdInput
  .extend({
    startAt: z.iso.datetime({ offset: true }).optional(),
    endAt: z.iso.datetime({ offset: true }).optional(),
  })
  .strict();

const reservationsListInput = z
  .object({
    ...pageFields,
    status: z.enum(ReservationStatus).optional(),
    query: z.string().max(120).optional(),
    startFrom: z.iso.datetime({ offset: true }).optional(),
    startTo: z.iso.datetime({ offset: true }).optional(),
    order: z.enum(['ASC', 'DESC']).default('DESC'),
    view: z.enum(AdminReservationView).optional(),
    customerUserId: z.uuid().optional(),
  })
  .strict();

const searchAvailableVehiclesInput = z
  .object({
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
    includeTotal: z.boolean().default(true),
    page: z.number().int().min(1).max(MAX_PAGE).default(DEFAULT_PAGE),
    limit: z.number().int().min(1).max(MAX_PAGE_LIMIT).default(20),
  })
  .strict();

const approvedQuoteFields = {
  quoteFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  quotedTotalPriceCents: z.number().int().nonnegative(),
  quotedCurrency: z.string().regex(/^[A-Z]{3}$/),
};

const quoteReservationInput = z
  .object({
    vehicleId: z.uuid(),
    pickupBranchId: z.uuid().optional(),
    returnBranchId: z.uuid().optional(),
    startAt: z.iso.datetime({ offset: true }),
    endAt: z.iso.datetime({ offset: true }),
  })
  .strict();

const createAdminReservationInput = quoteReservationInput
  .extend({
    customerUserId: z.uuid(),
    ...approvedQuoteFields,
    idempotencyKey: z.string().regex(IDEMPOTENCY_KEY_PATTERN).optional(),
  })
  .strict();

const changePeriodInput = reservationIdInput
  .extend({
    startAt: z.iso.datetime({ offset: true }),
    endAt: z.iso.datetime({ offset: true }),
  })
  .strict();

const changeReservationInput = changePeriodInput.extend(approvedQuoteFields).strict();

const cancelReservationInput = reservationIdInput
  .extend({
    reason: z.string().min(1).max(MAX_CANCELLATION_REASON_LENGTH).optional(),
  })
  .strict();

const handoverBaseFields = {
  odometerKm: z.number().int().min(0).max(2_147_483_647),
  fuelPercent: z.number().int().min(0).max(100).optional(),
  conditionNotes: z.string().max(2000).optional(),
  inspectionChecklist: z
    .array(z.enum(VehicleInspectionItem))
    .refine((values) => new Set(values).size === values.length, 'Checklist items must be unique')
    .optional(),
};

const pickupReservationInput = reservationIdInput
  .extend({
    ...handoverBaseFields,
    documentsVerified: z.literal(true),
  })
  .strict();

const returnReservationInput = reservationIdInput.extend(handoverBaseFields).strict();

const reservationPaymentsInput = reservationIdInput.extend(pageFields).strict();

const recordOfficePaymentInput = reservationIdInput
  .extend({
    amount: z.number().positive().max(MAX_MONEY_AMOUNT).multipleOf(0.01),
    method: z.enum([PaymentMethod.CASH, PaymentMethod.BANK_TRANSFER]),
  })
  .strict();

const vehicleImageInput = z
  .object({
    url: z
      .url()
      .max(MAX_IMAGE_URL_LENGTH)
      .regex(/^https?:\/\/\S+$/, 'Image URL must be an http(s) URL without whitespace')
      .refine((value) => {
        const url = new URL(value);
        return url.username === '' && url.password === '';
      }, 'Image URL must not contain credentials'),
    description: z
      .string()
      .max(MAX_IMAGE_DESCRIPTION_LENGTH)
      .regex(/\S/, 'Description cannot be blank'),
  })
  .strict();
const setVehicleImagesInput = vehicleIdInput
  .extend({ images: z.array(vehicleImageInput).max(MAX_VEHICLE_IMAGES) })
  .strict();

const updateFleetVehicleInput = vehicleIdInput
  .extend({
    make: z.string().min(1).max(80).optional(),
    model: z.string().min(1).max(80).optional(),
    registrationPlate: z.string().min(2).max(20).optional(),
    vin: z
      .string()
      .refine(
        (value) => VIN_PATTERN.test(normalizeVin(value)),
        'VIN must be exactly 17 characters without I, O or Q',
      )
      .optional(),
    category: z.enum(VehicleCategory).optional(),
    transmission: z.enum(Transmission).optional(),
    fuelType: z.enum(FuelType).optional(),
    seats: z.number().int().min(1).max(20).optional(),
    dailyRate: z.number().min(0).max(MAX_MONEY_AMOUNT).multipleOf(0.01).optional(),
    branchName: z.string().min(1).max(120).optional(),
    odometerKm: z.number().int().min(0).max(2_147_483_647).optional(),
    // RENTED belongs to the reservation pick-up/return workflow.
    status: z
      .enum([VehicleStatus.AVAILABLE, VehicleStatus.MAINTENANCE, VehicleStatus.INACTIVE])
      .optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
  })
  .strict()
  .refine((input) => Object.keys(input).some((field) => field !== 'vehicleId'), {
    message: 'Provide at least one field to change',
  });

type AdminToolAccess = 'read' | 'write';

interface AdminTool {
  readonly name: string;
  readonly access: AdminToolAccess;
  readonly description: string;
  readonly inputSchema: z.ZodType<Record<string, unknown>>;
  readonly annotations: McpToolAnnotations;
  readonly execute: (rawInput: unknown, actor: AuthenticatedUser) => Promise<McpExecutionResult>;
}

function defineAdminTool<S extends z.ZodType<Record<string, unknown>>>(definition: {
  readonly name: string;
  readonly access: AdminToolAccess;
  readonly description: string;
  readonly inputSchema: S;
  readonly annotations: McpToolAnnotations;
  readonly run: (input: z.output<S>, actor: AuthenticatedUser) => Promise<McpExecutionResult>;
}): AdminTool {
  return {
    name: definition.name,
    access: definition.access,
    description: definition.description,
    inputSchema: definition.inputSchema,
    annotations: definition.annotations,
    execute: (rawInput, actor) => definition.run(definition.inputSchema.parse(rawInput), actor),
  };
}

const ADMIN_INSTRUCTIONS =
  'Hurtz administrator tools for fleet, customer and rental-desk operations. ' +
  'Administrators may also use customer self-service tools (such as get_my_profile, update_my_profile, list_my_reservations and create_reservation) for their own personal account and bookings; customer tools are strictly scoped to the signed-in user. ' +
  'Use admin_list_customers / admin_get_customer to locate a customer or administrator account, or admin_create_customer for a walk-in/phone customer without online login. ' +
  'Use admin_get_customer_driver_readiness and admin_update_customer_profile to check and complete driver details before pick-up. ' +
  'To create a booking: call admin_search_available_vehicles, then admin_quote_reservation, present the exact quote and customer, ' +
  'obtain explicit administrator approval in the host, and pass exact quoteFingerprint, quotedTotalPriceCents and quotedCurrency to admin_create_reservation. ' +
  'For date changes call admin_quote_reservation_change before admin_change_reservation. ' +
  'Before pick-up call admin_get_pickup_readiness; admin_pickup_reservation requires physical document verification (documentsVerified: true) and full driver readiness. ' +
  'Use admin_list_handover_reports to inspect customer-submitted pick-up and return hand-over reports alongside the staff record. ' +
  'Use admin_get_reservation_statement and admin_list_reservation_payments to inspect balances; admin_record_payment records only staff-confirmed CASH or BANK_TRANSFER payments. ' +
  'Card payments (Stripe Checkout or the demo gateway) and refunds/voids remain web-only for safety; never ask for card numbers, CVV, passwords or tokens. ' +
  'The host must obtain explicit administrator approval before every WRITE tool; tool annotations are not consent. ' +
  'RENTED status, pick-up and return are managed only by the rental-desk workflow. ' +
  'If a tool returns RATE_LIMITED, wait retryAfterSeconds before retrying.';

/**
 * Administrator MCP surface. It is served only to ADMIN accounts and calls the same
 * exported domain services as the admin REST controllers, so business rules and
 * audit records stay in one place.
 */
@Injectable()
export class AdminMcpTools {
  private readonly tools: ReadonlyMap<string, AdminTool>;

  constructor(
    private readonly adminService: AdminService,
    private readonly customersService: CustomersService,
    private readonly fleetService: FleetService,
    private readonly vehicleImagesService: VehicleImagesService,
    private readonly reservationsService: ReservationsService,
    private readonly quoteService: ReservationQuoteService,
    private readonly changeService: ReservationChangeService,
    private readonly lifecycleService: RentalLifecycleService,
    private readonly handoverReportsService: HandoverReportsService,
    private readonly paymentsService: PaymentsService,
  ) {
    this.tools = new Map(this.defineTools().map((tool) => [tool.name, tool]));
  }

  has(name: string): boolean {
    return this.tools.has(name);
  }

  isWrite(name: string): boolean {
    return this.tools.get(name)?.access === 'write';
  }

  async execute(
    name: string,
    rawInput: unknown,
    actor: AuthenticatedUser,
  ): Promise<McpExecutionResult> {
    const tool = this.tools.get(name);
    if (tool === undefined) return { text: `Unknown MCP tool: ${name}`, isError: true };
    return tool.execute(rawInput, actor);
  }

  buildServer(callTool: (name: string, input: unknown) => Promise<CallToolResult>): McpServer {
    const server = new McpServer(
      { name: 'hurtz-admin', version: '0.1.0' },
      { instructions: ADMIN_INSTRUCTIONS },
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

  private defineTools(): AdminTool[] {
    return [
      defineAdminTool({
        name: 'admin_get_dashboard',
        access: 'read',
        annotations: MCP_ANNOTATIONS.readOnlyIdempotent,
        description:
          'Read fleet and reservation statistics shown on the Hurtz admin dashboard. Read-only.',
        inputSchema: emptyObjectInput,
        run: async () => jsonResult('dashboard', await this.adminService.getDashboard()),
      }),
      defineAdminTool({
        name: 'admin_list_fleet',
        access: 'read',
        annotations: MCP_ANNOTATIONS.readOnlyIdempotent,
        description:
          'List fleet vehicles with internal data: status (maintenance blocks applied), branch, odometer, GPS, VIN and plate. Paginated.',
        inputSchema: fleetListInput,
        run: async (input) => jsonResult('vehicles', await this.fleetService.listPage(input)),
      }),
      defineAdminTool({
        name: 'admin_get_fleet_vehicle',
        access: 'read',
        annotations: MCP_ANNOTATIONS.readOnlyIdempotent,
        description: 'Read one fleet vehicle with internal fleet data by vehicleId. Read-only.',
        inputSchema: vehicleIdInput,
        run: async ({ vehicleId }) =>
          jsonResult('vehicle', await this.fleetService.getById(vehicleId)),
      }),
      defineAdminTool({
        name: 'admin_update_fleet_vehicle',
        access: 'write',
        annotations: MCP_ANNOTATIONS.writeDestructiveIdempotent,
        description:
          'WRITE: Change fleet data of one vehicle after explicit administrator approval. Only supplied fields change. ' +
          'Status can be AVAILABLE, MAINTENANCE or INACTIVE (never RENTED). Odometer cannot decrease or change while rented. ' +
          'Specifications, VIN, plate and branch are locked during active or future bookings. dailyRate is in major currency units.',
        inputSchema: updateFleetVehicleInput,
        run: async ({ vehicleId, ...changes }, actor) =>
          jsonResult(
            'vehicle',
            await this.fleetService.update(vehicleId, changes, actor.id, AuditSource.MCP),
          ),
      }),
      defineAdminTool({
        name: 'admin_list_vehicle_images',
        access: 'read',
        annotations: MCP_ANNOTATIONS.readOnlyIdempotent,
        description:
          'List the photo gallery of a vehicle in display order (position 0 is the cover). Read-only.',
        inputSchema: vehicleIdInput,
        run: async ({ vehicleId }) =>
          jsonResult('images', await this.vehicleImagesService.list(vehicleId, true)),
      }),
      defineAdminTool({
        name: 'admin_set_vehicle_images',
        access: 'write',
        annotations: MCP_ANNOTATIONS.writeDestructiveIdempotent,
        description:
          'WRITE: Replace the complete photo gallery of a vehicle after explicit administrator approval. ' +
          `Pass every photo in display order (max ${MAX_VEHICLE_IMAGES}); the first is the cover. ` +
          'Photos not in the list are removed; an empty list clears the gallery. ' +
          'Each photo needs a publicly reachable http(s) image URL and a short description. File upload is not supported.',
        inputSchema: setVehicleImagesInput,
        run: async ({ vehicleId, images }, actor) =>
          jsonResult(
            'images',
            await this.vehicleImagesService.replace(
              vehicleId,
              { images },
              actor.id,
              AuditSource.MCP,
            ),
          ),
      }),
      defineAdminTool({
        name: 'admin_list_customers',
        access: 'read',
        annotations: MCP_ANNOTATIONS.readOnlyIdempotent,
        description:
          'Search and list customer and administrator records (both online accounts and offline walk-in customers) by name, e-mail or phone. Paginated.',
        inputSchema: customersListInput,
        run: async (input) => jsonResult('customers', await this.adminService.listCustomers(input)),
      }),
      defineAdminTool({
        name: 'admin_get_customer',
        access: 'read',
        annotations: MCP_ANNOTATIONS.readOnlyIdempotent,
        description:
          'Read one customer record, driver profile, readiness summary and reservation counts by userId. Read-only.',
        inputSchema: customerUserIdInput,
        run: async ({ userId }) =>
          jsonResult('customer', await this.adminService.getCustomer(userId)),
      }),
      defineAdminTool({
        name: 'admin_create_customer',
        access: 'write',
        annotations: MCP_ANNOTATIONS.writeCreate,
        description:
          'WRITE: Create a walk-in or phone customer record without online login credentials (PENDING status) after explicit administrator approval. ' +
          'Requires fullName, real email and phone. Never creates a login session or OAuth grant; rejects duplicate emails.',
        inputSchema: createCustomerInput,
        run: async (input, actor) =>
          jsonResult(
            'customer',
            await this.adminService.createCustomer(input, actor.id, AuditSource.MCP),
          ),
      }),
      defineAdminTool({
        name: 'admin_update_customer_profile',
        access: 'write',
        annotations: MCP_ANNOTATIONS.writeDestructiveIdempotent,
        description:
          'WRITE: Update a customer driver profile (phone, dateOfBirth, driverLicenseNumber, driverLicenseValidUntil, driverLicenseCategories) after explicit administrator approval. Null clears a field.',
        inputSchema: adminUpdateCustomerProfileInput,
        run: async ({ userId, ...changes }, actor) =>
          jsonResult(
            'profile',
            await this.customersService.updateProfile(userId, changes, AuditSource.MCP, actor.id),
          ),
      }),
      defineAdminTool({
        name: 'admin_get_customer_driver_readiness',
        access: 'read',
        annotations: MCP_ANNOTATIONS.readOnlyIdempotent,
        description:
          'Evaluate a customer driver profile against all pickup rules (contact phone, age 18+, licence number, category B, validity through rental end) for an optional startAt/endAt interval (defaults to today). Read-only.',
        inputSchema: customerDriverReadinessInput,
        run: async ({ userId, startAt, endAt }) => {
          const parsedStart = startAt !== undefined ? new Date(startAt) : undefined;
          const parsedEnd = endAt !== undefined ? new Date(endAt) : parsedStart;
          return jsonResult(
            'readiness',
            await this.customersService.getDriverReadiness(userId, parsedStart, parsedEnd),
          );
        },
      }),
      defineAdminTool({
        name: 'admin_search_available_vehicles',
        access: 'read',
        annotations: MCP_ANNOTATIONS.readOnly,
        description:
          'Search vehicles actually available between startAt and endAt (ISO 8601 datetimes with timezone) with filters (query, branch, category, transmission, fuelType, seats, maxDailyRate, maxTotalPrice, sort) and pagination.',
        inputSchema: searchAvailableVehiclesInput,
        run: async (input) =>
          jsonResult(
            'vehicles',
            await this.reservationsService.findAvailableVehiclesPage({
              ...input,
              startAt: new Date(input.startAt),
              endAt: new Date(input.endAt),
            }),
          ),
      }),
      defineAdminTool({
        name: 'admin_quote_reservation',
        access: 'read',
        annotations: MCP_ANNOTATIONS.readOnly,
        description:
          'Obtain an authoritative server quote for a vehicle, rental interval and branches before creating an admin reservation. Returns totalPrice, totalPriceCents, currency and fingerprint. Does not place a hold.',
        inputSchema: quoteReservationInput,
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
      defineAdminTool({
        name: 'admin_create_reservation',
        access: 'write',
        annotations: MCP_ANNOTATIONS.writeCreate,
        description:
          'WRITE: Create a reservation on behalf of a customer or administrator account (online or offline PENDING record). ' +
          'First call admin_quote_reservation, verify customerUserId and obtain explicit administrator approval. ' +
          'Pass exact quoteFingerprint, quotedTotalPriceCents and quotedCurrency; server revalidates availability and pricing transactionally.',
        inputSchema: createAdminReservationInput,
        run: async (input, actor) =>
          jsonResult(
            'reservation',
            await this.reservationsService.createForAdmin(
              {
                customerUserId: input.customerUserId,
                vehicleId: input.vehicleId,
                pickupBranchId: input.pickupBranchId,
                returnBranchId: input.returnBranchId,
                startAt: new Date(input.startAt),
                endAt: new Date(input.endAt),
                quoteFingerprint: input.quoteFingerprint,
                quotedTotalPriceCents: input.quotedTotalPriceCents,
                quotedCurrency: input.quotedCurrency,
                idempotencyKey: input.idempotencyKey,
              },
              actor.id,
              AuditSource.MCP,
            ),
          ),
      }),
      defineAdminTool({
        name: 'admin_list_reservations',
        access: 'read',
        annotations: MCP_ANNOTATIONS.readOnlyIdempotent,
        description:
          'List all reservations with optional status, text query (customer name/e-mail, vehicle make/model), pick-up time range, customer account and operational view (TODAY_PICKUPS, TODAY_RETURNS, UNPAID, OVERDUE, AWAITING_INSPECTION). Each item carries its payment balance. Ordered by pick-up time. Paginated.',
        inputSchema: reservationsListInput,
        run: async (input) =>
          jsonResult('reservations', await this.reservationsService.findForAdminPage(input)),
      }),
      defineAdminTool({
        name: 'admin_get_reservation',
        access: 'read',
        annotations: MCP_ANNOTATIONS.readOnlyIdempotent,
        description:
          'Read one reservation with customer, vehicle, pick-up and return details by reservationId. Read-only.',
        inputSchema: reservationIdInput,
        run: async ({ reservationId }) =>
          jsonResult('reservation', await this.reservationsService.getForAdmin(reservationId)),
      }),
      defineAdminTool({
        name: 'admin_quote_reservation_change',
        access: 'read',
        annotations: MCP_ANNOTATIONS.readOnlyIdempotent,
        description:
          'Read-only server quote for changing dates or extending an existing reservation on behalf of a customer. Returns new price, price difference and fingerprint.',
        inputSchema: changePeriodInput,
        run: async (input) =>
          jsonResult(
            'quote',
            await this.changeService.quoteChangeForAdmin({
              reservationId: input.reservationId,
              startAt: new Date(input.startAt),
              endAt: new Date(input.endAt),
            }),
          ),
      }),
      defineAdminTool({
        name: 'admin_change_reservation',
        access: 'write',
        annotations: MCP_ANNOTATIONS.writeDestructive,
        description:
          'WRITE: Apply a quoted date change or extension to a reservation after explicit administrator approval. ' +
          'Call admin_quote_reservation_change first and pass exact quoteFingerprint, quotedTotalPriceCents and quotedCurrency.',
        inputSchema: changeReservationInput,
        run: async (input, actor) =>
          jsonResult(
            'reservation',
            await this.changeService.changeForAdmin(
              actor.id,
              {
                reservationId: input.reservationId,
                startAt: new Date(input.startAt),
                endAt: new Date(input.endAt),
                quoteFingerprint: input.quoteFingerprint,
                quotedTotalPriceCents: input.quotedTotalPriceCents,
                quotedCurrency: input.quotedCurrency,
              },
              AuditSource.MCP,
            ),
          ),
      }),
      defineAdminTool({
        name: 'admin_cancel_reservation',
        access: 'write',
        annotations: MCP_ANNOTATIONS.writeDestructiveIdempotent,
        description:
          'WRITE/DESTRUCTIVE: Cancel an uncollected reservation after explicit administrator approval (also allowed after scheduled pick-up time if not yet picked up).',
        inputSchema: cancelReservationInput,
        run: async ({ reservationId, reason }, actor) =>
          jsonResult(
            'reservation',
            await this.reservationsService.cancelForAdmin(
              reservationId,
              actor.id,
              reason,
              AuditSource.MCP,
            ),
          ),
      }),
      defineAdminTool({
        name: 'admin_list_overdue_rentals',
        access: 'read',
        annotations: MCP_ANNOTATIONS.readOnlyIdempotent,
        description: 'List picked-up rentals whose scheduled return time has passed. Paginated.',
        inputSchema: overdueRentalsInput,
        run: async ({ page, limit, includeTotal }) =>
          jsonResult(
            'reservations',
            await this.reservationsService.findOverdueRentalsForAdminPage(
              page,
              limit,
              includeTotal,
            ),
          ),
      }),
      defineAdminTool({
        name: 'admin_get_driver_verification',
        access: 'read',
        annotations: MCP_ANNOTATIONS.readOnlyIdempotent,
        description:
          'Read the driver licence verification snapshot recorded on a reservation. Read-only.',
        inputSchema: reservationIdInput,
        run: async ({ reservationId }) =>
          jsonResult(
            'verification',
            await this.reservationsService.getDriverVerificationForAdmin(reservationId),
          ),
      }),
      defineAdminTool({
        name: 'admin_get_pickup_readiness',
        access: 'read',
        annotations: MCP_ANNOTATIONS.readOnly,
        description:
          'Check authoritative server-side pickup readiness for a reservation (status, 12h pickup window, branch opening hours, vehicle availability, driver profile readiness, and informative payment status). Read-only.',
        inputSchema: reservationIdInput,
        run: async ({ reservationId }) =>
          jsonResult('readiness', await this.lifecycleService.getPickupReadiness(reservationId)),
      }),
      defineAdminTool({
        name: 'admin_list_handover_reports',
        access: 'read',
        annotations: MCP_ANNOTATIONS.readOnlyIdempotent,
        description:
          'Read the customer-submitted pick-up and return hand-over reports (checklist, odometer, fuel level, condition notes) and open reporting stages for any reservation. Read-only.',
        inputSchema: reservationIdInput,
        run: async ({ reservationId }) =>
          jsonResult(
            'handoverReports',
            await this.handoverReportsService.listForAdmin(reservationId),
          ),
      }),
      defineAdminTool({
        name: 'admin_pickup_reservation',
        access: 'write',
        annotations: MCP_ANNOTATIONS.writeDestructive,
        description:
          'WRITE: Record vehicle hand-over (pick-up) after explicit administrator approval and physical verification of the driving licence and ID (documentsVerified must be true). ' +
          'Transitions the vehicle to RENTED and enforces all server-side driver, branch and time-window rules.',
        inputSchema: pickupReservationInput,
        run: async ({ reservationId, ...dto }, actor) =>
          jsonResult(
            'reservation',
            await this.lifecycleService.pickupForAdmin(
              reservationId,
              dto,
              actor.id,
              AuditSource.MCP,
            ),
          ),
      }),
      defineAdminTool({
        name: 'admin_return_reservation',
        access: 'write',
        annotations: MCP_ANNOTATIONS.writeDestructive,
        description:
          'WRITE: Record vehicle return and complete an active rental after explicit administrator approval. ' +
          'Odometer cannot decrease below pick-up reading; transitions the vehicle back to AVAILABLE at the return branch.',
        inputSchema: returnReservationInput,
        run: async ({ reservationId, ...dto }, actor) =>
          jsonResult(
            'reservation',
            await this.lifecycleService.returnForAdmin(
              reservationId,
              dto,
              actor.id,
              AuditSource.MCP,
            ),
          ),
      }),
      defineAdminTool({
        name: 'admin_mark_no_show',
        access: 'write',
        annotations: MCP_ANNOTATIONS.writeDestructiveIdempotent,
        description:
          'WRITE/DESTRUCTIVE: Mark an uncollected reservation as NO_SHOW after its scheduled pick-up time has passed and after explicit administrator approval.',
        inputSchema: reservationIdInput,
        run: async ({ reservationId }, actor) =>
          jsonResult(
            'reservation',
            await this.lifecycleService.markNoShowForAdmin(
              reservationId,
              actor.id,
              AuditSource.MCP,
            ),
          ),
      }),
      defineAdminTool({
        name: 'admin_get_reservation_statement',
        access: 'read',
        annotations: MCP_ANNOTATIONS.readOnlyIdempotent,
        description:
          'Read the authoritative billing statement for any reservation (booked/current price, paid/refunded totals, remaining balance or overpayment, payment status). Read-only.',
        inputSchema: reservationIdInput,
        run: async ({ reservationId }, actor) =>
          jsonResult('statement', await this.paymentsService.statement(reservationId, actor)),
      }),
      defineAdminTool({
        name: 'admin_list_reservation_payments',
        access: 'read',
        annotations: MCP_ANNOTATIONS.readOnlyIdempotent,
        description: 'Read payment and refund history for any reservation. Paginated. Read-only.',
        inputSchema: reservationPaymentsInput,
        run: async ({ reservationId, page, limit, includeTotal }, actor) =>
          jsonResult(
            'payments',
            await this.paymentsService.list(reservationId, actor, page, limit, includeTotal),
          ),
      }),
      defineAdminTool({
        name: 'admin_record_payment',
        access: 'write',
        annotations: MCP_ANNOTATIONS.writeCreate,
        description:
          'WRITE: Record a CASH or BANK_TRANSFER payment actually received by the rental office after explicit administrator approval. ' +
          'Never use for CARD payments (those stay in the web app via Stripe Checkout or the demo gateway) and never exceed the remaining balance.',
        inputSchema: recordOfficePaymentInput,
        run: async (input, actor) =>
          jsonResult(
            'payment',
            await this.paymentsService.create(input, actor.id, AuditSource.MCP),
          ),
      }),
    ];
  }
}
