import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { z } from 'zod';

// Independent expectations from hurtz_add_demo_vehicles_v2.sql.
const additions = [
  {
    slot: 35,
    name: 'Renault Clio 1.0 TCe',
    query: 'Clio 1.0 TCe',
    photos: [
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f0/2019_Renault_Clio_Iconic_TCE_1.0_Front.jpg/1280px-2019_Renault_Clio_Iconic_TCE_1.0_Front.jpg',
    ],
    author: 'Vauxford',
    dailyRate: 830,
  },
  {
    slot: 36,
    name: 'Nissan Leaf 40 kWh',
    query: 'Leaf 40 kWh',
    photos: [
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/9/91/2018_Nissan_Leaf_2.Zero_Front.jpg/1280px-2018_Nissan_Leaf_2.Zero_Front.jpg',
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/da/2018_Nissan_Leaf_2.Zero_Rear.jpg/1280px-2018_Nissan_Leaf_2.Zero_Rear.jpg',
    ],
    author: 'Vauxford',
    dailyRate: 1160,
  },
  {
    slot: 37,
    name: 'Dacia Duster 1.5 dCi',
    query: 'Duster 1.5 dCi',
    photos: [
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/dd/2017_Dacia_Duster_Ambiance_DCi_4X2_1.5_Front.jpg/1280px-2017_Dacia_Duster_Ambiance_DCi_4X2_1.5_Front.jpg',
    ],
    author: 'Vauxford',
    dailyRate: 1450,
  },
  {
    slot: 38,
    name: 'Mazda MX-5 2.0 Skyactiv-G',
    query: 'MX-5 2.0 Skyactiv-G',
    photos: [
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c3/Mazda_MX-5_2.0_Skyactiv_G-160_%282019%29_%2853334142004%29.jpg/1280px-Mazda_MX-5_2.0_Skyactiv_G-160_%282019%29_%2853334142004%29.jpg',
    ],
    author: 'Charles',
    dailyRate: 2560,
  },
  {
    slot: 39,
    name: 'Fiat 500 1.2 Rockstar',
    query: '500 1.2 Rockstar',
    photos: [
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/17/2019_FIAT_500_Rockstar_-_1242cc_1.2_%2869PS%29_Petrol_-_White_-_06-2024%2C_Front.jpg/1280px-2019_FIAT_500_Rockstar_-_1242cc_1.2_%2869PS%29_Petrol_-_White_-_06-2024%2C_Front.jpg',
    ],
    author: 'Harvey Bold',
    dailyRate: 830,
  },
  {
    slot: 40,
    name: 'Honda Jazz 1.5 e:HEV',
    query: 'Jazz 1.5 e:HEV',
    photos: [
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c1/2020_Honda_Jazz_SE_i-MMD_CVT_1.5_Front.jpg/1280px-2020_Honda_Jazz_SE_i-MMD_CVT_1.5_Front.jpg',
    ],
    author: 'Vauxford',
    dailyRate: 900,
  },
  {
    slot: 41,
    name: 'Suzuki Swift 1.2 SZ-L',
    query: 'Swift 1.2 SZ-L',
    photos: [
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/e/e5/2017_Suzuki_Swift_SZ-L_1.2_Front.jpg/1280px-2017_Suzuki_Swift_SZ-L_1.2_Front.jpg',
    ],
    author: 'Vauxford',
    dailyRate: 690,
  },
  {
    slot: 42,
    name: 'Tesla Model 3',
    query: 'Model 3',
    photos: [
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/5/5f/2024_Tesla_Model_3.jpg/1280px-2024_Tesla_Model_3.jpg',
    ],
    author: 'Lcaa9',
    dailyRate: 2560,
  },
  {
    slot: 43,
    name: 'Citroën Berlingo 1.6 BlueHDi Van',
    query: 'Citroën Berlingo 1.6 BlueHDi Van',
    photos: [
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/7/7f/2019_Citroen_Berlingo_1000_Enterprise_BlueHDi_1.6_Front.jpg/1280px-2019_Citroen_Berlingo_1000_Enterprise_BlueHDi_1.6_Front.jpg',
    ],
    author: 'Vauxford',
    dailyRate: 1990,
  },
  {
    slot: 44,
    name: 'Mercedes-Benz Sprinter 314 CDI Van',
    query: 'Sprinter 314 CDI Van',
    photos: [
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b1/2018_Mercedes-Benz_Sprinter_314_CDi_2.1_Front.jpg/1280px-2018_Mercedes-Benz_Sprinter_314_CDi_2.1_Front.jpg',
    ],
    author: 'Vauxford',
    dailyRate: 2200,
  },
  {
    slot: 45,
    name: 'Volkswagen Transporter T6.1 2.0 TDI Van',
    query: 'Transporter T6.1 2.0 TDI Van',
    photos: [
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/0/0e/2020_Volkswagen_Transporter_6.1_Highline_T28_TDi_2.0_Front.jpg/1280px-2020_Volkswagen_Transporter_6.1_Highline_T28_TDi_2.0_Front.jpg',
    ],
    author: 'Vauxford',
    dailyRate: 2130,
  },
  {
    slot: 46,
    name: 'Ford Transit Custom 2.0 EcoBlue Van',
    query: 'Transit Custom 2.0 EcoBlue Van',
    photos: [
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d5/Ford_Transit_Custom_2.0_TDCi_%282020%29_%2852097236339%29.jpg/1280px-Ford_Transit_Custom_2.0_TDCi_%282020%29_%2852097236339%29.jpg',
    ],
    author: 'Charles',
    dailyRate: 2200,
  },
] as const;
const idFor = (slot: number) => `c1b88374-398a-4d98-afe2-${String(slot).padStart(12, '0')}`;
const dates = () => {
  const start = new Date();
  start.setUTCDate(start.getUTCDate() + 20);
  start.setUTCHours(9, 0, 0, 0); // Within both demo branches’ opening hours, including weekends.
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 2);
  return { startAt: start.toISOString(), endAt: end.toISOString() };
};

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => localStorage.setItem('hurtz-language', 'en'));
});

for (const vehicle of additions) {
  test(`expanded fleet shows ${vehicle.name} with its exact credited photos`, async ({ page }) => {
    const term = dates();
    await page.goto('/?' + new URLSearchParams({ ...term, query: vehicle.query }));
    const card = page.locator('.vehicle-card').filter({ hasText: vehicle.name });
    await expect(card).toHaveCount(1);
    await expect(card.getByRole('link', { name: 'Details', exact: true })).toHaveAttribute(
      'href',
      new RegExp(`/vehicles/${idFor(vehicle.slot)}`),
    );
    // Gallery checks omit rental dates so they do not consume the public quote budget.
    await page.goto(`/vehicles/${idFor(vehicle.slot)}`);
    await expect(
      page.getByRole('heading', { level: 1, name: vehicle.name, exact: true }),
    ).toBeVisible();
    const gallery = page.locator('.vehicle-gallery');
    await expect(gallery.locator('figure')).toHaveCount(vehicle.photos.length);
    for (const [position, url] of vehicle.photos.entries()) {
      if (position > 0)
        await gallery.getByRole('button', { name: 'Next slide', exact: true }).click();
      const figure = gallery.locator('figure').nth(position);
      const photo = figure.locator('img');
      await expect(photo).toHaveAttribute('src', url);
      await expect(photo).toHaveAttribute('referrerpolicy', 'no-referrer');
      await photo.scrollIntoViewIfNeeded();
      await expect
        .poll(
          () =>
            photo.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0),
          { timeout: 20_000 },
        )
        .toBe(true);
      await expect(figure.locator('figcaption')).toContainText(vehicle.author);
      await expect(figure.locator('figcaption')).toContainText(
        'https://creativecommons.org/licenses/',
      );
    }
  });
}

test('Citroën is searchable with and without diacritics', async ({ page }) => {
  for (const query of ['Citroën', 'Citroen', 'CITROËN', 'Citroe\u0308n']) {
    await page.goto('/?' + new URLSearchParams({ ...dates(), query }));
    await expect(page.locator('.vehicle-card').filter({ hasText: 'Citroën Berlingo' })).toHaveCount(
      1,
    );
  }
});

test('expanded cars and all four cargo vans can be reserved through the customer UI', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const password = 'Hurtz-ui-tests-2026!';
  const registered = await page.request.post('/api/auth/register', {
    data: {
      fullName: 'Expansion UI Driver',
      email: `expansion-${randomUUID()}@example.test`,
      password,
    },
  });
  expect(registered.ok(), await registered.text()).toBeTruthy();
  const profile = await page.request.patch('/api/customers/me', {
    data: {
      phone: '+420 777 123 456',
      dateOfBirth: '1990-01-01',
      driverLicenseNumber: 'EXP12345',
      driverLicenseValidUntil: '2035-12-31',
      driverLicenseCategories: ['B'],
    },
  });
  expect(profile.ok(), await profile.text()).toBeTruthy();
  for (const slot of [35, 43, 44, 45, 46]) {
    const vehicle = additions.find((item) => item.slot === slot)!;
    await page.goto(`/reserve/${idFor(slot)}?${new URLSearchParams(dates())}`);
    await page.getByRole('button', { name: 'Show price', exact: true }).click();
    await expect(page.getByRole('button', { name: /^Confirm for/ })).toBeEnabled();
    const createdResponse = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/reservations') && response.request().method() === 'POST',
    );
    await page.getByRole('button', { name: /^Confirm for/ }).click();
    const response = await createdResponse;
    expect(response.ok(), await response.text()).toBeTruthy();
    const reservation = z
      .object({
        id: z.uuid(),
        vehicle: z.object({ id: z.uuid() }),
        dailyRateSnapshot: z.number(),
        totalPrice: z.number(),
      })
      .parse(await response.json());
    expect(reservation.vehicle.id).toBe(idFor(slot));
    expect(reservation.dailyRateSnapshot).toBe(vehicle.dailyRate);
    expect(reservation.totalPrice).toBe(vehicle.dailyRate * 2);
    await expect(page.getByRole('link', { name: 'Pay later' })).toBeVisible();
    const cancelled = await page.request.patch(`/api/reservations/${reservation.id}/cancel`, {
      data: {},
    });
    expect(cancelled.ok(), await cancelled.text()).toBeTruthy();
  }
});
