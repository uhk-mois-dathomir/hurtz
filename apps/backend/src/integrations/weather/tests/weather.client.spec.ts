import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { describe, it } from 'node:test';

import { BadGatewayException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { WeatherClient } from '../clients/weather.client';

const payload = {
  daily: {
    time: ['2026-10-10'],
    weather_code: [0],
    temperature_2m_min: [5],
    temperature_2m_max: [15],
    precipitation_probability_max: [null],
  },
};

function createClient(url = 'https://weather.example/forecast', timeout = 5000) {
  return new WeatherClient(
    new ConfigService({ WEATHER_API_BASE_URL: url, WEATHER_TIMEOUT_MS: timeout }),
  );
}

describe('weather provider boundary', () => {
  it('validates and maps a successful forecast', async (t) => {
    t.mock.method(globalThis, 'fetch', async (...args: Parameters<typeof fetch>) => {
      const input = args[0];
      const url =
        input instanceof URL ? input : new URL(typeof input === 'string' ? input : input.url);
      assert.equal(url.searchParams.get('latitude'), '50');
      assert.equal(url.searchParams.get('longitude'), '15');
      assert.equal(url.searchParams.get('forecast_days'), '5');
      return Response.json(payload);
    });
    assert.deepEqual(await createClient().getForecast(50, 15), {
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
    });
  });

  it('translates connection failures into controlled unavailability', async (t) => {
    t.mock.method(globalThis, 'fetch', async () => {
      throw new TypeError('Connection refused');
    });
    await assert.rejects(() => createClient().getForecast(50, 15), ServiceUnavailableException);
  });

  it('handles provider errors and malformed JSON without leaking a generic 500', async (t) => {
    const mocked = t.mock.method(
      globalThis,
      'fetch',
      async () => new Response('', { status: 503 }),
    );
    await assert.rejects(() => createClient().getForecast(50, 15), BadGatewayException);
    mocked.mock.mockImplementation(async () => new Response('invalid JSON'));
    await assert.rejects(() => createClient().getForecast(50, 15), BadGatewayException);
  });

  it('rejects empty, misaligned and invalid provider data', async (t) => {
    const mocked = t.mock.method(globalThis, 'fetch', async () =>
      Response.json({
        daily: {
          ...payload.daily,
          time: [],
        },
      }),
    );
    await assert.rejects(() => createClient().getForecast(50, 15), BadGatewayException);
    mocked.mock.mockImplementation(async () =>
      Response.json({
        daily: {
          ...payload.daily,
          weather_code: [0, 1],
        },
      }),
    );
    await assert.rejects(() => createClient().getForecast(50, 15), BadGatewayException);
    mocked.mock.mockImplementation(async () =>
      Response.json({
        daily: {
          ...payload.daily,
          precipitation_probability_max: [150],
        },
      }),
    );
    await assert.rejects(() => createClient().getForecast(50, 15), BadGatewayException);
  });

  it('bounds waiting for headers and a stalled response body', async () => {
    const server = createServer((request, response) => {
      if (request.url?.startsWith('/body')) {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.write('{"daily":');
      }
      // Both routes deliberately remain unfinished until the client aborts.
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const base = `http://127.0.0.1:${address.port}`;
    try {
      await assert.rejects(
        () => createClient(base + '/headers', 50).getForecast(50, 15),
        ServiceUnavailableException,
      );
      await assert.rejects(
        () => createClient(base + '/body', 50).getForecast(50, 15),
        ServiceUnavailableException,
      );
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
});
