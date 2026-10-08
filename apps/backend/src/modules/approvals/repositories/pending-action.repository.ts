import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';

import { AssistantPendingAction, PendingActionStatus, PendingActionType } from '../entities/pending-action.entity';

const CONFIRMATION_LIFETIME_MS = 10 * 60_000;

@Injectable()
export class AssistantActionRepository {
  constructor(
    @InjectRepository(AssistantPendingAction)
    private readonly repository: Repository<AssistantPendingAction>,
    private readonly dataSource: DataSource,
  ) {}

  findOwned(userId: string, actionId: string): Promise<AssistantPendingAction | null> {
    return this.repository.findOne({ where: { id: actionId, userId } });
  }

  listOwned(userId: string): Promise<AssistantPendingAction[]> {
    return this.repository.find({
      where: { userId },
      order: { createdAt: 'DESC' },
      take: 50,
    });
  }

  async propose(
    userId: string,
    conversationId: string | null,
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

      // Commit the claim before executing the domain operation. This makes
      // concurrent approvals fail and prevents retries from executing twice.
      action.status = PendingActionStatus.PROCESSING;
      return manager.getRepository(AssistantPendingAction).save(action);
    }).then(async (action) => {
      if (action.status !== PendingActionStatus.PROCESSING) {
        return action;
      }

      try {
        const result = await execute(action.actionType, action.arguments);
        action.resultText = result;
        action.status = PendingActionStatus.COMPLETED;
      } catch (error: unknown) {
        // Never automatically retry an uncertain write. Its database transaction
        // may have committed before the transport/audit step failed.
        action.status = PendingActionStatus.FAILED;
        action.resultText = 'Action failed or its outcome is uncertain; manual review required.';
        await this.repository.save(action);
        throw error;
      }
      return this.repository.save(action);
    });
  }
}
