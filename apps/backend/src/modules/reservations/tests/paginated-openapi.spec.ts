import { AfterHoursReturnsService } from '../services/after-hours-returns.service';
import { PaymentsController } from '../../payments/controllers/payments.controller';
import { CardCheckoutService } from '../../payments/services/card-checkout.service';
import { PaymentsService } from '../../payments/services/payments.service';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { Test } from '@nestjs/testing';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

import { AuditController } from '../../audit/controllers/audit.controller';
import { AuditService } from '../../audit/services/audit.service';
import { AuthGuard } from '../../auth/guards/auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { FleetController } from '../../fleet/controllers/fleet.controller';
import { FleetCalendarService } from '../../fleet/services/fleet-calendar.service';
import { FleetService } from '../../fleet/services/fleet.service';
import { VehiclesController } from '../../vehicles/controllers/vehicles.controller';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { ReservationsController } from '../controllers/reservations.controller';
import { HandoverReportsService } from '../services/handover-reports.service';
import { RentalLifecycleService } from '../services/rental-lifecycle.service';
import { ReservationChangeService } from '../services/reservation-change.service';
import { ReservationQuoteService } from '../services/reservation-quote.service';
import { ReservationsService } from '../services/reservations.service';
import { VehicleBlocksService } from '../services/vehicle-blocks.service';

describe('OpenAPI pagination contracts', () => {
  it('registers the exact item DTO for every paginated list', async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [
        VehiclesController,
        FleetController,
        ReservationsController,
        AuditController,
        PaymentsController,
      ],
      providers: [
        { provide: AfterHoursReturnsService, useValue: {} },
        { provide: HandoverReportsService, useValue: {} },
        { provide: PaymentsService, useValue: {} },
        { provide: CardCheckoutService, useValue: {} },
        { provide: VehiclesService, useValue: {} },
        { provide: FleetService, useValue: {} },
        { provide: FleetCalendarService, useValue: {} },
        { provide: ReservationsService, useValue: {} },
        { provide: ReservationQuoteService, useValue: {} },
        { provide: ReservationChangeService, useValue: {} },
        { provide: RentalLifecycleService, useValue: {} },
        { provide: VehicleBlocksService, useValue: {} },
        { provide: AuditService, useValue: {} },
        { provide: AuthGuard, useValue: { canActivate: () => true } },
        { provide: RolesGuard, useValue: { canActivate: () => true } },
      ],
    })
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();
    const app = moduleRef.createNestApplication();
    try {
      await app.init();
      const doc = SwaggerModule.createDocument(
        app,
        new DocumentBuilder().setTitle('Hurtz').setVersion('1').build(),
      );
      const expectations: ReadonlyArray<readonly [string, string]> = [
        ['/payments/reservations/{reservationId}', 'PaymentResponseDto'],
        ['/vehicles', 'PublicVehicleListItemResponseDto'],
        ['/reservations/availability', 'PublicVehicleListItemResponseDto'],
        ['/fleet', 'FleetVehicleResponseDto'],
        ['/fleet/{id}/history', 'VehicleEventResponseDto'],
        ['/reservations', 'CustomerReservationListItemDto'],
        ['/reservations/admin', 'ReservationResponseDto'],
        ['/reservations/admin/overdue', 'ReservationResponseDto'],
        ['/admin/audit', 'AuditLogResponseDto'],
      ];
      for (const [path, itemName] of expectations) {
        const response = doc.paths[path]?.get?.responses?.['200'];
        assert.ok(response, `Missing GET ${path} response`);
        const schema = JSON.stringify(response);
        assert.ok(
          schema.includes(`#/components/schemas/${itemName}`),
          `Wrong items model for ${path}`,
        );
        // The envelope is inline, so a generated client gets one plain page type
        // rather than an intersection whose first half has untyped items.
        assert.ok(!schema.includes('allOf'), `${path} must not compose the page with allOf`);
        assert.ok(!schema.includes('"items":{"type":"object"}'), path);
        for (const field of ['items', 'page', 'limit', 'total', 'hasMore']) {
          assert.ok(schema.includes(`"${field}"`), `${path} is missing ${field}`);
        }
        assert.match(schema, /"required":\["items","page","limit","total","hasMore"\]/, path);
      }
      const createReservation = JSON.stringify(doc.paths['/reservations']?.post?.parameters);
      assert.match(createReservation, /Idempotency-Key/);
    } finally {
      await app.close();
    }
  });
});
