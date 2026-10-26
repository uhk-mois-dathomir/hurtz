/**
 * OAuth is served by Express rather than Vite. These script-free pages intentionally
 * mirror the Hurtz React shell (colours, brand, cards, buttons and responsive layout).
 * No client-supplied value is interpolated without HTML escaping.
 */
export type OAuthLanguage = 'cs' | 'en';

// Browsers apply form-action to redirects after a submit too, so the consent form
// must also allow the client's redirect origin or the 303 back to the client is blocked.
export const oauthHtmlCsp = (redirectOrigin?: string): string =>
  "default-src 'none'; form-action 'self'" +
  (redirectOrigin === undefined ? '' : ' ' + redirectOrigin) +
  "; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'";

const copy = {
  cs: {
    home: 'Zpět na Hurtz',
    language: 'Jazyk',
    badge: 'Bezpečné propojení',
    eyebrow: 'HURTZ / PROPOJENÍ',
    authorizeTitle: 'Propojit účet s asistentem',
    authorizeLead: 'Rozhodněte, zda může externí aplikace přistupovat k vašim údajům v Hurtz.',
    continueTitle: 'Dokončení propojení',
    continueLead: 'Potvrďte, který účet chcete propojit.',
    registerTitle: 'Vytvoření účtu',
    registerLead: 'Zaregistrujte se a poté samostatně potvrďte přístup asistenta.',
    errorTitle: 'Účet již existuje',
    errorLead: 'S tímto e-mailem už účet máte. Použijte přihlášení v původní žádosti o propojení.',
    client: 'Aplikace',
    permissions: 'Požadovaná oprávnění',
    important: 'Než přístup povolíte',
    notice:
      'Přístup povolujte pouze aplikacím, kterým důvěřujete. Práva k zápisu umožňují měnit rezervace.',
    account: 'Přihlášený účet',
    useAccount: 'Povolit tomuto účtu',
    login: 'Přihlášení jiným účtem',
    loginFirst: 'Přihlášení',
    email: 'E-mail Hurtz',
    password: 'Heslo Hurtz',
    approveLogin: 'Přihlásit a povolit přístup',
    deny: 'Zamítnout přístup',
    createAccount: 'Nemáte účet?',
    register: 'Vytvořit účet Hurtz',
    registrationNote:
      'Samotná registrace nepovoluje aplikaci přístup. O souhlas budete požádáni později.',
    fullName: 'Jméno a příjmení',
    newPassword: 'Heslo (minimálně 10 znaků)',
    registerSubmit: 'Založit účet a pokračovat',
    returnToRegistration: 'Zkusit registraci znovu',
    accountAdvice: 'Pokud již účet máte, vraťte se do původního okna se žádostí a přihlaste se.',
    independentConsent: 'Registrace a povolení přístupu jsou oddělené kroky.',
  },
  en: {
    home: 'Back to Hurtz',
    language: 'Language',
    badge: 'Secure connection',
    eyebrow: 'HURTZ / CONNECTION',
    authorizeTitle: 'Connect your account',
    authorizeLead: 'Decide whether an external application can access your Hurtz account.',
    continueTitle: 'Complete connection',
    continueLead: 'Confirm which account you want to connect.',
    registerTitle: 'Create an account',
    registerLead: 'Sign up, then separately approve access for the assistant.',
    errorTitle: 'Account already exists',
    errorLead:
      'An account with this email already exists. Sign in from the original authorization request.',
    client: 'Application',
    permissions: 'Requested permissions',
    important: 'Before granting access',
    notice:
      'Only approve applications you trust. Write access lets an assistant change reservations.',
    account: 'Signed-in account',
    useAccount: 'Authorize this account',
    login: 'Use another account',
    loginFirst: 'Sign in',
    email: 'Hurtz email',
    password: 'Hurtz password',
    approveLogin: 'Sign in and authorize',
    deny: 'Deny access',
    createAccount: 'Need an account?',
    register: 'Create a Hurtz account',
    registrationNote:
      'Creating an account does not authorize the application. You will be asked to consent separately.',
    fullName: 'Full name',
    newPassword: 'Password (at least 10 characters)',
    registerSubmit: 'Create account and continue',
    returnToRegistration: 'Try registering again',
    accountAdvice:
      'If you already have an account, return to the original authorization page and sign in.',
    independentConsent: 'Account creation and authorization are separate steps.',
  },
} as const;

type Key = keyof typeof copy.en;
function t(language: OAuthLanguage, key: Key): string {
  return copy[language][key];
}

export function escapeOAuthHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function resolveOAuthLanguage(input: {
  readonly query?: unknown;
  readonly posted?: unknown;
  readonly cookieHeader?: string;
  readonly acceptLanguage?: string;
}): OAuthLanguage {
  if (input.query === 'cs' || input.query === 'en') return input.query;
  if (input.posted === 'cs' || input.posted === 'en') return input.posted;
  const languageCookie = input.cookieHeader
    ?.split(';')
    .map((pair) => pair.trim())
    .find((pair) => pair.startsWith('hurtz-language='))
    ?.slice('hurtz-language='.length);
  if (languageCookie === 'cs' || languageCookie === 'en') return languageCookie;
  const preferred = input.acceptLanguage?.split(',')[0]?.trim().toLowerCase();
  return preferred === 'en' || preferred?.startsWith('en-') ? 'en' : 'cs';
}

function languageUrl(pageUrl: string, language: OAuthLanguage): string {
  const url = new URL(pageUrl, 'https://hurtz.invalid');
  url.searchParams.set('lang', language);
  return escapeOAuthHtml(url.pathname + url.search);
}

const styles = `
:root{font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#111827;background:#f5f7fb;font-synthesis:none}
*{box-sizing:border-box}
body{margin:0;min-width:320px;min-height:100vh;background:radial-gradient(circle at 80% -10%,rgba(250,204,21,.16),transparent 32rem),#f5f7fb}
a{color:inherit}
h1,h2,p{margin-top:0}
h1{margin-bottom:.65rem;font-size:clamp(2rem,4vw,3.6rem);line-height:1.02;letter-spacing:-.045em}
h2{margin-bottom:.7rem;letter-spacing:-.025em}
.topbar{display:flex;align-items:center;gap:1.25rem;min-height:70px;padding:0 4vw;border-bottom:1px solid rgba(17,24,39,.08);background:rgba(255,255,255,.9)}
.brand{font-size:1.25rem;font-weight:900;letter-spacing:-.06em;text-decoration:none}
.nav-links{display:flex;flex:1;gap:1rem;align-items:center;color:#6b7280;font-weight:650;font-size:.9rem}
.nav-links a{text-decoration:none}
.nav-links a:hover{text-decoration:underline}
.language-switch{display:flex;align-items:center;gap:.45rem;font-size:.82rem}
.language-switch a{display:inline-flex;padding:.45rem .6rem;text-decoration:none;border-radius:9px}
.language-switch a[aria-current="true"]{background:#fef3c7;color:#92400e;font-weight:800}
.ai-badge{padding:.42rem .7rem;border-radius:999px;background:#111827;color:#fff;font-size:.72rem;font-weight:800;letter-spacing:.04em;text-transform:uppercase}
.page-container{width:min(1100px,92vw);margin:0 auto;padding:3.5rem 0 5rem}
.hero{display:flex;flex-direction:column;justify-content:center;min-height:200px;padding:2.7rem 3rem;border-radius:32px;background:#111827;color:#fff}
.eyebrow{margin:0 0 .6rem;color:#ca8a04;font-size:.75rem;font-weight:900;letter-spacing:.12em;text-transform:uppercase}
.hero .eyebrow{color:#facc15}
.hero-copy{max-width:750px;margin:0;color:#cbd5e1;font-size:1.05rem;line-height:1.65}
.grid{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(280px,.75fr);gap:1.5rem;align-items:start;margin-top:1.5rem}
.form-card,.summary-card{padding:2rem;border:1px solid #e5e7eb;border-radius:22px;background:#fff;box-shadow:0 18px 50px rgba(15,23,42,.05)}
.stack>*+*{margin-top:1rem}
.muted{color:#6b7280;line-height:1.55}
label{display:grid;gap:.45rem;color:#374151;font-size:.82rem;font-weight:800}
input{font:inherit;width:100%;min-height:44px;padding:.65rem .8rem;border:1px solid #d1d5db;border-radius:11px;background:#fff;color:#111827;outline:none}
input:focus-visible{border-color:#ca8a04;box-shadow:0 0 0 3px rgba(202,138,4,.12)}
.button{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:.65rem 1rem;border:1px solid transparent;border-radius:11px;cursor:pointer;text-decoration:none;font:inherit;font-weight:800;text-align:center}
.button:hover{filter:brightness(.96)}
.button:focus-visible,a:focus-visible{outline:3px solid #ca8a04;outline-offset:3px}
.button-primary{background:#facc15;color:#111827}
.button-secondary{border-color:#d1d5db;background:#fff;color:#111827}
.button-wide{width:100%}
.divider{border:0;border-top:1px solid #e5e7eb;margin:1.5rem 0}
.notice{padding:1rem;border-radius:14px;background:#fffbeb;color:#78350f;line-height:1.55}
.detail{margin:0 0 1.3rem}
.detail dt{color:#6b7280;font-size:.75rem;font-weight:700;margin-bottom:.35rem}
.detail dd{margin:0 0 1rem;font-weight:800;overflow-wrap:anywhere}
.summary-card{position:sticky;top:1rem}
.summary-card p{line-height:1.6}
.helper-link{color:#92400e;font-weight:800}
.footer{margin:1.5rem 0 0;color:#6b7280;text-align:center;font-size:.8rem}
@media(max-width:760px){.topbar{padding:.7rem 1rem;flex-wrap:wrap}.nav-links{flex:1}.ai-badge{display:none}.page-container{width:min(94vw,100%);padding:1.5rem 0 3rem}.hero{padding:1.7rem;min-height:auto}.grid{grid-template-columns:1fr}.form-card,.summary-card{padding:1.4rem}.summary-card{position:static}}
`;

function renderShell(options: {
  readonly language: OAuthLanguage;
  readonly pageUrl: string;
  readonly title: string;
  readonly lead: string;
  readonly main: string;
  readonly aside: string;
}): string {
  const { language, pageUrl, title, lead, main, aside } = options;
  const csCurrent = language === 'cs' ? 'true' : 'false';
  const enCurrent = language === 'en' ? 'true' : 'false';
  return `<!doctype html>
<html lang="${language}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#111827">
  <meta name="referrer" content="same-origin">
  <title>Hurtz · ${escapeOAuthHtml(title)}</title>
  <style>${styles}</style>
</head>
<body>
<header class="topbar">
  <a class="brand" href="/">HURTZ</a>
  <nav class="nav-links" aria-label="Hurtz"><a href="/">${t(language, 'home')}</a></nav>
  <div class="language-switch" aria-label="${t(language, 'language')}">
    <a href="${languageUrl(pageUrl, 'cs')}" lang="cs" aria-current="${csCurrent}">Čeština</a>
    <a href="${languageUrl(pageUrl, 'en')}" lang="en" aria-current="${enCurrent}">English</a>
  </div>
  <span class="ai-badge">MCP</span>
</header>
<main class="page-container">
  <section class="hero"><p class="eyebrow">${t(language, 'eyebrow')}</p>
    <h1>${escapeOAuthHtml(title)}</h1><p class="hero-copy">${escapeOAuthHtml(lead)}</p>
  </section>
  <div class="grid">
    <div class="form-card stack">${main}</div>
    <aside class="summary-card stack">${aside}</aside>
  </div>
  <p class="footer">HURTZ · ${t(language, 'badge')}</p>
</main>
</body>
</html>`;
}

function scopeDetails(language: OAuthLanguage, clientName: string, scope: string): string {
  return `<dl class="detail">
    <dt>${t(language, 'client')}</dt><dd>${escapeOAuthHtml(clientName)}</dd>
    <dt>${t(language, 'permissions')}</dt><dd>${escapeOAuthHtml(scope)}</dd>
  </dl>`;
}

export function renderOAuthConsentPage(input: {
  readonly language: OAuthLanguage;
  readonly pageUrl: string;
  readonly ticket: string;
  readonly clientName: string;
  readonly scope: string;
  readonly accountEmail: string | null;
  readonly continuing?: boolean;
}): string {
  const { language, ticket, accountEmail, clientName, scope } = input;
  const hidden = `<input type="hidden" name="ticket" value="${escapeOAuthHtml(ticket)}">
    <input type="hidden" name="lang" value="${language}">`;
  const account =
    accountEmail === null
      ? ''
      : `
    <section class="stack">
      <h2>${t(language, 'account')}</h2><p class="muted">${escapeOAuthHtml(accountEmail)}</p>
      <form method="post" action="/oauth/consent">${hidden}
        <button class="button button-primary button-wide" type="submit" name="approved" value="yes">${t(language, 'useAccount')}</button>
      </form>
    </section><hr class="divider">`;
  const login = `
    <h2>${accountEmail === null ? t(language, 'loginFirst') : t(language, 'login')}</h2>
    <form method="post" action="/oauth/consent" class="stack">
      ${hidden}
      <label>${t(language, 'email')}<input type="email" name="email" maxlength="254" required autocomplete="username"></label>
      <label>${t(language, 'password')}<input type="password" name="password" required autocomplete="current-password"></label>
      <button class="button button-primary button-wide" type="submit" name="approved" value="yes">${t(language, 'approveLogin')}</button>
    </form>
    <p class="muted">${t(language, 'createAccount')}
      <a class="helper-link" href="${languageUrl('/oauth/register?ticket=' + encodeURIComponent(ticket), language)}">${t(language, 'register')}</a>
    </p>
    <hr class="divider">
    <form method="post" action="/oauth/consent">${hidden}
      <button class="button button-secondary button-wide" type="submit" name="approved" value="no">${t(language, 'deny')}</button>
    </form>`;
  return renderShell({
    language,
    pageUrl: input.pageUrl,
    title: t(language, input.continuing ? 'continueTitle' : 'authorizeTitle'),
    lead: t(language, input.continuing ? 'continueLead' : 'authorizeLead'),
    main: account + login,
    aside: `<h2>${t(language, 'important')}</h2>${scopeDetails(language, clientName, scope)}<p class="notice">${t(language, 'notice')}</p>`,
  });
}

export function renderOAuthRegistrationPage(input: {
  readonly language: OAuthLanguage;
  readonly ticket: string;
  readonly clientName: string;
  readonly scope: string;
}): string {
  const { language, ticket, clientName, scope } = input;
  const pageUrl = '/oauth/register?ticket=' + encodeURIComponent(ticket);
  return renderShell({
    language,
    pageUrl,
    title: t(language, 'registerTitle'),
    lead: t(language, 'registerLead'),
    main: `<h2>${t(language, 'register')}</h2>
      <form method="post" action="/oauth/register-account" class="stack">
        <input type="hidden" name="ticket" value="${escapeOAuthHtml(ticket)}">
        <input type="hidden" name="lang" value="${language}">
        <label>${t(language, 'fullName')}<input type="text" name="fullName" required minlength="2" maxlength="120" autocomplete="name"></label>
        <label>${t(language, 'email')}<input type="email" name="email" required maxlength="254" autocomplete="email"></label>
        <label>${t(language, 'newPassword')}<input type="password" name="password" required minlength="10" maxlength="128" autocomplete="new-password"></label>
        <button class="button button-primary button-wide" type="submit">${t(language, 'registerSubmit')}</button>
      </form>
      <p class="muted">${t(language, 'registrationNote')}</p>`,
    aside: `<h2>${t(language, 'important')}</h2>${scopeDetails(language, clientName, scope)}
      <p class="notice">${t(language, 'independentConsent')}</p>`,
  });
}

export function renderOAuthRegistrationConflict(input: {
  readonly language: OAuthLanguage;
  readonly ticket: string;
}): string {
  const { language, ticket } = input;
  return renderShell({
    language,
    pageUrl: '/oauth/register?ticket=' + encodeURIComponent(ticket),
    title: t(language, 'errorTitle'),
    lead: t(language, 'errorLead'),
    main: `<h2>${t(language, 'errorTitle')}</h2><p class="muted">${t(language, 'accountAdvice')}</p>
      <a class="button button-secondary" href="${languageUrl('/oauth/register?ticket=' + encodeURIComponent(ticket), language)}">${t(language, 'returnToRegistration')}</a>`,
    aside: `<h2>${t(language, 'important')}</h2><p class="notice">${t(language, 'registrationNote')}</p>`,
  });
}
