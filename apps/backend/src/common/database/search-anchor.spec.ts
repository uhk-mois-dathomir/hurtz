import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findSearchAnchor } from './search-anchor';

describe('substring search anchor', () => {
  it('extracts literal words without treating wildcards as literals', () => {
    assert.equal(findSearchAnchor('customer@example.test Skoda'), 'customer');
    assert.equal(findSearchAnchor('Škoda%Octavia'), 'Octavia');
    assert.equal(findSearchAnchor('a_b % __'), undefined);
    assert.equal(findSearchAnchor('xy'), undefined);
  });
});
