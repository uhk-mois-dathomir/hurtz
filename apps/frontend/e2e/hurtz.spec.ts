import {
  test,
  expect,
  type APIRequestContext,
  type Page,
  type BrowserContext,
} from '@playwright/test';
import { randomUUID, createHash } from 'node:crypto';

const PASSWORD = 'Hurtz-ui-tests-2026!';
const unique = () => randomUUID().replaceAll('-', '').slice(0, 10);
const interval = (daysAhead = 2) => {
  const start = new Date();
  start.setDate(start.getDate() + daysAhead);
  start.setHours(10, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 2);
  return { startAt: start.toISOString(), endAt: end.toISOString() };
};
async function json(request: APIRequestContext, path: string, data?: unknown) {
  const response =
    data === undefined ? await request.get(path) : await request.post(path, { data });
  expect(response.ok(), `${path}: ${await response.text()}`).toBeTruthy();
  return response.json();
}
const contexts = new WeakMap<APIRequestContext, BrowserContext>();
let adminCookies: Awaited<ReturnType<APIRequestContext['storageState']>>['cookies'] | undefined;
async function admin(request: APIRequestContext) {
  const context = contexts.get(request);
  if (adminCookies && context) {
    await context.addCookies(adminCookies);
    if ((await request.get('/api/auth/me')).ok()) return;
    adminCookies = undefined;
  }
  await json(request, '/api/auth/login', { email: 'ui-admin@example.test', password: PASSWORD });
  adminCookies = (await request.storageState()).cookies.filter(
    (cookie) => cookie.name === 'hurtz_session',
  );
}
async function customer(request: APIRequestContext) {
  const email = `ui-${unique()}@example.test`;
  await json(request, '/api/auth/register', {
    fullName: 'UI Test Driver',
    email,
    password: PASSWORD,
  });
  const response = await request.patch('/api/customers/me', {
    data: {
      phone: '+420 777 123 456',
      driverLicenseNumber: 'TEST12345',
      driverLicenseValidUntil: '2035-12-31',
      driverLicenseCategories: ['B'],
      dateOfBirth: '1995-01-01',
    },
  });
  expect(response.ok()).toBeTruthy();
  return email;
}
async function vehicle(request: APIRequestContext) {
  await admin(request);
  const branch = await json(request, '/api/branches', {
    name: `UI branch ${unique()}`,
    openingHours: null,
    latitude: 50.2,
    longitude: 15.8,
  });
  return json(request, '/api/fleet', {
    make: 'Škoda',
    model: `UI ${unique()}`,
    vin: `TMB${unique().toUpperCase().replace(/[IOQ]/g, 'X')}1234`,
    registrationPlate: `UI-${unique()}`,
    category: 'COMPACT',
    transmission: 'AUTOMATIC',
    fuelType: 'PETROL',
    seats: 5,
    dailyRate: 1000,
    odometerKm: 100,
    branchName: branch.name,
    latitude: 50.2,
    longitude: 15.8,
  });
}
async function booking(request: APIRequestContext, vehicleId: string, dates = interval()) {
  const quote = await json(request, '/api/reservations/quote', { vehicleId, ...dates });
  return json(request, '/api/reservations', {
    vehicleId,
    ...dates,
    pickupBranchId: quote.pickupBranchId,
    returnBranchId: quote.returnBranchId,
    quoteFingerprint: quote.fingerprint,
  });
}
async function noPageOverflow(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
}

test.beforeEach(async ({ context }) => {
  contexts.set(context.request, context);
  await context.addInitScript(() => {
    if (localStorage.getItem('hurtz-language') === null)
      localStorage.setItem('hurtz-language', 'en');
  });
});

test('public pages and the full admin workspace fit the viewport', async ({ page }) => {
  for (const path of ['/about', '/', '/account']) {
    await page.goto(path);
    await expect(page.locator('main h1')).toBeVisible();
    await noPageOverflow(page);
  }
  await admin(page.request);
  for (const path of [
    '/admin',
    '/admin/fleet',
    '/admin/calendar',
    '/admin/reservations',
    '/admin/overdue',
    '/admin/branches',
    '/admin/audit',
  ]) {
    await page.goto(path);
    await expect(page.locator('main h1')).toBeVisible();
    await expect(page.getByText('The server answered in a format', { exact: false })).toHaveCount(
      0,
    );
    await noPageOverflow(page);
  }
});

test('tablet and narrow-phone layouts contain wide data', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Additional breakpoints are checked once.');
  await admin(page.request);
  for (const width of [320, 768, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of [
      '/about',
      '/',
      '/account',
      '/admin/calendar',
      '/admin/fleet',
      '/admin/audit',
    ]) {
      await page.goto(path);
      await expect(page.locator('main h1')).toBeVisible();
      await expect(page.locator('wa-spinner')).toHaveCount(0);
      await expect(page.getByRole('heading', { name: 'Unexpected application error' })).toHaveCount(
        0,
      );
      await noPageOverflow(page);
    }
  }
});

test('search preserves filters and rental dates across detail, back and reservation', async ({
  page,
}) => {
  const dates = interval();
  await page.goto(
    '/?' +
      new URLSearchParams({
        ...dates,
        query: 'skoda',
        transmission: 'AUTOMATIC',
        maxDailyRate: '2000',
      }),
  );
  await expect(page.locator('.vehicle-card').first()).toBeVisible();
  await page.getByRole('link', { name: 'Details', exact: true }).first().click();
  expect(new URL(page.url()).searchParams.get('startAt')).toBe(dates.startAt);
  await page.getByRole('link', { name: 'Back to car search' }).click();
  expect(new URL(page.url()).searchParams.get('query')).toBe('skoda');
  await page.getByRole('link', { name: 'Details', exact: true }).first().click();
  await page.getByRole('link', { name: 'Choose dates and reserve' }).click();
  expect(new URL(page.url()).searchParams.get('endAt')).toBe(dates.endAt);
  await expect(page.locator('select[name="pickupBranchId"]')).toBeDisabled();
  const updatedEnd = new Date(new Date(dates.endAt).getTime() + 86400000);
  const localEnd = new Date(updatedEnd.getTime() - updatedEnd.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
  await page.locator('input[name="endAt"]').fill(localEnd);
  const signIn = await page
    .getByRole('link', { name: 'Sign in or register', exact: true })
    .getAttribute('href');
  expect(
    new URL(
      new URL(signIn ?? '', 'http://localhost:5174').searchParams.get('redirect') ?? '',
      'http://localhost:5174',
    ).searchParams.get('endAt'),
  ).toBe(updatedEnd.toISOString());

  await noPageOverflow(page);
});

test('registration, sign-in, booking, date change and cancellation work through the UI', async ({
  page,
}) => {
  const car = await vehicle(page.request);
  await page.request.post('/api/auth/logout');
  await page.goto('/account');
  await page.getByRole('button', { name: 'Create new account', exact: true }).click();
  const email = `ui-${unique()}@example.test`;
  await page.getByLabel('Full name', { exact: true }).fill('UI Test Customer');
  await page.getByLabel('E-mail', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Register', exact: true }).click();
  await expect(page).toHaveURL(/\/reservations$/);
  await page.goto(`/reserve/${car.id}?${new URLSearchParams(interval())}`);
  await page.getByRole('button', { name: 'Show price', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Complete details' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Confirm for/ })).toBeDisabled();
  await page.request.patch('/api/customers/me', {
    data: {
      phone: '+420 777 123 456',
      dateOfBirth: '1990-05-20',
      driverLicenseNumber: 'TEST12345',
      driverLicenseValidUntil: '2035-12-31',
      driverLicenseCategories: ['B'],
    },
  });
  await page.goto(`/reserve/${car.id}?${new URLSearchParams(interval())}`);
  await page.getByRole('button', { name: 'Show price', exact: true }).click();
  await page.getByRole('button', { name: /^Confirm for/ }).click();
  await expect(page.getByRole('link', { name: 'Pay later' })).toBeVisible();
  await page.getByRole('button', { name: /^Pay by card/ }).click();
  const gateway = page.locator('wa-dialog');
  await expect(gateway).toContainText(/simulat/i);
  await gateway.getByLabel('Cardholder name').fill('UI Test Customer');
  await gateway.getByLabel('Card number', { exact: true }).fill('4242424242424242');
  await gateway.getByLabel('Expiry date').fill('12/30');
  await gateway.getByLabel('Security code').fill('123');
  await gateway.getByRole('button', { name: /^Pay / }).click();
  await expect(gateway).toContainText('Payment approved and recorded.');
  await gateway.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.locator('wa-tag').filter({ hasText: 'Paid in full' })).toBeVisible();
  await page.goto('/reservations');
  await page.getByRole('link', { name: 'Reservation detail' }).first().click();
  const end = new Date();
  end.setDate(end.getDate() + 5);
  end.setHours(10, 0, 0, 0);
  const localEnd = new Date(end.getTime() - end.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
  await page.locator('input[name="endAt"]').fill(localEnd);
  await page.getByRole('button', { name: 'Show new price' }).click();
  await page.getByRole('button', { name: 'Confirm new dates' }).click();
  await expect(page.getByRole('button', { name: 'Show new price' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel reservation', exact: true }).click();
  await page
    .locator('wa-dialog')
    .getByRole('button', { name: 'Cancel reservation', exact: true })
    .click();
  await expect(page.locator('wa-tag').filter({ hasText: 'CANCELLED' })).toBeVisible();
  await page.goto('/reservations');
  await page.getByRole('button', { name: 'History', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Reservation detail' })).toBeVisible();
  await page.goto('/account');
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.goto('/account');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/reservations$/);
});

test('admin handover, return, payment and refund update the customer record', async ({ page }) => {
  const car = await vehicle(page.request);
  await customer(page.request);
  const start = new Date(Date.now() + 60 * 60 * 1000);
  const reservation = await booking(page.request, car.id, {
    startAt: start.toISOString(),
    endAt: new Date(start.getTime() + 48 * 60 * 60 * 1000).toISOString(),
  });
  await admin(page.request);
  await page.goto(`/admin/reservations/${reservation.id}`);
  await expect(page.locator('input[name="amount"]')).toHaveValue('2000.00');
  await page.getByRole('button', { name: 'Open demo payment gateway', exact: true }).click();
  const dialog = page.locator('wa-dialog');
  await expect(dialog).toContainText(/simulat/i);
  await dialog.getByLabel('Cardholder name').fill('UI Test Driver');
  await dialog.getByLabel('Card number', { exact: true }).fill('4242424242424242');
  await dialog.getByLabel('Expiry date').fill('12/30');
  await dialog.getByLabel('Security code').fill('123');
  await dialog.getByRole('button', { name: /^Pay / }).click();
  await expect(dialog).toContainText('Payment approved and recorded.');
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  const pickupForm = page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Confirm pick-up', exact: true }) });
  await expect(pickupForm.locator('input[name="odometerKm"]')).toHaveValue('100');
  await expect(page.getByRole('button', { name: 'Confirm pick-up', exact: true })).toBeDisabled();
  for (const item of await pickupForm.locator('input[name^="inspection."]').all()) {
    await item.check();
  }
  await pickupForm.locator('input[name="documentsVerified"]').check();
  await page.getByRole('button', { name: 'Confirm pick-up', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Confirm return', exact: true })).toBeVisible();
  const returnForm = page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Confirm return', exact: true }) });
  await returnForm.locator('input[name="odometerKm"]').fill('150');
  await expect(returnForm).toContainText('50 km');
  await returnForm.locator('textarea').fill('Returned clean');
  await page.getByRole('button', { name: 'Confirm return', exact: true }).click();
  await expect(page.getByText('Returned clean', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Refund in full', exact: true }).click();
  await page
    .locator('wa-dialog')
    .getByRole('button', { name: 'Confirm refund', exact: true })
    .click();
  await expect(page.getByText('Fully refunded', { exact: true })).toBeVisible();
  const payments = await json(page.request, `/api/payments/reservations/${reservation.id}`);
  expect(
    payments.items.filter((payment: { kind: string }) => payment.kind === 'RENTAL'),
  ).toHaveLength(1);
  expect(
    payments.items.filter((payment: { kind: string }) => payment.kind === 'REFUND'),
  ).toHaveLength(1);
});

test('fleet search, photo management and maintenance use real API data', async ({ page }) => {
  const car = await vehicle(page.request);
  await page.goto('/admin/fleet');
  await page.locator('input[name="query"]').fill(car.registrationPlate);
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await page.getByRole('link', { name: 'Open', exact: true }).click();
  await page.getByRole('tab', { name: 'Photos' }).click();
  for (const [url, description] of [
    ['http://127.0.0.1:5174/images/garage.webp', 'Main garage'],
    ['http://127.0.0.1:5174/images/vintage.webp', 'Vintage garage'],
  ]) {
    await page.getByLabel('Image URL').fill(url);
    await page.getByLabel('Description', { exact: true }).fill(description);
    await page.getByRole('button', { name: 'Add photo', exact: true }).click();
    await expect(page.getByRole('img', { name: description, exact: true })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Make primary' }).last().click();
  await expect(
    page.locator('wa-tab-panel[name="photos"] tbody tr').first().getByRole('img'),
  ).toHaveAttribute('alt', 'Vintage garage');
  const images = await json(page.request, `/api/fleet/${car.id}/images`);
  expect(images[0].description).toBe('Vintage garage');
  await page.getByRole('tab', { name: 'Maintenance blocks' }).click();
  const dates = interval(8);
  const localDate = (value: string) => {
    const date = new Date(value);
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  };
  await page.getByLabel('From', { exact: true }).fill(localDate(dates.startAt));
  await page.getByLabel('To', { exact: true }).fill(localDate(dates.endAt));
  await page.getByLabel('Reason', { exact: true }).fill('UI service check');
  await page.getByRole('button', { name: 'Add block', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'UI service check', exact: true })).toBeVisible();
  await page.goto('/admin/calendar');
  await page
    .getByLabel('Week starting', { exact: true })
    .fill(localDate(dates.startAt).slice(0, 10));
  await page.locator('input[name="query"]').fill(car.registrationPlate);
  await page.getByRole('button', { name: 'Apply filters', exact: true }).click();
  await expect(page.getByText('UI service check', { exact: true }).first()).toBeVisible();
  await page.goto('/admin/audit');
  await page.locator('select[name="action"]').selectOption('create_vehicle_maintenance');
  await page.getByRole('button', { name: 'Apply filters', exact: true }).click();
  await expect(
    page.getByRole('cell', { name: 'UI Test Administrator', exact: false }).first(),
  ).toBeVisible();

  await noPageOverflow(page);
});

test('an administrator creates and edits a vehicle through the forms', async ({ page }) => {
  await admin(page.request);
  await page.goto('/admin/fleet');
  await page.getByRole('button', { name: 'Add vehicle', exact: true }).click();
  const form = page.locator('#create-vehicle-form');
  const plate = `UI-${unique()}`;
  await form.getByLabel('Registration plate', { exact: true }).fill(plate);
  await form
    .getByLabel('VIN', { exact: true })
    .fill(`TMB${unique().toUpperCase().replace(/[IOQ]/g, 'X')}1234`);
  await form.getByLabel('Make', { exact: true }).fill('Škoda');
  await form.getByLabel('Model', { exact: true }).fill('UI New Car');
  await form.getByLabel('Daily rate (CZK)', { exact: true }).fill('1100');
  await form.locator('select[name="branchName"]').selectOption({ index: 1 });
  await form.getByRole('button', { name: 'Add vehicle', exact: true }).click();
  await expect(form).toHaveCount(0);
  await page.getByRole('link', { name: 'Full detail', exact: true }).click();
  await page.getByLabel('Daily rate (CZK)', { exact: true }).fill('1234');
  const saved = page.waitForResponse(
    (response) => response.url().includes('/api/fleet/') && response.request().method() === 'PATCH',
  );
  await page.getByRole('button', { name: 'Save vehicle', exact: true }).click();
  const response = await saved;
  expect(response.ok()).toBeTruthy();
  expect((await response.json()).dailyRate).toBe(1234);
  await noPageOverflow(page);
});

test('customer cannot access fleet administration', async ({ page }) => {
  await customer(page.request);
  await page.goto('/admin/fleet');
  await expect(page.getByText('This area is reserved for administrator accounts.')).toBeVisible();
  expect((await page.request.get('/api/fleet')).status()).toBe(403);
});

test('OAuth login and registration share the brand and preserve separate consent', async ({
  page,
}) => {
  const client = await json(page.request, '/oauth/register', {
    client_name: 'UI Test Assistant',
    redirect_uris: ['http://localhost:5174/callback'],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  });
  const params = new URLSearchParams({
    client_id: client.client_id,
    redirect_uri: 'http://localhost:5174/callback',
    response_type: 'code',
    scope: 'mcp:read mcp:write',
    resource: 'http://localhost:5174/mcp',
    state: unique(),
    code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update('x'.repeat(64)).digest('base64url'),
  });
  await page.goto(`/oauth/authorize?${params}&lang=en`);
  await expect(page.getByRole('heading', { name: 'Connect your account' })).toBeVisible();
  await page.getByLabel('Hurtz email', { exact: true }).fill('missing-user@example.test');
  await page.getByLabel('Hurtz password', { exact: true }).fill('wrong-password');
  await page.getByRole('button', { name: 'Sign in and authorize', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Sign-in failed.');

  await noPageOverflow(page);
  await page.getByRole('link', { name: 'Create a Hurtz account', exact: true }).click();
  await expect(
    page.getByText('Account creation and authorization are separate steps.'),
  ).toBeVisible();
  await noPageOverflow(page);
});

test('after-hours key drop defaults on, persists a report and requires staff inspection', async ({
  page,
}) => {
  const car = await vehicle(page.request);
  await page.goto('/admin/branches');
  const row = page.locator('tbody tr').filter({ hasText: car.branchName });
  await row.getByRole('button', { name: 'Edit', exact: true }).click();
  const editForm = page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Save branch', exact: true }) });
  await expect(editForm.getByLabel('Allow after-hours key drop')).toBeChecked();
  await editForm
    .getByLabel('Return instructions', { exact: true })
    .fill('Park in the marked return bay. Deposit keys in the key box.');
  await editForm.getByRole('button', { name: 'Save branch', exact: true }).click();
  await expect(editForm.getByText('Branch saved.', { exact: true })).toBeVisible();
  const email = await customer(page.request);
  const start = new Date(Date.now() + 3600000);
  const reservation = await booking(page.request, car.id, {
    startAt: start.toISOString(),
    endAt: new Date(start.getTime() + 86400000).toISOString(),
  });
  await admin(page.request);
  expect(
    (
      await page.request.patch(`/api/reservations/admin/${reservation.id}/pickup`, {
        data: { odometerKm: 100, documentsVerified: true },
      })
    ).ok(),
  ).toBeTruthy();
  await json(page.request, '/api/auth/login', { email, password: PASSWORD });
  await page.goto(`/reservations/${reservation.id}`);
  await expect(
    page.getByText('Park in the marked return bay. Deposit keys in the key box.', { exact: true }),
  ).toBeVisible();
  await page.getByLabel('Drop-off notes (optional)').fill('Keys deposited, car locked.');
  await page.getByRole('button', { name: 'Report key drop', exact: true }).click();
  await expect(
    page.getByText('Confirm that the vehicle and keys have been deposited', { exact: true }),
  ).toBeVisible();
  await page.getByLabel('I have parked the vehicle and deposited the keys').check();
  await page.getByRole('button', { name: 'Report key drop', exact: true }).click();
  await page
    .locator('wa-dialog')
    .getByRole('button', { name: 'Report key drop', exact: true })
    .click();
  await expect(
    page.getByText('Drop-off reported · awaiting inspection', { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByText('Keys deposited, car locked.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Report key drop', exact: true })).toHaveCount(0);
  await noPageOverflow(page);
  await admin(page.request);
  await page.goto('/admin');
  await expect(
    page.getByText('Drop-off reported · awaiting inspection', { exact: false }),
  ).toBeVisible();
  await page.goto(`/admin/reservations/${reservation.id}`);
  await expect(page.getByText('Keys deposited, car locked.', { exact: true })).toBeVisible();
  const returnForm = page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Confirm return', exact: true }) });
  await returnForm.locator('input[name="odometerKm"]').fill('150');
  for (const item of await returnForm.locator('input[name^="inspection."]').all()) {
    await item.check();
  }
  await returnForm.getByRole('button', { name: 'Confirm return', exact: true }).click();
  await expect(page.getByText('COMPLETED', { exact: true })).toBeVisible();
  await expect(page.getByText('Reported key drop', { exact: true })).toBeVisible();
  await noPageOverflow(page);
});

test('Czech and English cover navigation, server errors, forms and expired OAuth requests', async ({
  page,
}) => {
  await page.goto('/account');
  await page.getByLabel('Language / Jazyk').selectOption('cs');
  await page.getByLabel('E-mail', { exact: true }).fill(`missing-${unique()}@example.test`);
  await page.getByLabel('Heslo', { exact: true }).fill('Incorrect-password-2026!');
  await page.getByRole('button', { name: 'Přihlásit se', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Nesprávný e-mail nebo heslo.');
  await page.getByLabel('Language / Jazyk').selectOption('en');
  await expect(page.getByRole('alert')).toContainText(/Invalid email or password/i);
  await page.getByLabel('Language / Jazyk').selectOption('cs');
  await expect(page.getByRole('alert')).toContainText('Nesprávný e-mail nebo heslo.');
  await admin(page.request);
  for (const path of [
    '/about',
    '/',
    '/admin',
    '/admin/branches',
    '/admin/reservations',
    '/admin/audit',
    '/admin/fleet',
    '/admin/calendar',
  ]) {
    await page.goto(path);
    await expect(page.locator('html')).toHaveAttribute('lang', 'cs');
    await expect(page.locator('wa-spinner')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Unexpected application error' })).toHaveCount(
      0,
    );
    await expect(page.getByRole('columnheader', { name: 'Actions', exact: true })).toHaveCount(0);
    await noPageOverflow(page);
  }
  await page.goto('/admin/fleet');
  for (const language of ['en', 'cs', 'en', 'cs']) {
    await page.getByLabel('Language / Jazyk').selectOption(language);
    await expect(page.locator('.leaflet-control-zoom')).toHaveCount(1);
    await expect(page.locator('.leaflet-control-zoom-in')).toHaveAttribute(
      'title',
      language === 'cs' ? 'Přiblížit' : 'Zoom in',
    );
  }
  await page.goto('/admin/branches');
  const add = page
    .locator('form')
    .filter({ has: page.locator('input[name="name"]') })
    .last();
  await add.locator('input[name="name"]').fill('Bilingual branch ' + unique());
  await add.getByLabel('Povolit odevzdání klíčů mimo otevírací dobu').check();
  await add.getByLabel('Pokyny k vrácení', { exact: true }).fill('');
  await add.getByRole('button', { name: 'Vytvořit pobočku', exact: true }).click();
  await expect(add).toContainText('Vyplňte pokyny k vrácení');
  await page.getByLabel('Language / Jazyk').selectOption('en');
  await expect(add).toContainText('Return instructions are required');
  await page.goto('/oauth/consent?ticket=expired&lang=cs');
  await expect(
    page.getByRole('heading', { name: 'Připojení se nezdařilo', exact: true }).first(),
  ).toBeVisible();
  await page.goto('/oauth/consent?ticket=expired&lang=en');
  await expect(
    page.getByRole('heading', { name: 'Connection failed', exact: true }).first(),
  ).toBeVisible();
  await noPageOverflow(page);
});

test('a mistaken refund can be voided and payment controls remain readable', async ({
  page,
}, info) => {
  const car = await vehicle(page.request);
  await customer(page.request);
  const reservation = await booking(page.request, car.id);
  await admin(page.request);
  await json(page.request, '/api/payments/card', {
    reservationId: reservation.id,
    amount: reservation.totalPrice,
  });
  await page.goto(`/admin/reservations/${reservation.id}`);
  const paid = page.locator('.payment-record').first();
  await paid.getByLabel('Refund amount', { exact: true }).fill('999999');
  await paid.getByRole('button', { name: 'Review refund', exact: true }).click();
  await expect(
    paid.getByText('Refund exceeds the remaining amount', { exact: true }),
  ).toBeVisible();
  expect(
    await paid.locator('label').evaluate((label) => {
      const input = label.querySelector('input');
      const error = label.querySelector('.field-error');
      return input && error
        ? error.getBoundingClientRect().top - input.getBoundingClientRect().bottom
        : -1;
    }),
  ).toBeGreaterThanOrEqual(7.5);
  await paid.getByLabel('Refund amount', { exact: true }).fill('100');
  await paid.getByRole('button', { name: 'Review refund', exact: true }).click();
  await page
    .locator('wa-dialog')
    .getByRole('button', { name: 'Keep as it is', exact: true })
    .click();
  expect(
    (await json(page.request, `/api/payments/reservations/${reservation.id}/statement`))
      .remainingAmount,
  ).toBe(0);
  await paid.getByRole('button', { name: 'Review refund', exact: true }).click();
  await page
    .locator('wa-dialog')
    .getByRole('button', { name: 'Confirm refund', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Void mistaken refund', exact: true }),
  ).toBeVisible();
  expect(
    (await json(page.request, `/api/payments/reservations/${reservation.id}/statement`))
      .remainingAmount,
  ).toBe(100);
  await page.getByRole('button', { name: 'Void mistaken refund', exact: true }).click();
  await page
    .locator('wa-dialog')
    .getByRole('button', { name: 'Keep as it is', exact: true })
    .click();
  expect(
    (await json(page.request, `/api/payments/reservations/${reservation.id}/statement`))
      .remainingAmount,
  ).toBe(100);
  await page.getByRole('button', { name: 'Void mistaken refund', exact: true }).click();
  await page
    .locator('wa-dialog')
    .getByRole('button', { name: 'Void mistaken refund', exact: true })
    .click();
  await expect(page.getByText('VOIDED', { exact: true })).toBeVisible();
  expect(
    (await json(page.request, `/api/payments/reservations/${reservation.id}/statement`))
      .remainingAmount,
  ).toBe(0);
  await expect(page.getByRole('button', { name: 'Pay by card', exact: false })).toHaveCount(0);
  await noPageOverflow(page);
  await expect(page.locator('.payment-record wa-scroller')).toHaveCount(0);
  expect(
    await page
      .locator('.spec-grid dd')
      .evaluateAll((nodes) => nodes.every((node) => node.scrollWidth <= node.clientWidth + 1)),
  ).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath('readable-billing.png'), fullPage: true });
  await page.goto('/admin/calendar');
  await expect(page.locator('.occupancy-table')).toHaveCSS('background-color', 'rgb(32, 33, 36)');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath('readable-calendar.png'), fullPage: true });
  await page.goto('/account');
  await expect(page.locator('wa-page')).toHaveClass(/content-workspace/);
  await page.goto('/about');
  await expect(page.locator('.content-workspace')).toHaveCount(0);
});
