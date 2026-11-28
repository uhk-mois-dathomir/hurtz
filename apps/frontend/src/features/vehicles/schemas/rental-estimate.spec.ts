import { expect, it } from 'vitest';
import { estimateRentalDays } from './rental-estimate';
it('counts the 25-hour autumn rental day as one day', () => {
  expect(estimateRentalDays('2027-10-30T08:00:00Z', '2027-10-31T09:00:00Z', 'Europe/Prague')).toBe(
    1,
  );
});
it('counts the 23-hour spring rental day as one day', () => {
  expect(estimateRentalDays('2027-03-27T09:00:00Z', '2027-03-28T08:00:00Z', 'Europe/Prague')).toBe(
    1,
  );
});
it('rounds a partial additional local day up', () => {
  expect(estimateRentalDays('2027-10-30T08:00:00Z', '2027-10-31T09:01:00Z', 'Europe/Prague')).toBe(
    2,
  );
});
it('does not invent an estimate for invalid dates or time zones', () => {
  expect(estimateRentalDays('invalid', 'invalid', 'Europe/Prague')).toBeUndefined();
  expect(
    estimateRentalDays('2027-01-01T09:00:00Z', '2027-01-02T09:00:00Z', 'invalid'),
  ).toBeUndefined();
});
