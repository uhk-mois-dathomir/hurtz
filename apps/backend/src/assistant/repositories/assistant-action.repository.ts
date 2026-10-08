import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';

import { AssistantPendingAction, PendingActionStatus, PendingActionType } from '../entities/assistant-pending-action.entity';

const CONFIRMATION_LIFETIME_MS = 10 * 60_000;

@Injectable()
export class AssistantActionRepository {
  constructor(
    @InjectRepository(AssistantPendingAction)
    private readonly repository: Repository<AssistantPendingAction>,
    private readonly dataSource: DataSource,
  ) {}

  async propose(
    userId: string,
    conversationId: string,
    actionType: PendingActionType,
    args: Record<string, unknown>,
  ): Promise<AssistantPendingAction> {
    const now = new Date();
    const action = this.repository.create({
      userId,
      conversationId,
      actionType,
      arguments: args,
      status: PendingActionStatus.PENDING,
      expiresAt: new Date(now.getTime() + CONFIRMATION_LIFETIME_MS),
      resultText: null,
    });
    return this.repository.save(action);
  }

  async resolve(
    userId: string,
    actionId: string,
    approved: boolean,
    execute: (name: PendingActionType, args: Record<string, unknown>) => Promise<string>,
  ): Promise<AssistantPendingAction> {
    return this.dataSource.transaction(async manager => {
      const action = await manager.getRepository(AssistantPendingAction)
        .createQueryBuilder('action')
        .setLock('pessimistic_write')
        .where('action.id = :actionId AND action.userId = :userId', { actionId, userId })
        .getOne();
      if (action === null) throw new NotFoundException('Pending action not found');
      if (action.status !== PendingActionStatus.PENDING) {
        throw new ConflictException('Action was already resolved');
      }
      if (action.expiresAt.getTime() <= Date.now()) {
        throw new ConflictException('Action confirmation has expired');
      }
      if (!approved) {
        action.status = PendingActionStatus.REJECTED;
        return manager.getRepository(AssistantPendingAction).save(action);
      }

      // Action execution reuses MCP domain logic. The row lock protects the
      // request from concurrent approval, while failures roll back its status.
      const result = await execute(action.actionType, action.arguments);
      action.resultText = result;
      action.status = PendingActionStatus.COMPLETED;
      return manager.getRepository(AssistantPendingAction).save(action);
    });
  }
}
