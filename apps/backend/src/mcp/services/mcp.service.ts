import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';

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

@Injectable()
export class McpService implements OnModuleDestroy {
  private readonly handler = createMcpHandler(() => this.buildServer(), {
    responseMode: 'json',
  });

  readonly nodeHandler = toNodeHandler(this.handler);

  constructor(
    private readonly reservationsService: ReservationsService,
    private readonly authContext: RequestAuthContextService,
  ) {}

  async onModuleDestroy(): Promise<void> {
    await this.handler.close();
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
        description:
          'Find cars available for a requested rental interval and optional filters.',
        inputSchema: searchVehiclesInput,
      },
      async (input) => {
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
        });

        return {
          content: [{ type: 'text', text: JSON.stringify(vehicles) }],
          structuredContent: { vehicles },
        };
      },
    );

    server.registerTool(
      'create_reservation',
      {
        description:
          'Create a confirmed car reservation. The confirmed flag must only be true after the user explicitly approves the booking.',
        inputSchema: createReservationInput,
      },
      async (input) => {
        if (!input.confirmed) {
          return {
            content: [
              {
                type: 'text',
                text: 'Reservation was not created because explicit user confirmation is required.',
              },
            ],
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
        });

        return {
          content: [
            {
              type: 'text',
              text: `Reservation ${reservation.id} created.`,
            },
          ],
          structuredContent: { reservation },
        };
      },
    );

    server.registerTool(
      'cancel_reservation',
      {
        description:
          'Cancel a future reservation. The confirmed flag must only be true after the user explicitly approves the cancellation.',
        inputSchema: cancelReservationInput,
      },
      async (input) => {
        if (!input.confirmed) {
          return {
            content: [
              {
                type: 'text',
                text: 'Reservation was not cancelled because explicit user confirmation is required.',
              },
            ],
            isError: true,
          };
        }

        const user = this.authContext.getRequired();
        const reservation = await this.reservationsService.cancel(
          input.reservationId,
          user.id,
        );

        return {
          content: [
            {
              type: 'text',
              text: `Reservation ${reservation.id} cancelled.`,
            },
          ],
          structuredContent: { reservation },
        };
      },
    );

    return server;
  }
}
