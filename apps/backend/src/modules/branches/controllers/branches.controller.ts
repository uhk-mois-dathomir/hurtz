import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { Roles } from '../../auth/decorators/roles.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import { UserRole } from '../../auth/entities/user.entity';
import { AuthGuard } from '../../auth/guards/auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { BranchResponseDto } from '../dto/branch-response.dto';
import { CreateBranchDto } from '../dto/create-branch.dto';
import { UpdateBranchDto } from '../dto/update-branch.dto';
import { BranchesService } from '../services/branches.service';

@ApiTags('branches')
@Controller('branches')
export class BranchesController {
  constructor(private readonly branchesService: BranchesService) {}

  @Get()
  @ApiOkResponse({ type: BranchResponseDto, isArray: true })
  listActive(): Promise<BranchResponseDto[]> {
    return this.branchesService.listActive();
  }

  @Get('admin')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiCookieAuth('hurtz-session')
  @ApiOkResponse({ type: BranchResponseDto, isArray: true })
  listAllForAdmin(): Promise<BranchResponseDto[]> {
    return this.branchesService.listAll();
  }

  @Post()
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiCookieAuth('hurtz-session')
  @ApiCreatedResponse({ type: BranchResponseDto })
  create(
    @Body() dto: CreateBranchDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<BranchResponseDto> {
    return this.branchesService.create(dto, user.id);
  }

  @Patch(':name')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiCookieAuth('hurtz-session')
  @ApiOkResponse({ type: BranchResponseDto })
  update(
    @Param('name') name: string,
    @Body() dto: UpdateBranchDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<BranchResponseDto> {
    return this.branchesService.update(name, dto, user.id);
  }
}
