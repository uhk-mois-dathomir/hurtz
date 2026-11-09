import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { after, before, describe, it } from 'node:test';

import { ForbiddenException, Module, UnauthorizedException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request, Response } from 'express';

import { UserRole } from '../../auth/entities/user.entity';
import { RequestAuthContextService } from '../../auth/services/request-auth-context.service';
import { createMcpBearerMiddleware } from '../services/mcp-authentication';

@Module({})
class TestModule {}

describe('official MCP bearer authentication over HTTP', () => {
  const resource = new URL('https://hurtz.example/mcp');
  const context = new RequestAuthContextService();
  let app: NestExpressApplication;
  let url = '';

  before(async () => {
    app = await NestFactory.create<NestExpressApplication>(TestModule, { logger: false });
    app.use(
      createMcpBearerMiddleware(
        {
          authenticate: async (header) => {
            if (header === 'Bearer revoked') throw new UnauthorizedException();
            if (header === 'Bearer failure') throw new Error('Storage unavailable');
            await setImmediate();
            const id = header === 'Bearer write' ? 'writer' : 'reader';
            return {
              user: { id, fullName: id, email: id + '@example.com', role: UserRole.CUSTOMER },
              clientId: 'test-client',
              expiresAt: Date.now() / 1000 + (header === 'Bearer expired' ? -60 : 60),
              resource:
                header === 'Bearer wrong-resource' ? 'https://other.example/mcp' : resource.href,
              scope: new Set(id === 'writer' ? ['mcp:read', 'mcp:write'] : ['mcp:read']),
            };
          },
        },
        context,
        resource,
      ),
    );
    app.use(async (request: Request, response: Response) => {
      await setImmediate();
      let canWrite = true;
      try {
        context.requireScope('mcp:write');
      } catch (error: unknown) {
        if (!(error instanceof ForbiddenException)) throw error;
        canWrite = false;
      }
      response.json({
        userId: context.getRequired().id,
        canWrite,
        clientId: request.auth?.clientId,
      });
    });
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
  });
  after(async () => {
    if (app) await app.close();
  });

  it('keeps user identity and scopes isolated across concurrent requests', async () => {
    const results = await Promise.all(
      ['read', 'write', 'read', 'write'].map(async (token) => {
        const response = await fetch(url, { headers: { authorization: 'Bearer ' + token } });
        assert.equal(response.status, 200);
        const result: unknown = await response.json();
        return result;
      }),
    );
    assert.deepEqual(
      results,
      ['reader', 'writer', 'reader', 'writer'].map((userId) => ({
        userId,
        canWrite: userId === 'writer',
        clientId: 'test-client',
      })),
    );
    assert.throws(() => context.getRequired(), UnauthorizedException);
  });

  it('rejects missing, malformed, revoked, expired and wrong-resource credentials with discovery', async () => {
    for (const authorization of [
      undefined,
      'Basic value',
      'Bearer revoked',
      'Bearer expired',
      'Bearer wrong-resource',
    ]) {
      const response = await fetch(url, {
        headers: authorization === undefined ? {} : { authorization },
      });
      assert.equal(response.status, 401);
      assert.match(
        response.headers.get('www-authenticate') ?? '',
        /resource_metadata="https:\/\/hurtz.example\/\.well-known\/oauth-protected-resource\/mcp"/,
      );
      await response.arrayBuffer();
    }
  });

  it('returns a server error when the verifier infrastructure fails', async () => {
    const response = await fetch(url, { headers: { authorization: 'Bearer failure' } });
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), {
      error: 'server_error',
      error_description: 'Internal Server Error',
    });
  });
});
