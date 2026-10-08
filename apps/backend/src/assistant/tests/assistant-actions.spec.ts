import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Test } from '@nestjs/testing';

import { AssistantService } from '../services/assistant.service';
import { AssistantRepository } from '../repositories/assistant.repository';
import { AssistantActionRepository } from '../../modules/approvals/repositories/pending-action.repository';
import { OpenAiResponsesClient } from '../../integrations/llm/clients/openai-responses.client';
import { McpService } from '../../mcp/services/mcp.service';
import { RequestAuthContextService } from '../../modules/auth/services/request-auth-context.service';
import { ConfigService } from '@nestjs/config';
import { PendingActionStatus, PendingActionType } from '../../modules/approvals/entities/pending-action.entity';

describe('Assistant pending action details', () => {
  it('shows whitelisted booking parameters and never leaks model-controlled fields', async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        AssistantService,
        { provide: AssistantRepository, useValue: {} },
        { provide: AssistantActionRepository, useValue: {
          findOwned: async () => ({
            id: '33333333-3333-4333-8333-333333333333',
            actionType: PendingActionType.CREATE_RESERVATION,
            status: PendingActionStatus.PENDING,
            expiresAt: new Date('2026-12-01T00:00:00Z'),
            resultText: null,
            arguments: { vehicleId: 'vehicle', startAt: 'start', endAt: 'end',
              quotedTotalPriceCents: 258000, quotedCurrency: 'CZK',
              quotedDailyRate: 1290, quotedRentalDays: 2, secret: 'do not expose' },
          }),
        } },
        { provide: OpenAiResponsesClient, useValue: {} },
        { provide: McpService, useValue: {} },
        { provide: RequestAuthContextService, useValue: {} },
        { provide: ConfigService, useValue: {} },
      ],
    }).compile();
    const action = await moduleRef.get(AssistantService).getAction('owner', 'id');
    assert.deepEqual(action.details, { vehicleId: 'vehicle', startAt: 'start', endAt: 'end',
      quote: { totalPrice: 2580, currency: 'CZK', dailyRate: 1290, rentalDays: 2 } });
  });
});
