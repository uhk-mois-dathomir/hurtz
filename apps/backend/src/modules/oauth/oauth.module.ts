import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuthModule } from '../auth/auth.module';
import { OAuthClient } from './entities/oauth-client.entity';
import { OAuthGrant } from './entities/oauth-grant.entity';
import { OAuthRepository } from './repositories/oauth.repository';
import { OAuthService } from './services/oauth.service';

@Module({
  imports: [TypeOrmModule.forFeature([OAuthClient, OAuthGrant]), AuthModule],
  providers: [OAuthRepository, OAuthService],
  exports: [OAuthService],
})
export class OAuthModule {}
