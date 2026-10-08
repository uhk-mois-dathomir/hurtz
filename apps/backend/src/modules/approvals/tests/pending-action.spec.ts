import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ConflictException, NotFoundException } from '@nestjs/common';

import { AssistantActionRepository } from '../repositories/pending-action.repository';
import {
  AssistantPendingAction,
  PendingActionStatus,
  PendingActionType,
} from '../entities/pending-action.entity';

const owner = '11111111-1111-4111-8111-111111111111';
const actionId = '22222222-2222-4222-8222-222222222222';

function action(): AssistantPendingAction {
  return Object.assign(new AssistantPendingAction(), {
    id: actionId,
    userId: owner,
    conversationId: null,
    actionType: PendingActionType.CANCEL_RESERVATION,
    arguments: { reservationId: '33333333-3333-4333-8333-333333333333' },
    status: PendingActionStatus.PENDING,
    expiresAt: new Date(Date.now() + 60_000),
    resultText: null,
    createdAt: new Date(),
  });
}

function setup(saved: AssistantPendingAction | null) {
  let stored = saved;
  const repository = {
    save: async (value: AssistantPendingAction) => {
      stored = Object.assign(new AssistantPendingAction(), value);
      return stored;
    },
    update: async (
      condition: { id: string; userId: string; status: PendingActionStatus },
      update: Partial<AssistantPendingAction>,
    ) => {
      if (stored?.id === condition.id && stored.userId === condition.userId &&
          stored.status === condition.status) {
        Object.assign(stored, update);
      }
    },
  };
  const manager = {
    getRepository: () => ({
      createQueryBuilder: () => ({
        setLock: () => ({
          where: () => ({
            getOne: async () => stored,
          }),
        }),
      }),
      save: repository.save,
    }),
  };
  const dataSource = {
    transaction: async (fn: (transactionManager: unknown) => Promise<AssistantPendingAction>) => {
      const snapshot = stored === null ? null : Object.assign(new AssistantPendingAction(), stored);
      try {
        return await fn(manager);
      } catch (error: unknown) {
        stored = snapshot;
        throw error;
      }
    },
  };
  return {
    service: new AssistantActionRepository(
      repository as unknown as ConstructorParameters<typeof AssistantActionRepository>[0],
      dataSource as unknown as ConstructorParameters<typeof AssistantActionRepository>[1],
    ),
    getStored: () => stored,
  };
}

describe('pending action state transitions', () => {
  it('does not execute a rejected action', async () => {
    const { service, getStored } = setup(action());
    let executions = 0;
    const result = await service.resolve(owner, actionId, false, async () => {
      executions += 1;
      return 'unexpected';
    });
    assert.equal(executions, 0);
    assert.equal(result.status, PendingActionStatus.REJECTED);
    assert.equal(getStored()?.status, PendingActionStatus.REJECTED);
  });

  it('executes an approved action exactly once and stores the result', async () => {
    const { service, getStored } = setup(action());
    let executions = 0;
    const execute = async () => {
      executions += 1;
      return 'done';
    };
    const result = await service.resolve(owner, actionId, true, execute);
    assert.equal(result.status, PendingActionStatus.COMPLETED);
    assert.equal(result.resultText, 'done');
    assert.equal(getStored()?.status, PendingActionStatus.COMPLETED);
    await assert.rejects(() => service.resolve(owner, actionId, true, execute), ConflictException);
    assert.equal(executions, 1);
  });

  it('rolls back a write if audit fails and marks the action as failed', async () => {
    const { service, getStored } = setup(action());
    let executions = 0;
    await assert.rejects(
      () => service.resolve(owner, actionId, true, async (_name, _args, manager) => {
        assert.ok(manager);
        executions += 1;
        throw new Error('Audit insert failed');
      }),
      /Audit insert failed/,
    );
    assert.equal(executions, 1);
    assert.equal(getStored()?.status, PendingActionStatus.FAILED);
    await assert.rejects(
      () => service.resolve(owner, actionId, true, async () => 'unexpected'),
      ConflictException,
    );
  });

  it('rejects expired approval without execution', async () => {
    const expired = action();
    expired.expiresAt = new Date(Date.now() - 60_000);
    const { service } = setup(expired);
    let called = false;
    await assert.rejects(() => service.resolve(owner, actionId, true, async () => {
      called = true;
      return 'done';
    }), ConflictException);
    assert.equal(called, false);
  });

  it('rejects unknown actions', async () => {
    const { service } = setup(null);
    await assert.rejects(() => service.resolve(owner, actionId, true, async () => 'done'), NotFoundException);
  });

  it('keeps failed or uncertain writes from being executed again', async () => {
    const { service, getStored } = setup(action());
    const execute = async (): Promise<string> => {
      throw new Error('Uncertain outcome');
    };
    await assert.rejects(() => service.resolve(owner, actionId, true, execute));
    assert.equal(getStored()?.status, PendingActionStatus.FAILED);
    await assert.rejects(() => service.resolve(owner, actionId, true, execute), ConflictException);
  });
});
