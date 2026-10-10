import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, QueryFailedError, type EntityManager } from 'typeorm';
import { moneyToCents } from '../../../common/validation/money';
import { AuditService } from '../../audit/services/audit.service';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import { UserRole } from '../../auth/entities/user.entity';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import { ReservationsService } from './reservations.service';
import { ReservationChargesRepository } from '../repositories/reservation-charges.repository';
import { CreateReservationChargeDto } from '../dto/create-reservation-charge.dto';
import { ReservationChargeResponseDto } from '../dto/reservation-charge-response.dto';
@Injectable()
export class ReservationBillingService {
  constructor(
    private readonly reservations: ReservationsService,
    private readonly charges: ReservationChargesRepository,
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}
  async getChargeContext(
    reservationId: string,
    chargeId: string,
    manager: EntityManager,
  ): Promise<{ amount: number }> {
    const booking = await this.reservations.getPaymentContext(reservationId, manager);
    if (!booking.isCompleted)
      throw new ConflictException('Return the vehicle before applying its deposit');
    const charge = await this.charges.findForUpdate(manager, chargeId, reservationId);
    if (charge === null) throw new NotFoundException('Charge not found');
    if (charge.voidedAt !== null) throw new ConflictException('Cannot pay a voided charge');
    return { amount: charge.amount };
  }
  async getContext(
    id: string,
    manager: EntityManager,
  ): Promise<{
    currency: string;
    baseRent: number;
    chargesTotal: number;
    totalDue: number;
    depositAmount: number;
  }> {
    const booking = await this.reservations.getPaymentContext(id, manager);
    const chargesTotal = await this.charges.total(manager, id);
    return {
      currency: booking.currency,
      baseRent: booking.totalPrice,
      chargesTotal,
      totalDue: (Math.round(booking.totalPrice * 100) + Math.round(chargesTotal * 100)) / 100,
      depositAmount: booking.depositAmountSnapshot,
    };
  }
  async list(id: string, user: AuthenticatedUser): Promise<ReservationChargeResponseDto[]> {
    if (user.role === UserRole.ADMIN) await this.reservations.getPaymentContext(id);
    else await this.reservations.getByCustomerId(id, user.id);
    return (await this.charges.list(id)).map(ReservationChargeResponseDto.fromEntity);
  }
  async create(
    id: string,
    input: CreateReservationChargeDto,
    actorUserId: string,
  ): Promise<ReservationChargeResponseDto> {
    moneyToCents(input.amount);
    return this.write(async (manager) => {
      const booking = await this.reservations.getPaymentContext(id, manager);
      if (!booking.canCollectPayment)
        throw new ConflictException('Cannot charge a cancelled or missed reservation');
      const charge = await this.charges.insert(manager, {
        reservationId: id,
        ...input,
        description: input.description.trim(),
        currency: booking.currency,
        recordedBy: actorUserId,
        voidedAt: null,
        voidedBy: null,
      });
      await this.audit.record(
        {
          actorUserId,
          source: AuditSource.REST,
          action: 'create_reservation_charge',
          entityType: 'reservation_charge',
          entityId: charge.id,
          metadata: { reservationId: id, amount: charge.amount, kind: charge.kind },
        },
        manager,
      );
      return ReservationChargeResponseDto.fromEntity(charge);
    });
  }
  async void(
    id: string,
    chargeId: string,
    actorUserId: string,
  ): Promise<ReservationChargeResponseDto> {
    return this.write(async (manager) => {
      await this.reservations.getPaymentContext(id, manager);
      const charge = await this.charges.findForUpdate(manager, chargeId, id);
      if (charge === null) throw new NotFoundException('Charge not found');
      if (charge.voidedAt !== null) return ReservationChargeResponseDto.fromEntity(charge);
      charge.voidedAt = new Date();
      charge.voidedBy = actorUserId;
      const saved = await this.charges.save(manager, charge);
      await this.audit.record(
        {
          actorUserId,
          source: AuditSource.REST,
          action: 'void_reservation_charge',
          entityType: 'reservation_charge',
          entityId: charge.id,
          metadata: { reservationId: id },
        },
        manager,
      );
      return ReservationChargeResponseDto.fromEntity(saved);
    });
  }
  private async write<T>(run: (manager: EntityManager) => Promise<T>): Promise<T> {
    try {
      return await this.dataSource.transaction(run);
    } catch (error: unknown) {
      if (error instanceof QueryFailedError) {
        const cause: unknown = error.driverError;
        if (
          typeof cause === 'object' &&
          cause !== null &&
          'constraint' in cause &&
          ['charge_paid_limit', 'charge_total_limit', 'charge_closed'].includes(
            String(cause.constraint),
          )
        ) {
          throw new ConflictException(
            'Charge violates the reservation balance; refund paid amounts before voiding',
          );
        }
      }
      throw error;
    }
  }
}
