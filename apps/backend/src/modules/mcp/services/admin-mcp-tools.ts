import { Injectable } from '@nestjs/common';
import { McpServer, type CallToolResult } from '@modelcontextprotocol/server';
import { z } from 'zod';

import {
  DEFAULT_PAGE,
  DEFAULT_PAGE_LIMIT,
  MAX_PAGE,
  MAX_PAGE_LIMIT,
} from '../../../common/dto/pagination';
import { MAX_MONEY_AMOUNT } from '../../../common/validation/money';
import { AdminService } from '../../admin/services/admin.service';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import { FleetService } from '../../fleet/services/fleet.service';
import { ReservationStatus } from '../../reservations/entities/reservation.entity';
import { AdminReservationView } from '../../reservations/domain/admin-reservation-view';
import { ReservationsService } from '../../reservations/services/reservations.service';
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
import { emptyObjectInput, jsonResult, MCP_ANNOTATIONS } from './mcp-tool-helpers';
import type { McpExecutionResult } from './mcp.service';

const pageFields = {
  includeTotal: z.boolean().default(true),
  page: z.number().int().min(1).max(MAX_PAGE).default(DEFAULT_PAGE),
  limit: z.number().int().min(1).max(MAX_PAGE_LIMIT).default(DEFAULT_PAGE_LIMIT),
};

const vehicleIdInput = z.object({ vehicleId: z.uuid() }).strict();
const reservationIdInput = z.object({ reservationId: z.uuid() }).strict();
const fleetListInput = z.object(pageFields).strict();
const overdueRentalsInput = z.object(pageFields).strict();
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
  readonly execute: (rawInput: unknown, actorUserId: string) => Promise<McpExecutionResult>;
}

function defineAdminTool<S extends z.ZodType<Record<string, unknown>>>(definition: {
  readonly name: string;
  readonly access: AdminToolAccess;
  readonly description: string;
  readonly inputSchema: S;
  readonly run: (input: z.output<S>, actorUserId: string) => Promise<McpExecutionResult>;
}): AdminTool {
  return {
    name: definition.name,
    access: definition.access,
    description: definition.description,
    inputSchema: definition.inputSchema,
    execute: (rawInput, actorUserId) =>
      definition.run(definition.inputSchema.parse(rawInput), actorUserId),
  };
}

const ADMIN_INSTRUCTIONS =
  'Hurtz administrator tools for fleet and rental-desk operations. ' +
  'Use admin_list_fleet or admin_get_fleet_vehicle to find a vehicleId before changing a vehicle. ' +
  'Vehicle photos are a complete ordered gallery of http(s) image URLs: call admin_list_vehicle_images, ' +
  'then pass the full desired list to admin_set_vehicle_images (the first image is the cover; omitted images are removed). ' +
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
    private readonly fleetService: FleetService,
    private readonly vehicleImagesService: VehicleImagesService,
    private readonly reservationsService: ReservationsService,
  ) {
    this.tools = new Map(this.defineTools().map((tool) => [tool.name, tool]));
  }

  has(name: string): boolean {
    return this.tools.has(name);
  }

  isWrite(name: string): boolean {
    return this.tools.get(name)?.access === 'write';
  }

  async execute(name: string, rawInput: unknown, actorUserId: string): Promise<McpExecutionResult> {
    const tool = this.tools.get(name);
    if (tool === undefined) return { text: `Unknown MCP tool: ${name}`, isError: true };
    return tool.execute(rawInput, actorUserId);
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
          annotations:
            tool.access === 'write'
              ? MCP_ANNOTATIONS.writeDestructiveIdempotent
              : MCP_ANNOTATIONS.readOnlyIdempotent,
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
        description:
          'Read fleet and reservation statistics shown on the Hurtz admin dashboard. Read-only.',
        inputSchema: emptyObjectInput,
        run: async () => jsonResult('dashboard', await this.adminService.getDashboard()),
      }),
      defineAdminTool({
        name: 'admin_list_fleet',
        access: 'read',
        description:
          'List fleet vehicles with internal data: status (maintenance blocks applied), branch, odometer, GPS, VIN and plate. Paginated.',
        inputSchema: fleetListInput,
        run: async (input) => jsonResult('vehicles', await this.fleetService.listPage(input)),
      }),
      defineAdminTool({
        name: 'admin_get_fleet_vehicle',
        access: 'read',
        description: 'Read one fleet vehicle with internal fleet data by vehicleId. Read-only.',
        inputSchema: vehicleIdInput,
        run: async ({ vehicleId }) =>
          jsonResult('vehicle', await this.fleetService.getById(vehicleId)),
      }),
      defineAdminTool({
        name: 'admin_update_fleet_vehicle',
        access: 'write',
        description:
          'WRITE: Change fleet data of one vehicle after explicit administrator approval. Only supplied fields change. ' +
          'Status can be AVAILABLE, MAINTENANCE or INACTIVE (never RENTED). Odometer cannot decrease or change while rented. ' +
          'Specifications, VIN, plate and branch are locked during active or future bookings. dailyRate is in major currency units.',
        inputSchema: updateFleetVehicleInput,
        run: async ({ vehicleId, ...changes }, actorUserId) =>
          jsonResult(
            'vehicle',
            await this.fleetService.update(vehicleId, changes, actorUserId, AuditSource.MCP),
          ),
      }),
      defineAdminTool({
        name: 'admin_list_vehicle_images',
        access: 'read',
        description:
          'List the photo gallery of a vehicle in display order (position 0 is the cover). Read-only.',
        inputSchema: vehicleIdInput,
        run: async ({ vehicleId }) =>
          jsonResult('images', await this.vehicleImagesService.list(vehicleId, true)),
      }),
      defineAdminTool({
        name: 'admin_set_vehicle_images',
        access: 'write',
        description:
          'WRITE: Replace the complete photo gallery of a vehicle after explicit administrator approval. ' +
          `Pass every photo in display order (max ${MAX_VEHICLE_IMAGES}); the first is the cover. ` +
          'Photos not in the list are removed; an empty list clears the gallery. ' +
          'Each photo needs a publicly reachable http(s) image URL and a short description. File upload is not supported.',
        inputSchema: setVehicleImagesInput,
        run: async ({ vehicleId, images }, actorUserId) =>
          jsonResult(
            'images',
            await this.vehicleImagesService.replace(
              vehicleId,
              { images },
              actorUserId,
              AuditSource.MCP,
            ),
          ),
      }),
      defineAdminTool({
        name: 'admin_list_reservations',
        access: 'read',
        description:
          'List all reservations with optional status, text query (customer name/e-mail, vehicle make/model), pick-up time range, customer account and operational view (TODAY_PICKUPS, TODAY_RETURNS, UNPAID, OVERDUE, AWAITING_INSPECTION). Each item carries its payment balance. Ordered by pick-up time. Paginated.',
        inputSchema: reservationsListInput,
        run: async (input) =>
          jsonResult('reservations', await this.reservationsService.findForAdminPage(input)),
      }),
      defineAdminTool({
        name: 'admin_get_reservation',
        access: 'read',
        description:
          'Read one reservation with customer, vehicle, pick-up and return details by reservationId. Read-only.',
        inputSchema: reservationIdInput,
        run: async ({ reservationId }) =>
          jsonResult('reservation', await this.reservationsService.getForAdmin(reservationId)),
      }),
      defineAdminTool({
        name: 'admin_list_overdue_rentals',
        access: 'read',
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
    ];
  }
}
