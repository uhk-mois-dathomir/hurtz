import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { foldSearchText } from './search-text';

describe('vehicle search text normalization', () => {
  it('matches Latin names with composed and decomposed accents regardless of casing', () => {
    for (const value of ['Citroën', 'Citroen', 'CITROËN', 'Citroe\u0308n']) {
      assert.equal(foldSearchText(value), 'citroen');
    }
    assert.equal(foldSearchText('ŠKODA Žluťoučký'), 'skoda zlutoucky');
    assert.equal(foldSearchText('Mégane'), 'megane');
  });

  it('preserves numbers, punctuation and existing wildcard search behavior', () => {
    assert.equal(foldSearchText('CITROËN %Ber_lingo 1.6'), 'citroen %ber_lingo 1.6');
  });
});
