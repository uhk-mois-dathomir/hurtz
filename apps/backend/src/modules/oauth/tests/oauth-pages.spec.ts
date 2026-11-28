import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  renderOAuthErrorPage,
  oauthHtmlCsp,
  renderOAuthConsentPage,
  renderOAuthRegistrationConflict,
  renderOAuthRegistrationPage,
  resolveOAuthLanguage,
} from '../views/oauth-pages';

const ticket = 'a'.repeat(43);

describe('Hurtz OAuth pages', () => {
  it('uses the same accessible brand style on both authorization and registration', () => {
    const consent = renderOAuthConsentPage({
      language: 'cs',
      pageUrl: '/oauth/continue?ticket=' + ticket,
      ticket,
      clientName: 'Assistant',
      scope: 'mcp:read mcp:write',
      accountEmail: null,
    });
    const registration = renderOAuthRegistrationPage({
      language: 'en',
      ticket,
      clientName: 'Assistant',
      scope: 'mcp:read',
    });
    for (const html of [consent, registration]) {
      assert.match(html, /class="topbar"/);
      assert.match(html, /class="brand" href="\/"/);
      assert.match(html, /class="button button-primary button-wide"/);
      assert.match(html, /name="ticket"/);
      assert.match(html, /name="lang"/);
      assert.match(html, /viewport/);
      assert.match(html, /lang="cs"/);
      assert.match(html, /lang="en"/);
    }
    assert.match(consent, /lang="cs"/);
    assert.match(registration, /<html lang="en">/);
    assert.match(oauthHtmlCsp(), /default-src 'none'/);
    assert.match(oauthHtmlCsp('https://claude.ai'), /form-action 'self' https:\/\/claude\.ai;/);
    assert.doesNotMatch(consent, /<script/);
  });

  it('HTML-escapes the client name, account email, scope and ticket', () => {
    const html = renderOAuthConsentPage({
      language: 'en',
      pageUrl: '/oauth/authorize?state=s',
      ticket: '"><script>alert(1)</script>',
      clientName: '<img src=x onerror=alert(1)>',
      scope: '<b>write</b>',
      accountEmail: '<admin@example.com>',
    });
    assert.doesNotMatch(html, /<script|<img|<b>write/);
    assert.match(html, /&lt;img/);
    assert.match(html, /&lt;admin@example.com&gt;/);
    assert.match(html, /&quot;&gt;&lt;script/);
  });

  it('preserves the registration ticket and switches the language without losing context', () => {
    const html = renderOAuthRegistrationPage({
      language: 'cs',
      ticket,
      clientName: 'Client',
      scope: 'mcp:read',
    });
    assert.match(html, new RegExp('href="/oauth/register\\?ticket=' + ticket + '&amp;lang=en"'));
    assert.match(html, /action="\/oauth\/register-account"/);
    assert.match(html, /name="lang" value="cs"/);
    assert.match(html, new RegExp('href="/oauth/consent\\?ticket=' + ticket + '&amp;lang=cs"'));
  });

  it('uses a localized branded error instead of an unstyled plain-text response', () => {
    const html = renderOAuthRegistrationConflict({ language: 'en', ticket });
    assert.match(html, /Account already exists/);
    assert.match(html, /class="hero"/);
    assert.match(html, /href="\/oauth\/register\?ticket=/);
  });

  it('resolves explicit, form, cookie and browser languages in priority order', () => {
    assert.equal(
      resolveOAuthLanguage({ query: 'en', posted: 'cs', cookieHeader: 'hurtz-language=cs' }),
      'en',
    );
    assert.equal(resolveOAuthLanguage({ posted: 'en', cookieHeader: 'hurtz-language=cs' }), 'en');
    assert.equal(resolveOAuthLanguage({ cookieHeader: 'other=a; hurtz-language=en' }), 'en');
    assert.equal(
      resolveOAuthLanguage({ cookieHeader: 'hurtz-language=cs', browserLanguage: 'en' }),
      'cs',
    );
    assert.equal(resolveOAuthLanguage({ browserLanguage: 'en' }), 'en');
    assert.equal(resolveOAuthLanguage({ browserLanguage: false }), 'cs');
  });
});

it('localizes human-readable OAuth errors independently of protocol identifiers', () => {
  for (const kind of ['credentials', 'request', 'server'] as const) {
    const cs = renderOAuthErrorPage('cs', kind);
    const en = renderOAuthErrorPage('en', kind);
    assert.match(cs, /lang="cs"/);
    assert.match(cs, /Připojení se nezdařilo/);
    assert.match(en, /lang="en"/);
    assert.match(en, /Connection failed/);
    assert.doesNotMatch(en, /Připojení se nezdařilo/);
    assert.doesNotMatch(cs, /Connection failed/);
  }
});
