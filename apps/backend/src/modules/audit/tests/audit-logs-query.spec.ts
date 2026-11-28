import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import type { AuthService } from '../../auth/services/auth.service';
import { AuditLogsQueryDto } from '../dto/audit-logs-query.dto';
import type { AuditRepository } from '../repositories/audit.repository';
import { AuditService } from '../services/audit.service';

describe('Audit log pagination and input validation', () => {
  it('rejects invalid pagination and malformed filtering', async () => {
    const query = plainToInstance(AuditLogsQueryDto, {
      page: '0',
      limit: '101',
      source: 'UNTRUSTED',
      actorUserId: 'wrong',
    });
    const errors = await validate(query);
    assert.deepEqual(errors.map((error) => error.property).sort(), [
      'actorUserId',
      'limit',
      'page',
      'source',
    ]);
  });

  it('accepts pagination defaults and valid search parameters', async () => {
    const query = plainToInstance(AuditLogsQueryDto, {
      source: 'REST',
      page: '2',
      limit: '25',
      createdFrom: '2026-10-01T00:00:00Z',
      createdTo: '2026-10-08T16:00:00Z',
    });
    assert.equal(query.page, 2);
    assert.equal(query.limit, 25);
    assert.deepEqual(await validate(query), []);
  });

  it('rejects an inverted date range before accessing persistence', async () => {
    let called = false;
    const repository = {
      list: async () => {
        called = true;
        return [];
      },
    } as unknown as AuditRepository;
    const service = new AuditService(repository, {
      getUserIdentities: async () => [],
    } as unknown as AuthService);
    await assert.rejects(
      () =>
        service.listPage({
          page: 1,
          limit: 10,
          createdFrom: '2026-10-08T17:00:00Z',
          createdTo: '2026-10-08T16:00:00Z',
        }),
      BadRequestException,
    );
    assert.equal(called, false);
  });
});
