import { Check, Column, Entity, Index, PrimaryGeneratedColumn, Unique } from 'typeorm';

import { nullableNumericTransformer } from '../../../common/database/numeric.transformer';
import { DEFAULT_BUSINESS_TIME_ZONE } from '../../../common/time/time-zone';
import { DEFAULT_AFTER_HOURS_RETURN_INSTRUCTIONS } from '../domain/after-hours-return';
import type { BranchOpeningHours } from '../domain/opening-hours';

@Entity({ name: 'branches' })
@Check('chk_branch_time_zone', 'valid_branch_time_zone("timeZone")')
@Check('chk_branch_opening_hours', 'valid_branch_opening_hours("openingHours")')
@Check(
  'chk_branch_after_hours_return_instructions',
  `"afterHoursReturnInstructions" ~ '[^[:space:]]'`,
)
@Unique('uq_branches_name', ['name'])
@Index('idx_branches_active_name', ['isActive', 'name'])
@Check(
  'chk_branches_coordinates',
  "(((latitude IS NULL) = (longitude IS NULL)) AND ((latitude >= ('-90'::integer)::numeric) AND (latitude <= (90)::numeric)) AND ((longitude >= ('-180'::integer)::numeric) AND (longitude <= (180)::numeric)))",
)
export class Branch {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 120 })
  name!: string;

  @Column({ type: 'varchar', length: 240, nullable: true })
  address!: string | null;

  @Column({
    type: 'numeric',
    precision: 9,
    scale: 6,
    nullable: true,
    transformer: nullableNumericTransformer,
  })
  latitude!: number | null;

  @Column({
    type: 'numeric',
    precision: 9,
    scale: 6,
    nullable: true,
    transformer: nullableNumericTransformer,
  })
  longitude!: number | null;

  @Column({ type: 'boolean', default: true })
  isActive!: boolean;

  @Column({ type: 'varchar', length: 80, default: DEFAULT_BUSINESS_TIME_ZONE })
  timeZone!: string;

  @Column({ type: 'jsonb', nullable: true })
  openingHours!: BranchOpeningHours[] | null;

  @Column({
    type: 'varchar',
    length: 1000,
    nullable: true,
    default: DEFAULT_AFTER_HOURS_RETURN_INSTRUCTIONS,
  })
  afterHoursReturnInstructions!: string | null;

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  createdAt!: Date;

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  updatedAt!: Date;
}
