import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { AuditModule } from '../audit/audit.module';
import { CustomerProfile } from './entities/customer-profile.entity';
import { CustomerProfilesRepository } from './repositories/customer-profiles.repository';
import { CustomersService } from './services/customers.service';
import { CustomersController } from './controllers/customers.controller';
@Module({
  imports: [TypeOrmModule.forFeature([CustomerProfile]), AuthModule, AuditModule],
  controllers: [CustomersController],
  providers: [CustomerProfilesRepository, CustomersService],
  exports: [CustomersService],
})
export class CustomersModule {}
