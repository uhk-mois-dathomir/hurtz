import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuthController } from './controllers/auth.controller';
import { AuthSession } from './entities/auth-session.entity';
import { User } from './entities/user.entity';
import { AuthGuard } from './guards/auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { AuthSessionsRepository } from './repositories/auth-sessions.repository';
import { UsersRepository } from './repositories/users.repository';
import { AuthService } from './services/auth.service';
import { RequestAuthContextService } from './services/request-auth-context.service';

@Module({
  imports: [TypeOrmModule.forFeature([User, AuthSession])],
  controllers: [AuthController],
  providers: [
    UsersRepository,
    AuthSessionsRepository,
    AuthService,
    RequestAuthContextService,
    AuthGuard,
    RolesGuard,
  ],
  exports: [AuthService, RequestAuthContextService, AuthGuard, RolesGuard],
})
export class AuthModule {}
