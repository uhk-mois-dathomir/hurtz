import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { CustomersController } from './controllers/customers.controller';
import { CustomerProfile } from './entities/customer-profile.entity';
import { CustomerProfilesRepository } from './repositories/customer-profiles.repository';
import { CustomersService } from './services/customers.service';

@Module({
  imports: [TypeOrmModule.forFeature([CustomerProfile]), AuthModule, AuditModule],
  controllers: [CustomersController],
  providers: [CustomerProfilesRepository, CustomersService],
  exports: [CustomersService],
})
export class CustomersModule {}
