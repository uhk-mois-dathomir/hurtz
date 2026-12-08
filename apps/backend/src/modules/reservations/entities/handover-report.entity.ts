import { Check, Column, Entity, ForeignKey, Index, PrimaryGeneratedColumn } from 'typeorm';

import type { VehicleInspectionItem } from '../dto/vehicle-handover.dto';

/** Which hand-over of the rental the customer is describing. */
export enum HandoverStage {
  PICKUP = 'PICKUP',
  RETURN = 'RETURN',
}

/**
 * The customer's own record of the vehicle at a hand-over. It is evidence beside
 * the staff record on the reservation and never changes the rental or fleet state.
 */
@Entity({ name: 'handover_reports' })
@Index('uq_handover_reports_reservation_stage', ['reservationId', 'stage'], { unique: true })
@Index('idx_handover_reports_submitter', ['submittedBy'])
@Check('chk_handover_reports_stage', `"stage" IN ('PICKUP','RETURN')`)
@Check('chk_handover_reports_odometer', '("odometerKm" >= 0)')
@Check(
  'chk_handover_reports_fuel',
  '(("fuelPercent" IS NULL) OR (("fuelPercent" >= 0) AND ("fuelPercent" <= 100)))',
)
@Check('chk_handover_reports_checklist', `(jsonb_typeof(checklist) = 'array'::text)`)
@Check(
  'chk_handover_reports_notes',
  '(("conditionNotes" IS NULL) OR (length(btrim(("conditionNotes")::text)) > 0))',
)
export class HandoverReport {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'pk_handover_reports' })
  id!: string;

  @ForeignKey('reservations', 'id', {
    name: 'fk_handover_reports_reservation',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  })
  @Column({ type: 'uuid' })
  reservationId!: string;

  @Column({ type: 'varchar', length: 16 })
  stage!: HandoverStage;

  /** Inspection items the customer confirmed as fine. */
  @Column({ type: 'jsonb' })
  checklist!: VehicleInspectionItem[];

  @Column({ type: 'integer' })
  odometerKm!: number;

  @Column({ type: 'smallint', nullable: true })
  fuelPercent!: number | null;

  @Column({ type: 'varchar', length: 2000, nullable: true })
  conditionNotes!: string | null;

  @ForeignKey('users', 'id', {
    name: 'fk_handover_reports_submitter',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  })
  @Column({ type: 'uuid' })
  submittedBy!: string;

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  createdAt!: Date;
}
