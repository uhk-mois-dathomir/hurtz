import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  DriverReadinessCheck,
  DriverReadinessResult,
  evaluateDriverReadiness,
} from '../domain/driver-readiness';
import { DriverLicenseCategory } from '../types/driver-license-category';

const COMPLETE_PROFILE = {
  phone: '+420 777 123 456',
  dateOfBirth: '1990-05-20',
  driverLicenseNumber: 'AB123456',
  driverLicenseValidUntil: '2030-12-31',
  driverLicenseCategories: [DriverLicenseCategory.B],
};
const RENTAL = { startDate: '2026-12-04', endDate: '2026-12-07' };

function resultOf(
  readiness: ReturnType<typeof evaluateDriverReadiness>,
  check: DriverReadinessCheck,
): DriverReadinessResult | undefined {
  return readiness.checks.find((item) => item.check === check)?.result;
}

describe('driver readiness', () => {
  it('accepts a complete profile for the whole rental', () => {
    const readiness = evaluateDriverReadiness(COMPLETE_PROFILE, RENTAL);
    assert.equal(readiness.isReady, true);
  });

  it('reports every missing detail of an empty profile', () => {
    const readiness = evaluateDriverReadiness(null, RENTAL);
    assert.equal(readiness.isReady, false);
    assert.ok(readiness.checks.every((item) => item.result === DriverReadinessResult.MISSING));
  });

  it('requires the licence to stay valid until the return date', () => {
    const readiness = evaluateDriverReadiness(
      { ...COMPLETE_PROFILE, driverLicenseValidUntil: '2026-12-06' },
      RENTAL,
    );
    assert.equal(resultOf(readiness, DriverReadinessCheck.LICENCE_VALIDITY), 'INVALID');
    assert.equal(
      resultOf(
        evaluateDriverReadiness(
          { ...COMPLETE_PROFILE, driverLicenseValidUntil: '2026-12-07' },
          RENTAL,
        ),
        DriverReadinessCheck.LICENCE_VALIDITY,
      ),
      'OK',
    );
  });

  it('checks the minimum age on the pick-up date and the B category', () => {
    const readiness = evaluateDriverReadiness(
      {
        ...COMPLETE_PROFILE,
        dateOfBirth: '2008-12-05',
        driverLicenseCategories: [DriverLicenseCategory.A],
      },
      RENTAL,
    );
    assert.equal(resultOf(readiness, DriverReadinessCheck.AGE), 'INVALID');
    assert.equal(resultOf(readiness, DriverReadinessCheck.LICENCE_CATEGORY_B), 'INVALID');
    assert.equal(
      resultOf(
        evaluateDriverReadiness({ ...COMPLETE_PROFILE, dateOfBirth: '2008-12-04' }, RENTAL),
        DriverReadinessCheck.AGE,
      ),
      'OK',
    );
  });
});
