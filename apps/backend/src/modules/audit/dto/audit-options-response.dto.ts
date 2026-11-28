import { ApiProperty } from '@nestjs/swagger';
export class AuditOptionsResponseDto {
  @ApiProperty({ type: [String] }) actions!: string[];
  @ApiProperty({ type: [String] }) entityTypes!: string[];
}
