import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiTags, ApiOkResponse } from '@nestjs/swagger';

import { ApiPaginatedResponse } from '../../../common/dto/api-paginated-response.decorator';
import type { PaginatedResponseDto } from '../../../common/dto/paginated-response.dto';
import { SWAGGER_SESSION_SECURITY_SCHEME } from '../../../openapi/swagger-document';
import { Roles } from '../../auth/decorators/roles.decorator';
import { UserRole } from '../../auth/entities/user.entity';
import { AuthGuard } from '../../auth/guards/auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { AuditOptionsResponseDto } from '../dto/audit-options-response.dto';
import { AuditLogResponseDto } from '../dto/audit-log-response.dto';
import { AuditLogsQueryDto } from '../dto/audit-logs-query.dto';
import { AuditService } from '../services/audit.service';

@ApiTags('admin')
@ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
@UseGuards(AuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller('admin/audit')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get('options')
  @ApiOkResponse({ type: AuditOptionsResponseDto })
  options(): Promise<AuditOptionsResponseDto> {
    return this.auditService.getOptions();
  }

  @Get()
  @ApiPaginatedResponse(AuditLogResponseDto)
  list(@Query() query: AuditLogsQueryDto): Promise<PaginatedResponseDto<AuditLogResponseDto>> {
    return this.auditService.listPage(query);
  }
}
