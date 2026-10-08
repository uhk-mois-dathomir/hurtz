import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuthModule } from '../auth/auth.module';
import { AuditModule } from '../audit/audit.module';
import { BranchesController } from './controllers/branches.controller';
import { Branch } from './entities/branch.entity';
import { BranchesRepository } from './repositories/branches.repository';
import { BranchesService } from './services/branches.service';

@Module({
  imports: [TypeOrmModule.forFeature([Branch]), AuthModule, AuditModule],
  controllers: [BranchesController],
  providers: [BranchesRepository, BranchesService],
  exports: [BranchesService],
})
export class BranchesModule {}
