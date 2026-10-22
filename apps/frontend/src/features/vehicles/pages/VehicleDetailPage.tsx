import { useT } from '../../../shared/i18n/translate';
import { currentLanguage } from '../../../shared/i18n/language-store';
import { ApiError } from '../../../shared/api/http';
import { formatMoney } from '../../../shared/utils/money';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';

import { getWeatherForecast } from '../../weather';
import { getVehicle, getBranchDetails } from '../api/vehicles.api';

function weatherLabel(code: number): string {
  if (code === 0) return 'Clear';
  if (code <= 3) return 'Cloudy';
  if (code === 45 || code === 48) return 'Fog';
  if (code >= 51 && code <= 67) return 'Rain';
  if (code >= 71 && code <= 77) return 'Snow';
  if (code >= 80 && code <= 82) return 'Showers';
  if (code >= 95) return 'Storm';
  return 'Mixed';
}

export function VehicleDetailPage() {
  const tr = useT();
  const { vehicleId } = useParams();
  const vehicleQuery = useQuery({
    queryKey: ['vehicle', vehicleId],
    queryFn: () => getVehicle(vehicleId ?? ''),
    enabled: vehicleId !== undefined,
  });

  const vehicle = vehicleQuery.data;
  const branchesQuery = useQuery({
    queryKey: ['branches'],
    queryFn: getBranchDetails,
    staleTime: 5 * 60_000,
  });
  const branch = branchesQuery.data?.find((item) => item.name === vehicle?.branchName);
  const hasLocation =
    branch?.latitude !== null &&
    branch?.latitude !== undefined &&
    branch.longitude !== null &&
    branch.longitude !== undefined;

  const weatherQuery = useQuery({
    queryKey: ['weather', branch?.latitude, branch?.longitude],
    queryFn: () => {
      if (
        branch?.latitude === null ||
        branch?.latitude === undefined ||
        branch.longitude === null ||
        branch.longitude === undefined
      ) {
        throw new Error('Vehicle location is not available');
      }
      return getWeatherForecast(branch.latitude, branch.longitude);
    },
    enabled: hasLocation,
    staleTime: 15 * 60_000,
    retry: false,
  });

  if (vehicleQuery.isLoading) {
    return <div className="panel">{tr('Loading vehicle…')}</div>;
  }
  if (vehicleQuery.isError) {
    return (
      <div className="error-panel">
        {vehicleQuery.error instanceof ApiError
          ? vehicleQuery.error.getLocalizedMessage()
          : vehicleQuery.error.message}
      </div>
    );
  }
  if (vehicle === undefined) {
    return <div className="panel">{tr('Vehicle not found.')}</div>;
  }

  return (
    <section className="detail-layout">
      <div className="vehicle-visual" aria-hidden="true">
        <span>{tr(vehicle.category)}</span>
        <strong>
          {vehicle.make}
          <br />
          {vehicle.model}
        </strong>
      </div>
      <div className="detail-card stack-md">
        <div>
          <p className="eyebrow">{vehicle.branchName}</p>
          <h1>
            {vehicle.make} {vehicle.model}
          </h1>
        </div>
        <dl className="spec-grid">
          <div>
            <dt>{tr('Transmission')}</dt>
            <dd>{tr(vehicle.transmission)}</dd>
          </div>
          <div>
            <dt>{tr('Fuel')}</dt>
            <dd>{tr(vehicle.fuelType)}</dd>
          </div>
          <div>
            <dt>{tr('Seats')}</dt>
            <dd>{vehicle.seats}</dd>
          </div>
          <div>
            <dt>{tr('Daily rate')}</dt>
            <dd>{formatMoney(vehicle.dailyRate, vehicle.currency)}</dd>
          </div>
        </dl>

        <div className="weather-card">
          <div>
            <p className="eyebrow">{tr('External service · Open-Meteo')}</p>
            <h2>{tr('Weather near the car')}</h2>
          </div>
          {!hasLocation && (
            <p className="muted">
              {tr('Add location coordinates to the pick-up branch to enable the forecast.')}
            </p>
          )}
          {weatherQuery.isLoading && <p className="muted">{tr('Loading forecast…')}</p>}
          {weatherQuery.isError && weatherQuery.data === undefined && (
            <p className="muted">{tr('Forecast is temporarily unavailable.')}</p>
          )}
          {weatherQuery.data !== undefined &&
            (weatherQuery.data.isStale || weatherQuery.isError) && (
              <p className="muted" role="status">
                {tr('Showing an older forecast because the weather provider is unavailable.')}
                {weatherQuery.data.fetchedAt !== undefined && (
                  <>
                    {' '}
                    {tr('Last updated:')}{' '}
                    {new Date(weatherQuery.data.fetchedAt).toLocaleString(
                      currentLanguage() === 'cs' ? 'cs-CZ' : 'en-GB',
                    )}
                    .
                  </>
                )}
              </p>
            )}
          {weatherQuery.data !== undefined && (
            <div className="weather-days">
              {weatherQuery.data.days.slice(0, 4).map((day) => (
                <div key={day.date}>
                  <strong>
                    {new Date(`${day.date}T12:00:00`).toLocaleDateString(
                      currentLanguage() === 'cs' ? 'cs-CZ' : 'en-GB',
                      {
                        weekday: 'short',
                      },
                    )}
                  </strong>
                  <span>{tr(weatherLabel(day.weatherCode))}</span>
                  <span>
                    {Math.round(day.temperatureMin)}–{Math.round(day.temperatureMax)} °C
                  </span>
                  <small>
                    {tr('rain')} {day.precipitationProbabilityMax ?? '—'}%
                  </small>
                </div>
              ))}
            </div>
          )}
        </div>

        <Link className="button button-primary" to={`/reserve/${vehicle.id}`}>
          {tr('Choose dates and reserve')}
        </Link>
      </div>
    </section>
  );
}
