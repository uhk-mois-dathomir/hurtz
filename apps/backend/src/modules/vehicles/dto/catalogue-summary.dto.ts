import { ApiProperty } from '@nestjs/swagger';
import { VehicleCategory } from '../entities/vehicle.entity';
export class CategorySummaryDto {
  category!: VehicleCategory;
  currency!: string;
  count!: number;
  minDailyRate!: number;
  maxDailyRate!: number;
}
export class CatalogueSummaryDto {
  totalVehicles!: number;
  @ApiProperty({ type: [CategorySummaryDto] })
  categories!: CategorySummaryDto[];
}
