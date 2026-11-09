import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { BadGatewayException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';

import { WeatherClient } from '../clients/weather.client';
import type { WeatherForecastResponseDto } from '../dto/weather-forecast-response.dto';
import { WeatherService } from '../services/weather.service';

const forecast: WeatherForecastResponseDto = {
  source: 'Open-Meteo',
  days: [
    {
      date: '2026-10-10',
      weatherCode: 0,
      temperatureMin: 5,
      temperatureMax: 15,
      precipitationProbabilityMax: null,
    },
  ],
};

async function createService(getForecast: WeatherClient['getForecast']) {
  const module = await Test.createTestingModule({
    providers: [
      WeatherService,
      { provide: WeatherClient, useValue: { getForecast } },
      {
        provide: ConfigService,
        useValue: new ConfigService({
          WEATHER_CACHE_TTL_SECONDS: 1,
          WEATHER_STALE_TTL_SECONDS: 2,
        }),
      },
    ],
  }).compile();
  return module.get(WeatherService);
}

describe('weather outage resilience', () => {
  it('uses fresh cache without another provider request', async () => {
    let calls = 0;
    const service = await createService(async () => {
      calls++;
      return forecast;
    });
    const first = await service.getForecast(50, 15);
    const second = await service.getForecast(50, 15);
    assert.equal(calls, 1);
    assert.deepEqual(first, second);
    assert.equal(second.isStale, false);
    assert.ok(second.fetchedAt);
  });

  it('returns marked stale data on outage, then recovers after the retry delay', async (t) => {
    let now = 1_000_000;
    t.mock.method(Date, 'now', () => now);
    let calls = 0;
    const service = await createService(async () => {
      calls++;
      if (calls === 2) throw new BadGatewayException();
      return forecast;
    });
    const original = await service.getForecast(50, 15);
    now += 1100;
    const stale = await service.getForecast(50, 15);
    assert.equal(stale.isStale, true);
    assert.equal(stale.fetchedAt, original.fetchedAt);
    assert.deepEqual(stale.days, original.days);
    assert.equal((await service.getForecast(50, 15)).isStale, true);
    assert.equal(calls, 2);
    now += 30_001;
    assert.equal((await service.getForecast(50, 15)).isStale, false);
    assert.equal(calls, 3);
  });

  it('returns controlled unavailability without cache and suppresses repeated provider calls', async (t) => {
    let now = 1_000_000;
    t.mock.method(Date, 'now', () => now);
    let calls = 0;
    const service = await createService(async () => {
      calls++;
      throw new ServiceUnavailableException();
    });
    await assert.rejects(() => service.getForecast(50, 15), ServiceUnavailableException);
    await assert.rejects(() => service.getForecast(51, 16), ServiceUnavailableException);
    assert.equal(calls, 1);
    now += 30_001;
    await assert.rejects(() => service.getForecast(50, 15), ServiceUnavailableException);
    assert.equal(calls, 2);
  });

  it('never serves cache past its maximum stale age', async (t) => {
    let now = 1_000_000;
    t.mock.method(Date, 'now', () => now);
    let hasFailed = false;
    const service = await createService(async () => {
      if (hasFailed) throw new ServiceUnavailableException();
      return forecast;
    });
    await service.getForecast(50, 15);
    now += 3000;
    hasFailed = true;
    await assert.rejects(() => service.getForecast(50, 15), ServiceUnavailableException);
  });

  it('shares one provider call between simultaneous requests', async () => {
    let release = () => {};
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    const service = await createService(async () => {
      calls++;
      await pending;
      return forecast;
    });
    const first = service.getForecast(50, 15);
    const second = service.getForecast(50, 15);
    release();
    const results = await Promise.all([first, second]);
    assert.equal(calls, 1);
    assert.deepEqual(results[0], results[1]);
  });

  it('evicts the least recently used forecast when the cache reaches capacity', async (t) => {
    t.mock.method(Date, 'now', () => 1_000_000);
    const requests: number[] = [];
    const service = await createService(async (latitude) => {
      requests.push(latitude);
      return forecast;
    });
    for (let index = 0; index < 100; index++) {
      await service.getForecast(50 + index / 1000, 15);
    }
    await service.getForecast(50, 15);
    await service.getForecast(51, 15);
    await service.getForecast(50, 15);
    await service.getForecast(50.001, 15);

    assert.equal(requests.length, 102);
    assert.deepEqual(requests.slice(-2), [51, 50.001]);
  });

  it('shares a failed refresh and never extends the maximum stale age during cooldown', async (t) => {
    let now = 1_000_000;
    t.mock.method(Date, 'now', () => now);
    let calls = 0;
    const service = await createService(async () => {
      calls++;
      if (calls > 1) throw new BadGatewayException();
      return forecast;
    });
    const original = await service.getForecast(50, 15);
    now += 1100;
    const results = await Promise.all([service.getForecast(50, 15), service.getForecast(50, 15)]);
    assert.equal(calls, 2);
    for (const result of results) {
      assert.equal(result.isStale, true);
      assert.equal(result.fetchedAt, original.fetchedAt);
    }
    now += 1000;
    assert.equal((await service.getForecast(50, 15)).isStale, true);
    now += 1000;
    await assert.rejects(() => service.getForecast(50, 15), ServiceUnavailableException);
    assert.equal(calls, 2);
  });

  it('shares and caches a refresh even when the previous forecast expires while waiting', async (t) => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 });
    let release = () => {};
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    const service = await createService(async () => {
      if (++calls > 1) await pending;
      return forecast;
    });
    await service.getForecast(50, 15);
    t.mock.timers.tick(1100);
    const refresh = service.getForecast(50, 15);
    t.mock.timers.tick(2000);
    const simultaneous = service.getForecast(50, 15);
    release();
    const [result, shared] = await Promise.all([refresh, simultaneous]);
    assert.equal(result.isStale, false);
    assert.equal(result.fetchedAt, new Date(Date.now()).toISOString());
    assert.deepEqual(shared, result);
    assert.deepEqual(await service.getForecast(50, 15), result);
    assert.equal(calls, 2);
  });

  it('does not evict cached fallbacks for uncached locations during provider cooldown', async (t) => {
    let now = 1_000_000;
    t.mock.method(Date, 'now', () => now);
    let calls = 0;
    const service = await createService(async () => {
      if (++calls > 100) throw new ServiceUnavailableException();
      return forecast;
    });
    for (let index = 0; index < 100; index++) {
      await service.getForecast(50 + index / 1000, 15);
    }
    now += 1100;
    assert.equal((await service.getForecast(50.099, 15)).isStale, true);
    await assert.rejects(() => service.getForecast(51, 15), ServiceUnavailableException);
    assert.equal((await service.getForecast(50, 15)).isStale, true);
    assert.equal(calls, 101);
  });

  it('keeps sharing an in-flight forecast when another location opens provider cooldown', async () => {
    let release = () => {};
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    const service = await createService(async (latitude) => {
      calls++;
      if (latitude === 51) throw new ServiceUnavailableException();
      await pending;
      return forecast;
    });
    const first = service.getForecast(50, 15);
    await assert.rejects(() => service.getForecast(51, 15), ServiceUnavailableException);
    const second = service.getForecast(50, 15);
    release();
    const [original, shared] = await Promise.all([first, second]);
    assert.deepEqual(shared, original);
    assert.equal(shared.isStale, false);
    assert.equal(calls, 2);
  });

  it('does not hide unrelated programming errors behind stale data', async (t) => {
    let now = 1_000_000;
    t.mock.method(Date, 'now', () => now);
    let hasFailed = false;
    const failure = new Error('Unexpected local failure');
    const service = await createService(async () => {
      if (hasFailed) throw failure;
      return forecast;
    });
    await service.getForecast(50, 15);
    now += 1100;
    hasFailed = true;
    await assert.rejects(
      () => service.getForecast(50, 15),
      (error) => error === failure,
    );
  });
});
