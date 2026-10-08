import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { Test } from '@nestjs/testing';

import { McpService } from '../services/mcp.service';
import { AssistantActionRepository } from '../../modules/approvals/repositories/pending-action.repository';
import { AuditService } from '../../modules/audit/services/audit.service';
import { RequestAuthContextService } from '../../modules/auth/services/request-auth-context.service';
import { UserRole } from '../../modules/auth/entities/user.entity';
import { ReservationsService } from '../../modules/reservations/services/reservations.service';

const user = {
  id: '11111111-1111-4111-8111-111111111111',
  fullName: 'Test User',
  email: 'test@example.com',
  role: UserRole.CUSTOMER,
};

const services: McpService[] = [];

afterEach(async () => {
  await Promise.all(services.splice(0).map((service) => service.onModuleDestroy()));
});

describe('McpService', () => {
  it('does not create a reservation without explicit confirmation', async () => {
    let createCalled = false;
    const moduleRef = await Test.createTestingModule({
      providers: [
        McpService,
        { provide: AssistantActionRepository, useValue: { propose: async () => ({ id: '44444444-4444-4444-8444-444444444444', status: 'PENDING', expiresAt: new Date(Date.now() + 600_000) }) } },
        {
          provide: ReservationsService,
          useValue: {
            quote: async () => ({ totalPriceCents: 258000, currency: 'CZK', dailyRate: 1290, rentalDays: 2, fingerprint: 'a'.repeat(64) }),
            create: async () => {
              createCalled = true;
            },
          },
        },
        {
          provide: RequestAuthContextService,
          useValue: { getRequired: () => user },
        },
        {
          provide: AuditService,
          useValue: { record: async () => undefined },
        },
      ],
    }).compile();

    const service = moduleRef.get(McpService);
    services.push(service);

    const result = await service.executeTool('create_reservation', {
      vehicleId: '22222222-2222-4222-8222-222222222222',
      startAt: '2026-11-01T09:00:00.000Z',
      endAt: '2026-11-02T09:00:00.000Z',
      confirmed: false,
    });

    assert.equal(result.isError, undefined);
    assert.equal(result.structuredContent?.status, 'PENDING');
    assert.deepEqual(result.structuredContent?.quote, {
      totalPriceCents: 258000, currency: 'CZK', dailyRate: 1290, rentalDays: 2, fingerprint: 'a'.repeat(64),
    });
    assert.equal(createCalled, false);
  });

  it('rejects direct MCP writes even with model-supplied confirmed=true', async () => {
    let wrote = false;
    const moduleRef = await Test.createTestingModule({
      providers: [
        McpService,
        { provide: AssistantActionRepository, useValue: { propose: async () => ({ id: '44444444-4444-4444-8444-444444444444', status: 'PENDING', expiresAt: new Date(Date.now() + 600_000) }) } },
        { provide: ReservationsService, useValue: {
          quote: async () => ({ totalPriceCents: 258000, currency: 'CZK', dailyRate: 1290, rentalDays: 2, fingerprint: 'a'.repeat(64) }),
          create: async () => { wrote = true; },
        } },
        { provide: RequestAuthContextService, useValue: { getRequired: () => user } },
        { provide: AuditService, useValue: { record: async () => undefined } },
      ],
    }).compile();
    const service = moduleRef.get(McpService);
    services.push(service);
    const result = await service.executeTool('create_reservation', {
      vehicleId: '22222222-2222-4222-8222-222222222222',
      startAt: '2026-11-01T09:00:00.000Z',
      endAt: '2026-11-02T09:00:00.000Z',
      confirmed: true,
    });
    assert.equal(result.isError, undefined);
    assert.equal(result.structuredContent?.status, 'PENDING');
    assert.equal(wrote, false);
  });

  it('binds confirmed writes to the authenticated user and records audit', async () => {
    let capturedUserId: string | undefined;
    let auditAction: string | undefined;

    const moduleRef = await Test.createTestingModule({
      providers: [
        McpService,
        { provide: AssistantActionRepository, useValue: { propose: async () => ({ id: '44444444-4444-4444-8444-444444444444', status: 'PENDING', expiresAt: new Date(Date.now() + 600_000) }) } },
        {
          provide: ReservationsService,
          useValue: {
            create: async (input: { customerUserId: string }) => {
              capturedUserId = input.customerUserId;
              return {
                id: '33333333-3333-4333-8333-333333333333',
              };
            },
          },
        },
        {
          provide: RequestAuthContextService,
          useValue: { getRequired: () => user },
        },
        {
          provide: AuditService,
          useValue: {
            record: async (input: { action: string }) => {
              auditAction = input.action;
            },
          },
        },
      ],
    }).compile();

    const service = moduleRef.get(McpService);
    services.push(service);

    const result = await service.executeTool('create_reservation', {
      vehicleId: '22222222-2222-4222-8222-222222222222',
      startAt: '2026-11-01T09:00:00.000Z',
      endAt: '2026-11-02T09:00:00.000Z',
      confirmed: true,
      quotedTotalPriceCents: 258000,
      quotedCurrency: 'CZK',
      quoteFingerprint: 'a'.repeat(64),
    }, true);

    assert.equal(result.isError, undefined);
    assert.equal(capturedUserId, user.id);
    assert.equal(auditAction, 'create_reservation');
  });
});
