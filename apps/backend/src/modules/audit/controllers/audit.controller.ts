import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { Roles } from '../../auth/decorators/roles.decorator';
import { UserRole } from '../../auth/entities/user.entity';
import { AuthGuard } from '../../auth/guards/auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { AuditLogResponseDto } from '../dto/audit-log-response.dto';
import { AuditLogsQueryDto } from '../dto/audit-logs-query.dto';
import { AuditService } from '../services/audit.service';

@ApiTags('admin')
@ApiCookieAuth('hurtz-session')
@UseGuards(AuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller('admin/audit')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @ApiOkResponse({ type: AuditLogResponseDto, isArray: true })
  list(@Query() query: AuditLogsQueryDto): Promise<AuditLogResponseDto[]> {
    return this.auditService.list(query);
  }
}
