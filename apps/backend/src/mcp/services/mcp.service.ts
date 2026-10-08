import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { DataSource } from 'typeorm';
import { z } from 'zod';

import { AuditSource } from '../../modules/audit/entities/audit-log.entity';
import { AuditService } from '../../modules/audit/services/audit.service';
import { RequestAuthContextService } from '../../modules/auth/services/request-auth-context.service';
import { ReservationsService } from '../../modules/reservations/services/reservations.service';
import {
  FuelType,
  Transmission,
  VehicleCategory,
} from '../../modules/vehicles/entities/vehicle.entity';

const rentalPeriodInput = z.object({
  vehicleId: z.uuid(),
  startAt: z.iso.datetime(),
  endAt: z.iso.datetime(),
});

const searchVehiclesInput = z.object({
  startAt: z.iso.datetime(),
  endAt: z.iso.datetime(),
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
  idempotencyKey: z.string().min(1).max(128).regex(/^[!-~]+$/).optional(),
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
  ) {}

  async executeTool(name: string, rawInput: unknown): Promise<McpExecutionResult> {
    this.authContext.requireScope(name === 'create_reservation' || name === 'cancel_reservation' ? 'mcp:write' : 'mcp:read');
    switch (name) {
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
      const reservation = await this.reservationsService.create({
        vehicleId: input.vehicleId,
        startAt: new Date(input.startAt),
        endAt: new Date(input.endAt),
        quotedTotalPriceCents: input.quotedTotalPriceCents,
        quotedCurrency: input.quotedCurrency,
        quoteFingerprint: input.quoteFingerprint,
        idempotencyKey: input.idempotencyKey,
        customerUserId: user.id,
        customerName: user.fullName,
        customerEmail: user.email,
      }, manager);

      await this.auditService.record({
        actorUserId: user.id,
        source: AuditSource.MCP,
        action: 'create_reservation',
        entityType: 'reservation',
        entityId: reservation.id,
        metadata: { vehicleId: input.vehicleId },
      }, manager);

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
      const reservation = await this.reservationsService.cancel(input.reservationId, user.id, manager);
      await this.auditService.record({
        actorUserId: user.id,
        source: AuditSource.MCP,
        action: 'cancel_reservation',
        entityType: 'reservation',
        entityId: reservation.id,
      }, manager);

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
          'Use search_vehicles and quote_reservation to show exact rental terms before requesting a write. Obtain explicit user approval through the MCP client before calling create_reservation or cancel_reservation. A booking is not confirmed until create_reservation succeeds.',
      },
    );

    server.registerTool('search_vehicles', {
      description: 'Find cars available for a specified rental interval and optional filters.',
      inputSchema: searchVehiclesInput,
      annotations: { readOnlyHint: true, destructiveHint: false },
    }, async (input) => this.toProtocolResult(await this.executeTool('search_vehicles', input)));

    server.registerTool('quote_reservation', {
      description: 'Get the current server-calculated vehicle, rental dates, price and fingerprint. Read-only; present these details to the customer before seeking write approval.',
      inputSchema: rentalPeriodInput,
      annotations: { readOnlyHint: true, destructiveHint: false },
    }, async (input) => this.toProtocolResult(await this.executeTool('quote_reservation', input)));

    server.registerTool('create_reservation', {
      description: 'WRITE: Create a rental for the authenticated customer using the exact quoted vehicle, dates, currency, total in cents, and quote fingerprint. Requires explicit user approval in the MCP client before this tool is invoked.',
      inputSchema: createReservationInput,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    }, async (input) => this.toProtocolResult(await this.executeTool('create_reservation', input)));

    server.registerTool('cancel_reservation', {
      description: 'WRITE: Cancel an owned reservation. Requires explicit user approval in the MCP client before this tool is invoked.',
      inputSchema: cancelReservationInput,
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    }, async (input) => this.toProtocolResult(await this.executeTool('cancel_reservation', input)));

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
