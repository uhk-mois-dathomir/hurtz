import type { UserRole } from '../entities/user.entity';

/** Authenticated identity shared by guards, controllers, assistant and MCP. */
export interface AuthenticatedUser {
  readonly id: string;
  readonly fullName: string;
  readonly email: string;
  readonly role: UserRole;
}
