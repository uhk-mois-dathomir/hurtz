import assert from 'node:assert/strict';
import { it } from 'node:test';

import { readSessionCookie } from '../security/session-cookie';

it('reads and decodes the first session cookie', () => {
  assert.equal(readSessionCookie('other=1; hurtz_session=a%3Db; hurtz_session=second'), 'a=b');
  assert.equal(readSessionCookie('hurtz_session='), '');
});

it('rejects absent and malformed session cookies', () => {
  assert.equal(readSessionCookie(undefined), null);
  assert.equal(readSessionCookie('other=1'), null);
  assert.equal(readSessionCookie('hurtz_session=%ZZ; hurtz_session=second'), null);
});
