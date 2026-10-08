import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository, type EntityManager } from 'typeorm';

import { AssistantPendingAction, PendingActionStatus, PendingActionType } from '../entities/pending-action.entity';

const CONFIRMATION_LIFETIME_MS = 10 * 60_000;

@Injectable()
export class AssistantActionRepository {
  constructor(
    @InjectRepository(AssistantPendingAction)
    private readonly repository: Repository<AssistantPendingAction>,
    private readonly dataSource: DataSource,
  ) {}

  async expirePendingActions(now: Date): Promise<number> {
    const result = await this.repository.createQueryBuilder()
      .update()
      .set({ status: PendingActionStatus.FAILED, resultText: 'Confirmation expired without execution.' })
      .where('status = :status', { status: PendingActionStatus.PENDING })
      .andWhere('"expiresAt" <= :now', { now })
      .execute();
    return result.affected ?? 0;
  }

  async deleteOldResolvedActions(cutoff: Date): Promise<number> {
    const result = await this.repository.createQueryBuilder()
      .delete()
      .where('"createdAt" < :cutoff', { cutoff })
      .andWhere('status <> :pendingStatus', { pendingStatus: PendingActionStatus.PENDING })
      .execute();
    return result.affected ?? 0;
  }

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
    execute: (
      name: PendingActionType,
      args: Record<string, unknown>,
      manager: EntityManager,
    ) => Promise<string>,
  ): Promise<AssistantPendingAction> {
    try {
      // Domain mutation, audit log and confirmation result form one atomic commit.
      // The row lock prevents another approval from running concurrently.
      return await this.dataSource.transaction(async (manager) => {
        const repository = manager.getRepository(AssistantPendingAction);
        const action = await repository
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
          return repository.save(action);
        }

        const resultText = await execute(action.actionType, action.arguments, manager);
        action.status = PendingActionStatus.COMPLETED;
        action.resultText = resultText;
        return repository.save(action);
      });
    } catch (error: unknown) {
      // A failed transaction rolls back the domain write and audit together.
      // Fail closed after rollback. A commit whose response was lost will have
      // status COMPLETED and cannot be marked FAILED by this conditional update.
      if (approved && !(error instanceof NotFoundException || error instanceof ConflictException)) {
        await this.repository.update(
          { id: actionId, userId, status: PendingActionStatus.PENDING },
          {
            status: PendingActionStatus.FAILED,
            resultText: 'Action failed; check the final state before attempting a new action.',
          },
        );
      }
      throw error;
    }
  }
}
