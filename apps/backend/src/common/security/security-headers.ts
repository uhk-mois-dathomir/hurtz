import helmet from 'helmet';

export function createSecurityHeadersMiddleware(isSecure: boolean) {
  return helmet({
    // OAuth HTML supplies its own CSP; Swagger also needs its own asset policy.
    contentSecurityPolicy: false,
    strictTransportSecurity: isSecure ? { maxAge: 31_536_000, includeSubDomains: true } : false,
    xFrameOptions: { action: 'deny' },
    // Same-origin OAuth form submissions must retain their Origin.
    referrerPolicy: { policy: 'same-origin' },
  });
}
