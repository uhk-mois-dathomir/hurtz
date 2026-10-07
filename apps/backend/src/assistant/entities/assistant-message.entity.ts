import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { AssistantConversation } from './assistant-conversation.entity';

export enum AssistantMessageRole {
  USER = 'USER',
  ASSISTANT = 'ASSISTANT',
}

@Entity({ name: 'assistant_messages' })
@Index('idx_assistant_messages_conversation_created', [
  'conversationId',
  'createdAt',
])
export class AssistantMessage {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  conversationId!: string;

  @ManyToOne(() => AssistantConversation, (conversation) => conversation.messages, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'conversationId' })
  conversation!: AssistantConversation;

  @Column({ type: 'varchar', length: 16 })
  role!: AssistantMessageRole;

  @Column({ type: 'text' })
  content!: string;

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  createdAt!: Date;
}
