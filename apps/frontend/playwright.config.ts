import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:5174',
    trace: 'retain-on-failure',
    extraHTTPHeaders: { Origin: 'http://localhost:5174' },
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' } },
  ],
  webServer: [
    {
      command:
        'pnpm --filter @hurtz/backend build && pnpm test:ui:prepare && pnpm --filter @hurtz/backend start',
      cwd: '../..',
      url: 'http://localhost:3001/api/health',
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        NODE_ENV: 'test',
        PORT: '3001',
        DB_NAME: 'hurtz_test',
        HURTZ_E2E_ALLOW_DESTRUCTIVE_TESTS: 'true',
        CORS_ORIGIN: 'http://localhost:5174',
        MCP_PUBLIC_URL: 'http://localhost:5174/mcp',
        MCP_OAUTH_ISSUER: 'http://localhost:5174',
        AUTH_COOKIE_SECURE: 'false',
      },
    },
    {
      command: 'pnpm dev --port 5174 --strictPort',
      url: 'http://localhost:5174',
      reuseExistingServer: false,
      env: { HURTZ_API_ORIGIN: 'http://localhost:3001' },
    },
  ],
});
