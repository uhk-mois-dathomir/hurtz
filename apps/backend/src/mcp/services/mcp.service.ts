import { Injectable, OnModuleDestroy } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';

import { AuditSource } from '../../modules/audit/entities/audit-log.entity';
import { PendingActionType } from '../../modules/approvals/entities/pending-action.entity';
import { AssistantActionRepository } from '../../modules/approvals/repositories/pending-action.repository';
import { AuditService } from '../../modules/audit/services/audit.service';
import { RequestAuthContextService } from '../../modules/auth/services/request-auth-context.service';
import { ReservationsService } from '../../modules/reservations/services/reservations.service';
import {
  FuelType,
  Transmission,
  VehicleCategory,
} from '../../modules/vehicles/entities/vehicle.entity';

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

const createReservationInput = z.object({
  vehicleId: z.uuid(),
  startAt: z.iso.datetime(),
  endAt: z.iso.datetime(),
  confirmed: z.boolean().default(false),
});

const cancelReservationInput = z.object({
  reservationId: z.uuid(),
  confirmed: z.boolean().default(false),
});

export interface McpToolDefinition {
  readonly type: 'function';
  readonly name: string;
  readonly description: string;
  readonly parameters: Record<string, unknown>;
  readonly strict: boolean;
}

export interface McpExecutionResult {
  readonly text: string;
  readonly structuredContent?: Record<string, unknown>;
  readonly isError?: boolean;
}

const TOOL_DEFINITIONS: readonly McpToolDefinition[] = [
  {
    type: 'function',
    name: 'search_vehicles',
    description:
      'Find cars available for a requested rental interval and optional filters.',
    strict: false,
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['startAt', 'endAt'],
      properties: {
        startAt: { type: 'string', format: 'date-time' },
        endAt: { type: 'string', format: 'date-time' },
        query: { type: 'string', maxLength: 100 },
        category: { type: 'string', enum: Object.values(VehicleCategory) },
        transmission: { type: 'string', enum: Object.values(Transmission) },
        fuelType: { type: 'string', enum: Object.values(FuelType) },
        seats: { type: 'integer', minimum: 1, maximum: 20 },
        maxDailyRate: { type: 'number', minimum: 0 },
        branch: { type: 'string', minLength: 1, maxLength: 120 },
        page: { type: 'integer', minimum: 1 },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
      },
    },
  },
  {
    type: 'function',
    name: 'create_reservation',
    description:
      'Propose a reservation; never execute it. The customer approves the pending operation via authenticated REST endpoint.',
    strict: true,
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['vehicleId', 'startAt', 'endAt', 'confirmed'],
      properties: {
        vehicleId: { type: 'string', format: 'uuid' },
        startAt: { type: 'string', format: 'date-time' },
        endAt: { type: 'string', format: 'date-time' },
        confirmed: { type: 'boolean' },
      },
    },
  },
  {
    type: 'function',
    name: 'cancel_reservation',
    description:
      'Propose cancellation; never execute it. The customer approves the pending operation via authenticated REST endpoint.',
    strict: true,
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['reservationId', 'confirmed'],
      properties: {
        reservationId: { type: 'string', format: 'uuid' },
        confirmed: { type: 'boolean' },
      },
    },
  },
] as const;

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
    private readonly actionRepository: AssistantActionRepository,
  ) {}

  validateWriteToolInput(name: 'create_reservation' | 'cancel_reservation', rawInput: unknown): void {
    if (name === 'create_reservation') {
      createReservationInput.parse({ ...(typeof rawInput === 'object' && rawInput !== null ? rawInput : {}), confirmed: false });
    } else {
      cancelReservationInput.parse({ ...(typeof rawInput === 'object' && rawInput !== null ? rawInput : {}), confirmed: false });
    }
  }

  getToolDefinitions(): readonly McpToolDefinition[] {
    return TOOL_DEFINITIONS;
  }

  async executeTool(
    name: string,
    rawInput: unknown,
    serverApproved = false,
    manager?: EntityManager,
    conversationId: string | null = null,
  ): Promise<McpExecutionResult> {
    // A model-controlled confirmation flag cannot authorize a database write.
    if ((name === 'create_reservation' || name === 'cancel_reservation') && !serverApproved) {
      return this.proposeWrite(name, rawInput, conversationId);
    }
    switch (name) {
      case 'search_vehicles':
        return this.searchVehicles(rawInput);
      case 'create_reservation':
        return this.createReservation(rawInput, manager);
      case 'cancel_reservation':
        return this.cancelReservation(rawInput, manager);
      default:
        return {
          text: `Unknown MCP tool: ${name}`,
          isError: true,
        };
    }
  }

  private async proposeWrite(
    name: 'create_reservation' | 'cancel_reservation',
    rawInput: unknown,
    conversationId: string | null,
  ): Promise<McpExecutionResult> {
    const user = this.authContext.getRequired();
    let proposedArguments: Record<string, unknown>;
    let quote: Awaited<ReturnType<ReservationsService['quote']>> | undefined;

    if (name === 'create_reservation') {
      const input = createReservationInput.parse(rawInput);
      quote = await this.reservationsService.quote({
        vehicleId: input.vehicleId,
        startAt: new Date(input.startAt),
        endAt: new Date(input.endAt),
      });
      // The price is calculated server-side; user/LLM-provided quote fields are ignored.
      proposedArguments = {
        vehicleId: input.vehicleId,
        startAt: input.startAt,
        endAt: input.endAt,
        quotedTotalPriceCents: quote.totalPriceCents,
        quotedCurrency: quote.currency,
        quotedDailyRate: quote.dailyRate,
        quotedRentalDays: quote.rentalDays,
        quoteFingerprint: quote.fingerprint,
      };
    } else {
      const input = cancelReservationInput.parse(rawInput);
      proposedArguments = { reservationId: input.reservationId };
    }

    const actionType = name === 'create_reservation'
      ? PendingActionType.CREATE_RESERVATION
      : PendingActionType.CANCEL_RESERVATION;
    const action = await this.actionRepository.propose(
      user.id, conversationId, actionType, proposedArguments,
    );
    return {
      text: 'Action proposed, not executed. Pending ID: ' + action.id +
        '. Approve or reject with POST /api/assistant/actions/' + action.id + '/resolve.',
      structuredContent: {
        pendingActionId: action.id,
        status: action.status,
        expiresAt: action.expiresAt.toISOString(),
        approvalEndpoint: '/api/assistant/actions/' + action.id + '/resolve',
        ...(quote === undefined ? {} : { quote }),
      },
    };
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

    return {
      text: JSON.stringify(vehicles),
      structuredContent: { vehicles },
    };
  }

  private async createReservation(
    rawInput: unknown,
    manager?: EntityManager,
  ): Promise<McpExecutionResult> {
    const input = createReservationInput.extend({
      quotedTotalPriceCents: z.number().int().nonnegative(),
      quotedCurrency: z.string().regex(/^[A-Z]{3}$/),
      quoteFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    }).parse(rawInput);
    if (!input.confirmed) {
      return {
        text: 'Reservation was not created because explicit user confirmation is required.',
        isError: true,
      };
    }

    const user = this.authContext.getRequired();
    const reservation = await this.reservationsService.create({
      vehicleId: input.vehicleId,
      customerUserId: user.id,
      customerName: user.fullName,
      customerEmail: user.email,
      startAt: new Date(input.startAt),
      endAt: new Date(input.endAt),
      quotedTotalPriceCents: input.quotedTotalPriceCents,
      quotedCurrency: input.quotedCurrency,
      quoteFingerprint: input.quoteFingerprint,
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
  }

  private async cancelReservation(
    rawInput: unknown,
    manager?: EntityManager,
  ): Promise<McpExecutionResult> {
    const input = cancelReservationInput.parse(rawInput);
    if (!input.confirmed) {
      return {
        text: 'Reservation was not cancelled because explicit user confirmation is required.',
        isError: true,
      };
    }

    const user = this.authContext.getRequired();
    const reservation = await this.reservationsService.cancel(
      input.reservationId,
      user.id,
      manager,
    );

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
  }

  private buildServer(): McpServer {
    const server = new McpServer(
      { name: 'hurtz-rental', version: '0.1.0' },
      {
        instructions:
          'Use search_vehicles before create_reservation. Reservation creation and cancellation require explicit user confirmation.',
      },
    );

    server.registerTool(
      'search_vehicles',
      {
        description: TOOL_DEFINITIONS[0].description,
        inputSchema: searchVehiclesInput,
      },
      async (input) => this.toProtocolResult(await this.executeTool('search_vehicles', input)),
    );

    server.registerTool(
      'create_reservation',
      {
        description: TOOL_DEFINITIONS[1].description,
        inputSchema: createReservationInput,
      },
      async (input) =>
        this.toProtocolResult(await this.executeTool('create_reservation', input)),
    );

    server.registerTool(
      'cancel_reservation',
      {
        description: TOOL_DEFINITIONS[2].description,
        inputSchema: cancelReservationInput,
      },
      async (input) =>
        this.toProtocolResult(await this.executeTool('cancel_reservation', input)),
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
