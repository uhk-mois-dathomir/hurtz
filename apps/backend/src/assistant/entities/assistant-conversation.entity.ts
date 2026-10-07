import { Column, Entity, Index, OneToMany, PrimaryGeneratedColumn } from 'typeorm';

import { AssistantMessage } from './assistant-message.entity';

@Entity({ name: 'assistant_conversations' })
@Index('idx_assistant_conversations_user_updated', ['userId', 'updatedAt'])
export class AssistantConversation {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @OneToMany(() => AssistantMessage, (message) => message.conversation)
  messages!: AssistantMessage[];

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  createdAt!: Date;

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  updatedAt!: Date;
}
