import { SetMetadata } from '@nestjs/common';

import type { UserRole } from '../entities/user.entity';

export const ROLES_METADATA_KEY = 'hurtz:roles';

export const Roles = (...roles: readonly UserRole[]) => SetMetadata(ROLES_METADATA_KEY, roles);
