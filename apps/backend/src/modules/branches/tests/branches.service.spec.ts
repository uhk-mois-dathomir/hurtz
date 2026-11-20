import { TransactionHost } from '@nestjs-cls/transactional';
import { createTestTransactionHost } from '../../../common/testing/transaction-host';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { QueryFailedError } from 'typeorm';

import { AuditService } from '../../audit/services/audit.service';
import { BranchesRepository } from '../repositories/branches.repository';
import { BranchesService } from '../services/branches.service';
import { Branch } from '../entities/branch.entity';

describe('BranchesService', () => {
  it('rejects a whitespace-only branch name', async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        BranchesService,
        { provide: AuditService, useValue: { record: async () => undefined } },
        { provide: BranchesRepository, useValue: {} },
        { provide: TransactionHost, useValue: createTestTransactionHost({}) },
      ],
    }).compile();
    await assert.rejects(
      () => moduleRef.get(BranchesService).create({ name: '   ' }),
      BadRequestException,
    );
  });

  it('lists deactivated branches for administration but hides them from customers', async () => {
    const branches = [
      { id: 'a', name: 'Praha', isActive: true },
      { id: 'b', name: 'Brno', isActive: false },
    ] as Branch[];
    const moduleRef = await Test.createTestingModule({
      providers: [
        BranchesService,
        { provide: AuditService, useValue: { record: async () => undefined } },
        {
          provide: BranchesRepository,
          useValue: {
            findAll: async () => branches,
            findActive: async () => branches.filter((branch) => branch.isActive),
          },
        },
        { provide: TransactionHost, useValue: createTestTransactionHost({}) },
      ],
    }).compile();
    const service = moduleRef.get(BranchesService);

    // Without the inactive one, administration could never reactivate it.
    assert.deepEqual(
      (await service.listAll()).map((branch) => branch.name),
      ['Praha', 'Brno'],
    );
    assert.deepEqual(
      (await service.listActive()).map((branch) => branch.name),
      ['Praha'],
    );
  });

  function setup(branch: Branch | null, failOnSave = false) {
    const manager = {};
    const calls: string[] = [];
    const repository = {
      findByNameForUpdate: async (name: string) => {
        assert.equal(TransactionHost.getInstance().tx, manager);
        calls.push('lock:' + name);
        return branch;
      },
      save: async (value: Branch) => {
        assert.equal(TransactionHost.getInstance().tx, manager);
        calls.push('save');
        if (failOnSave) {
          throw new QueryFailedError(
            'UPDATE branches',
            [],
            Object.assign(new Error('Database constraint violation'), {
              code: '23514',
              constraint: 'branch_active_rentals',
            }),
          );
        }
        return value;
      },
    };
    const dataSource = {
      transaction: async (callback: (transactionManager: object) => Promise<unknown>) =>
        callback(manager),
    };
    return {
      repository,
      dataSource,
      calls,
    };
  }

  it('updates a branch under a row lock in one transaction', async () => {
    const branch = Object.assign(new Branch(), {
      name: 'Praha',
      address: null,
      latitude: null,
      longitude: null,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const mocks = setup(branch);
    const moduleRef = await Test.createTestingModule({
      providers: [
        BranchesService,
        { provide: AuditService, useValue: { record: async () => undefined } },
        { provide: BranchesRepository, useValue: mocks.repository },
        { provide: TransactionHost, useValue: createTestTransactionHost(mocks.dataSource) },
      ],
    }).compile();

    const updated = await moduleRef.get(BranchesService).update('Praha', { isActive: false });
    assert.equal(updated.isActive, false);
    assert.deepEqual(mocks.calls, ['lock:Praha', 'save']);
  });

  it('returns conflict when database denies branch deactivation', async () => {
    const branch = Object.assign(new Branch(), {
      name: 'Praha',
      address: null,
      latitude: null,
      longitude: null,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const mocks = setup(branch, true);
    const moduleRef = await Test.createTestingModule({
      providers: [
        BranchesService,
        { provide: AuditService, useValue: { record: async () => undefined } },
        { provide: BranchesRepository, useValue: mocks.repository },
        { provide: TransactionHost, useValue: createTestTransactionHost(mocks.dataSource) },
      ],
    }).compile();

    await assert.rejects(
      () => moduleRef.get(BranchesService).update('Praha', { isActive: false }),
      ConflictException,
    );
  });

  it('translates a concurrent duplicate branch insertion into conflict', async () => {
    const repository = {
      findByName: async () => null,
      create: (name: string) => Object.assign(new Branch(), { name, isActive: true }),
      save: async () => {
        throw new QueryFailedError(
          'INSERT branches',
          [],
          Object.assign(new Error('Database constraint violation'), {
            code: '23505',
            constraint: 'branches_pkey',
          }),
        );
      },
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        BranchesService,
        { provide: AuditService, useValue: { record: async () => undefined } },
        { provide: BranchesRepository, useValue: repository },
        {
          provide: TransactionHost,
          useValue: createTestTransactionHost({
            transaction: async (action: (manager: object) => Promise<unknown>) => action({}),
          }),
        },
      ],
    }).compile();

    await assert.rejects(
      () => moduleRef.get(BranchesService).create({ name: 'Praha' }),
      ConflictException,
    );
  });

  it('returns not found when the branch does not exist', async () => {
    const mocks = setup(null);
    const moduleRef = await Test.createTestingModule({
      providers: [
        BranchesService,
        { provide: AuditService, useValue: { record: async () => undefined } },
        { provide: BranchesRepository, useValue: mocks.repository },
        { provide: TransactionHost, useValue: createTestTransactionHost(mocks.dataSource) },
      ],
    }).compile();

    await assert.rejects(
      () => moduleRef.get(BranchesService).update('Missing', { isActive: false }),
      NotFoundException,
    );
  });
});
