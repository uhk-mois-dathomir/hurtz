import { IsISO8601 } from 'class-validator';
import { FleetQueryDto } from '../../vehicles/dto/fleet-query.dto';
export class FleetCalendarQueryDto extends FleetQueryDto {
  @IsISO8601({ strict: true })
  startAt!: string;
  @IsISO8601({ strict: true })
  endAt!: string;
}
