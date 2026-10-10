import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, describe, it } from 'node:test';

import type { INestApplication } from '@nestjs/common';
import { z } from 'zod';

import { assertSafeE2eDatabase } from './test-database.guard';

const forecast = {
  daily: {
    time: ['2026-10-10'],
    weather_code: [0],
    temperature_2m_min: [5],
    temperature_2m_max: [15],
    precipitation_probability_max: [null],
  },
};
let hasProviderFailed = false;
let providerRequests = 0;
const provider = createServer((_request, response) => {
  providerRequests++;
  response.writeHead(hasProviderFailed ? 503 : 200, { 'content-type': 'application/json' });
  response.end(JSON.stringify(hasProviderFailed ? { error: 'Provider offline' } : forecast));
});
let app: INestApplication | undefined;
let baseUrl = '';
const keys = [
  'WEATHER_API_BASE_URL',
  'WEATHER_TIMEOUT_MS',
  'WEATHER_CACHE_TTL_SECONDS',
  'WEATHER_STALE_TTL_SECONDS',
] as const;
const original = new Map(keys.map((key) => [key, process.env[key]]));

describe('weather provider outage over HTTP', () => {
  before(async () => {
    assertSafeE2eDatabase();
    await new Promise<void>((resolve) => provider.listen(0, '127.0.0.1', resolve));
    const address = provider.address();
    assert.ok(address && typeof address !== 'string');
    process.env.WEATHER_API_BASE_URL = `http://127.0.0.1:${address.port}/forecast`;
    process.env.WEATHER_TIMEOUT_MS = '1000';
    process.env.WEATHER_CACHE_TTL_SECONDS = '1';
    process.env.WEATHER_STALE_TTL_SECONDS = '2';
    const { bootstrap } = await import('../../main');
    app = await bootstrap({ port: 0, host: '127.0.0.1' });
    baseUrl = await app.getUrl();
  });

  after(async () => {
    if (app !== undefined) await app.close();
    provider.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      provider.close((error) => (error ? reject(error) : resolve())),
    );
    for (const key of keys) {
      const value = original.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('serves marked stale data and keeps core endpoints healthy when fallback expires', async (t) => {
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const path = baseUrl + '/api/weather/forecast?latitude=50&longitude=15';
    const fresh = await fetch(path);
    assert.equal(fresh.status, 200);
    const schema = z.object({
      isStale: z.boolean(),
      fetchedAt: z.string(),
      days: z.array(z.unknown()),
    });
    const originalForecast = schema.parse(await fresh.json());
    assert.equal(originalForecast.isStale, false);
    hasProviderFailed = true;
    now += 1100;
    const stale = await fetch(path);
    assert.equal(stale.status, 200);
    const cached = schema.parse(await stale.json());
    assert.equal(cached.isStale, true);
    assert.equal(cached.fetchedAt, originalForecast.fetchedAt);
    assert.deepEqual(cached.days, originalForecast.days);
    now += 2000;
    const [weather, health, vehicles] = await Promise.all([
      fetch(path),
      fetch(baseUrl + '/api/health'),
      fetch(baseUrl + '/api/vehicles'),
    ]);
    assert.equal(weather.status, 503);
    assert.match(weather.headers.get('content-type') ?? '', /application\/problem\+json/);
    const problem = z
      .object({ status: z.literal(503), detail: z.string() })
      .parse(await weather.json());
    assert.equal(problem.detail, 'Weather forecast is temporarily unavailable');
    assert.equal(health.status, 200);
    assert.equal(vehicles.status, 200);
    await Promise.all([health.arrayBuffer(), vehicles.arrayBuffer()]);
    const uncached = await fetch(baseUrl + '/api/weather/forecast?latitude=51&longitude=16');
    assert.equal(uncached.status, 503);
    await uncached.arrayBuffer();
    assert.equal(providerRequests, 2);
  });
});
