import { ApplyDepositDto } from '../dto/apply-deposit.dto';
import { DepositApplicationResponseDto } from '../dto/deposit-application-response.dto';
import { PaymentStatementDto } from '../dto/payment-statement.dto';
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from '../../auth/guards/auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import { UserRole } from '../../auth/entities/user.entity';
import { PaymentsService } from '../services/payments.service';
import { CreatePaymentDto } from '../dto/create-payment.dto';
import { RefundPaymentDto } from '../dto/refund-payment.dto';
import { UpdatePaymentStatusDto } from '../dto/update-payment-status.dto';
import { PaymentResponseDto } from '../dto/payment-response.dto';
@ApiTags('payments')
@ApiCookieAuth('hurtz-session')
@UseGuards(AuthGuard, RolesGuard)
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}
  @Get('reservations/:reservationId')
  @ApiOkResponse({ type: PaymentResponseDto, isArray: true })
  list(
    @Param('reservationId', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PaymentResponseDto[]> {
    return this.payments.list(id, user);
  }
  @Get('reservations/:reservationId/statement')
  @ApiOkResponse({ type: PaymentStatementDto })
  statement(
    @Param('reservationId', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PaymentStatementDto> {
    return this.payments.statement(id, user);
  }

  @Get('reservations/:reservationId/deposit-applications')
  @ApiOkResponse({ type: DepositApplicationResponseDto, isArray: true })
  listDepositApplications(
    @Param('reservationId', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<DepositApplicationResponseDto[]> {
    return this.payments.listDepositApplications(id, user);
  }
  @Post(':id/deposit-applications')
  @Roles(UserRole.ADMIN)
  @ApiCreatedResponse({ type: DepositApplicationResponseDto })
  applyDeposit(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: ApplyDepositDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<DepositApplicationResponseDto> {
    return this.payments.applyDeposit(id, input, user.id);
  }
  @Patch('deposit-applications/:id/void')
  @Roles(UserRole.ADMIN)
  @ApiOkResponse({ type: DepositApplicationResponseDto })
  voidDepositApplication(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<DepositApplicationResponseDto> {
    return this.payments.voidDepositApplication(id, user.id);
  }

  @Post()
  @Roles(UserRole.ADMIN)
  @ApiCreatedResponse({ type: PaymentResponseDto })
  create(
    @Body() input: CreatePaymentDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PaymentResponseDto> {
    return this.payments.create(input, user.id);
  }
  @Patch(':id/status')
  @Roles(UserRole.ADMIN)
  @ApiOkResponse({ type: PaymentResponseDto })
  setStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: UpdatePaymentStatusDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PaymentResponseDto> {
    return this.payments.setStatus(id, input.status, user.id);
  }
  @Post(':id/refunds')
  @Roles(UserRole.ADMIN)
  @ApiCreatedResponse({ type: PaymentResponseDto })
  refund(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: RefundPaymentDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PaymentResponseDto> {
    return this.payments.refund(id, input.amount, user.id);
  }
}
