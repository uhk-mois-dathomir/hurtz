import type { OAuthClient } from '../entities/oauth-client.entity';

export class ConnectedAppResponseDto {
  clientId!: string;

  clientName!: string;

  static fromEntity(this: void, client: OAuthClient): ConnectedAppResponseDto {
    return {
      clientId: client.clientId,
      clientName: client.clientName,
    };
  }
}
