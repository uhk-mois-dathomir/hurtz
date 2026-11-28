import { parseCookie } from 'cookie';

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
  "; style-src 'unsafe-inline'; img-src 'self'; font-src 'self'; base-uri 'none'; frame-ancestors 'none'";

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
    accountAdvice: 'Pokud již účet máte, pokračujte přihlášením.',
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
    accountAdvice: 'If you already have an account, continue to sign in.',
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
  readonly browserLanguage?: string | false;
}): OAuthLanguage {
  if (input.query === 'cs' || input.query === 'en') return input.query;
  if (input.posted === 'cs' || input.posted === 'en') return input.posted;
  const languageCookie = parseCookie(input.cookieHeader ?? '')['hurtz-language'];
  if (languageCookie === 'cs' || languageCookie === 'en') return languageCookie;
  return input.browserLanguage === 'en' ? 'en' : 'cs';
}

function languageUrl(pageUrl: string, language: OAuthLanguage): string {
  const url = new URL(pageUrl, 'https://hurtz.invalid');
  url.searchParams.set('lang', language);
  return escapeOAuthHtml(url.pathname + url.search);
}

const styles = `
@font-face{font-family:Inter;font-style:normal;font-weight:400;font-display:swap;src:url('/oauth/assets/fonts/inter-400.ttf') format('truetype')}
@font-face{font-family:Inter;font-style:normal;font-weight:600;font-display:swap;src:url('/oauth/assets/fonts/inter-600.ttf') format('truetype')}
@font-face{font-family:'Barlow Condensed';font-style:normal;font-weight:700;font-display:swap;src:url('/oauth/assets/fonts/barlow-condensed-700.ttf') format('truetype')}
:root{color-scheme:dark;font-family:Inter,system-ui,sans-serif;color:#f5f5f5;background:#101114;font-synthesis:none;--brand:#ffc107;--border:#3c3e43;--muted:#b5b7bf}
*{box-sizing:border-box}body{margin:0;min-height:100vh;isolation:isolate;line-height:1.6}body:before{content:'';position:fixed;inset:-16px;z-index:-1;background:linear-gradient(#101114bb,#101114ee),url('/oauth/assets/images/parking.webp') center/cover;filter:blur(8px);pointer-events:none}
a{color:inherit}h1,h2,p{margin-top:0}h1,h2,.brand{font-family:'Barlow Condensed',sans-serif;font-weight:700;line-height:1.1}h1{margin-bottom:1rem;font-size:clamp(2.25rem,5vw,3.5rem);letter-spacing:-.02em}h2{margin-bottom:1rem;font-size:1.75rem}
.topbar{display:flex;align-items:center;gap:1.5rem;min-height:80px;padding:1rem max(1rem,calc((100vw - 1200px)/2));border-bottom:1px solid var(--border);background:#101114ee}.brand{font-size:2rem;text-decoration:none;letter-spacing:-.03em}.brand:after{content:'.';color:var(--brand)}.nav-links{display:flex;flex:1;gap:1rem;align-items:center;color:var(--muted);font-size:.875rem}.nav-links a{text-decoration:none}.nav-links a:hover{color:var(--brand)}
.language-switch{display:flex;align-items:center;gap:.25rem;font-size:.875rem}.language-switch a{display:inline-flex;min-height:44px;align-items:center;padding:.5rem .75rem;text-decoration:none;border:1px solid transparent;border-radius:.4rem}.language-switch a[aria-current="true"]{border-color:var(--border);color:var(--brand)}.ai-badge{padding:.4rem .75rem;border:1px solid var(--border);border-radius:.4rem;color:var(--brand);font-size:.875rem;font-weight:600}
.page-container{width:min(1100px,100%);margin:0 auto;padding:3rem 1.5rem 4rem}.hero{padding:0 0 2rem;border-bottom:1px solid var(--border)}.eyebrow{margin:0 0 1rem;color:var(--brand);font-size:.875rem;font-weight:600;letter-spacing:.08em}.hero-copy{max-width:65ch;margin:0;color:var(--muted);line-height:1.7}.grid{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,.9fr);gap:1.5rem;align-items:start;margin-top:2rem}
.form-card,.summary-card{min-width:0;padding:2rem;border:1px solid var(--border);border-radius:.6rem;background:#202124f5;box-shadow:0 12px 40px #0003}.stack>*+*{margin-top:1.25rem}.muted{color:var(--muted);line-height:1.65}label{display:grid;gap:.5rem;color:#f5f5f5;font-size:.875rem;font-weight:600}input{font:inherit;width:100%;min-width:0;min-height:48px;padding:.75rem;border:1px solid #55575d;border-radius:.4rem;background:#101114;color:#f5f5f5}input:focus-visible{outline:2px solid var(--brand);outline-offset:3px}
.button{display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:.75rem 1rem;border:1px solid transparent;border-radius:.4rem;cursor:pointer;text-decoration:none;font:inherit;font-weight:600;text-align:center;line-height:1.4}.button:hover{filter:brightness(1.1)}.button:focus-visible,a:focus-visible{outline:2px solid var(--brand);outline-offset:4px}.button-primary{background:var(--brand);color:#101114}.button-secondary{border-color:#72747c;background:transparent;color:#f5f5f5}.button-wide{width:100%}.divider{border:0;border-top:1px solid var(--border);margin:1.5rem 0}.notice{padding:1rem;border-left:3px solid var(--brand);background:#ffc1070d;color:#f7dda0;line-height:1.65}.detail{margin:0 0 1.5rem}.detail dt{color:var(--muted);font-size:.875rem;margin-bottom:.5rem}.detail dd{margin:0 0 1.25rem;font-weight:600;overflow-wrap:anywhere}.summary-card{position:sticky;top:1.5rem}.helper-link{color:var(--brand);font-weight:600}.footer{margin:2rem 0 0;color:var(--muted);text-align:center;font-size:.875rem}.scope-label{display:block;margin-bottom:.5rem}.scope-label strong{color:var(--brand)}
@media(max-width:760px){.topbar{padding:1rem;gap:.75rem;flex-wrap:wrap}.nav-links{order:3;flex-basis:100%}.language-switch{margin-left:auto}.ai-badge{display:none}.page-container{padding:2rem 1rem 3rem}.grid{grid-template-columns:minmax(0,1fr)}.form-card,.summary-card{padding:1.25rem}.summary-card{position:static;grid-row:1}.button{width:100%}}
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
  <meta name="theme-color" content="#101114">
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
    <dt>${t(language, 'permissions')}</dt><dd>${scope
      .split(' ')
      .map(
        (value) =>
          `<span class="scope-label"><strong>${escapeOAuthHtml(value)}</strong> · ${escapeOAuthHtml(value === 'mcp:read' ? (language === 'cs' ? 'Čtení dostupných údajů' : 'Read available information') : value === 'mcp:write' ? (language === 'cs' ? 'Provádění změn podle oprávnění vašeho účtu' : 'Make changes allowed by your account') : value)}</span>`,
      )
      .join('')}</dd>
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
  readonly errorMessage?: string;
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
      <form novalidate method="post" action="/oauth/consent">${hidden}
        <button class="button button-primary button-wide" type="submit" name="approved" value="yes">${t(language, 'useAccount')}</button>
      </form>
    </section><hr class="divider">`;
  const login = `
    <h2>${accountEmail === null ? t(language, 'loginFirst') : t(language, 'login')}</h2>
    <form novalidate method="post" action="/oauth/consent" class="stack">
      ${hidden}
      <label>${t(language, 'email')}<input type="email" name="email" maxlength="254" required autocomplete="username"></label>
      <label>${t(language, 'password')}<input type="password" name="password" required autocomplete="current-password"></label>
      <button class="button button-primary button-wide" type="submit" name="approved" value="yes">${t(language, 'approveLogin')}</button>
    </form>
    <p class="muted">${t(language, 'createAccount')}
      <a class="helper-link" href="${languageUrl('/oauth/register?ticket=' + encodeURIComponent(ticket), language)}">${t(language, 'register')}</a>
    </p>
    <hr class="divider">
    <form novalidate method="post" action="/oauth/consent">${hidden}
      <button class="button button-secondary button-wide" type="submit" name="approved" value="no">${t(language, 'deny')}</button>
    </form>`;
  return renderShell({
    language,
    pageUrl: input.pageUrl,
    title: t(language, input.continuing ? 'continueTitle' : 'authorizeTitle'),
    lead: t(language, input.continuing ? 'continueLead' : 'authorizeLead'),
    main:
      (input.errorMessage
        ? `<p class="notice" role="alert">${escapeOAuthHtml(input.errorMessage)}</p>`
        : '') +
      account +
      login,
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
      <form novalidate method="post" action="/oauth/register-account" class="stack">
        <input type="hidden" name="ticket" value="${escapeOAuthHtml(ticket)}">
        <input type="hidden" name="lang" value="${language}">
        <label>${t(language, 'fullName')}<input type="text" name="fullName" required minlength="2" maxlength="120" autocomplete="name"></label>
        <label>${t(language, 'email')}<input type="email" name="email" required maxlength="254" autocomplete="email"></label>
        <label>${t(language, 'newPassword')}<input type="password" name="password" required minlength="10" maxlength="128" autocomplete="new-password"></label>
        <button class="button button-primary button-wide" type="submit">${t(language, 'registerSubmit')}</button>
      </form>
      <p class="muted">${t(language, 'registrationNote')}</p>
      <a class="helper-link" href="${languageUrl('/oauth/consent?ticket=' + encodeURIComponent(ticket), language)}">${t(language, 'loginFirst')}</a>`,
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
      <a class="button button-primary" href="${languageUrl('/oauth/consent?ticket=' + encodeURIComponent(ticket), language)}">${t(language, 'loginFirst')}</a>
      <a class="button button-secondary" href="${languageUrl('/oauth/register?ticket=' + encodeURIComponent(ticket), language)}">${t(language, 'returnToRegistration')}</a>`,
    aside: `<h2>${t(language, 'important')}</h2><p class="notice">${t(language, 'registrationNote')}</p>`,
  });
}

export function renderOAuthErrorPage(
  language: OAuthLanguage,
  kind: 'credentials' | 'request' | 'server',
): string {
  const cs = language === 'cs';
  return renderShell({
    language,
    pageUrl: '/oauth/consent',
    title: cs ? 'Připojení se nezdařilo' : 'Connection failed',
    lead: cs
      ? 'Připojení aplikace se nepodařilo dokončit.'
      : 'The application connection could not be completed.',
    main: `<h2>${cs ? 'Co dál?' : 'What next?'}</h2><p role="alert">${kind === 'credentials' ? (cs ? 'Přihlášení se nezdařilo. Zkontrolujte e-mail a heslo.' : 'Sign-in failed. Check your email and password.') : kind === 'server' ? (cs ? 'Služba je dočasně nedostupná. Zkuste připojení později.' : 'The service is temporarily unavailable. Try connecting again later.') : cs ? 'Požadavek je neplatný nebo vypršel. Vraťte se do připojované aplikace a spusťte připojení znovu.' : 'The request is invalid or has expired. Return to the connecting application and start the connection again.'}</p><a class="button button-primary" href="/">${cs ? 'Zpět na Hurtz' : 'Back to Hurtz'}</a>`,
    aside: `<p>${t(language, 'notice')}</p>`,
  });
}
