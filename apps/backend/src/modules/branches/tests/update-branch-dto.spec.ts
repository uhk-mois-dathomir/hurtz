import assert from 'node:assert/strict';
import { it } from 'node:test';
import { BadRequestException, ValidationPipe } from '@nestjs/common';

import { UpdateBranchDto } from '../dto/update-branch.dto';

const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });
const validate = (value: Record<string, unknown>): Promise<unknown> =>
  pipe.transform(value, { type: 'body', metatype: UpdateBranchDto });

it('accepts omitted fields and preserves explicit nulls supported by branch updates', async () => {
  await validate({});
  const dto = await validate({
    openingHours: null,
    afterHoursReturnInstructions: null,
    latitude: null,
  });
  assert.ok(dto instanceof UpdateBranchDto);
  assert.equal(dto.openingHours, null);
  assert.equal(dto.afterHoursReturnInstructions, null);
  assert.equal(dto.latitude, null);
});

it('returns HTTP 400 for explicit null in optional string fields', async () => {
  for (const field of ['name', 'address', 'timeZone']) {
    await assert.rejects(() => validate({ [field]: null }), BadRequestException, field);
  }
});

it('inherits branch transformations and nested validation', async () => {
  const dto = await validate({
    afterHoursReturnInstructions: '  Use the key box  ',
    latitude: '50.08',
  });
  assert.ok(dto instanceof UpdateBranchDto);
  assert.equal(dto.afterHoursReturnInstructions, 'Use the key box');
  assert.equal(dto.latitude, 50.08);
  await assert.rejects(
    () => validate({ openingHours: [{ dayOfWeek: 8, opensAt: '08:00', closesAt: '18:00' }] }),
    BadRequestException,
  );
});
