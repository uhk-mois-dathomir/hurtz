import {
  Body,
  HttpCode,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { ApiPaginatedResponse } from '../../../common/dto/api-paginated-response.decorator';
import type { PaginatedResponseDto } from '../../../common/dto/paginated-response.dto';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { SWAGGER_SESSION_SECURITY_SCHEME } from '../../../openapi/swagger-document';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { UserRole } from '../../auth/entities/user.entity';
import { AuthGuard } from '../../auth/guards/auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import { CreateCardPaymentDto, CreatePaymentDto } from '../dto/create-payment.dto';
import { RefundablePaymentResponseDto } from '../dto/refundable-payment-response.dto';
import { PaymentResponseDto } from '../dto/payment-response.dto';
import { PaymentStatementDto } from '../dto/payment-statement.dto';
import { RefundPaymentDto } from '../dto/refund-payment.dto';
import { UpdatePaymentStatusDto } from '../dto/update-payment-status.dto';
import { PaymentsService } from '../services/payments.service';

@ApiTags('payments')
@ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)
@UseGuards(AuthGuard, RolesGuard)
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get('reservations/:reservationId')
  @ApiPaginatedResponse(PaymentResponseDto)
  list(
    @Param('reservationId', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: PaginationQueryDto,
  ): Promise<PaginatedResponseDto<PaymentResponseDto>> {
    return this.payments.list(id, user, query.page, query.limit, query.includeTotal);
  }

  @Get('reservations/:reservationId/statement')
  @ApiOkResponse({ type: PaymentStatementDto })
  statement(
    @Param('reservationId', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PaymentStatementDto> {
    return this.payments.statement(id, user);
  }

  @Get(':id/refundable')
  @Roles(UserRole.ADMIN)
  @ApiOkResponse({ type: RefundablePaymentResponseDto })
  refundable(@Param('id', ParseUUIDPipe) id: string): Promise<RefundablePaymentResponseDto> {
    return this.payments.refundable(id);
  }

  /** Card payment approved by the demo gateway; customers may pay only their own booking. */
  @Post('card')
  @Roles(UserRole.ADMIN, UserRole.CUSTOMER)
  @ApiCreatedResponse({ type: PaymentResponseDto })
  recordCardPayment(
    @Body() input: CreateCardPaymentDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PaymentResponseDto> {
    return this.payments.recordCardPayment(input, user);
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

  @Post(':id/void-refund')
  @HttpCode(200)
  @Roles(UserRole.ADMIN)
  @ApiOkResponse({ type: PaymentResponseDto })
  voidRefund(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PaymentResponseDto> {
    return this.payments.voidRefund(id, user.id);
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
