import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import { AssistantConversation } from '../entities/assistant-conversation.entity';
import {
  AssistantMessage,
  AssistantMessageRole,
} from '../entities/assistant-message.entity';

@Injectable()
export class AssistantRepository {
  constructor(
    @InjectRepository(AssistantConversation)
    private readonly conversations: Repository<AssistantConversation>,
    @InjectRepository(AssistantMessage)
    private readonly messages: Repository<AssistantMessage>,
  ) {}

  async deleteOldConversations(cutoff: Date, limit: number): Promise<number> {
    const stale = await this.conversations.createQueryBuilder('conversation')
      .select('conversation.id')
      .where('conversation.updatedAt < :cutoff', { cutoff })
      .andWhere(`NOT EXISTS (
        SELECT 1 FROM assistant_pending_actions action
        WHERE action."conversationId" = conversation.id AND action.status = 'PENDING'
      )`)
      .orderBy('conversation.updatedAt', 'ASC')
      .take(limit)
      .getMany();
    if (stale.length === 0) return 0;
    const result = await this.conversations.delete(stale.map((item) => item.id));
    return result.affected ?? 0;
  }

  async createConversation(userId: string): Promise<AssistantConversation> {
    return this.conversations.save(
      this.conversations.create({
        userId,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
    );
  }

  findOwnedConversation(
    id: string,
    userId: string,
  ): Promise<AssistantConversation | null> {
    return this.conversations.findOne({ where: { id, userId } });
  }

  async addMessage(
    conversationId: string,
    role: AssistantMessageRole,
    content: string,
  ): Promise<void> {
    await this.messages.save(
      this.messages.create({ conversationId, role, content }),
    );
    await this.conversations.update(conversationId, { updatedAt: new Date() });
  }

  async findRecentMessages(
    conversationId: string,
    limit: number,
  ): Promise<AssistantMessage[]> {
    const messages = await this.messages.find({
      where: { conversationId },
      order: { createdAt: 'DESC' },
      take: limit,
    });
    return messages.reverse();
  }
}
