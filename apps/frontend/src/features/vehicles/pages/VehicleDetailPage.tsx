import { queryKeys } from '../../../shared/api/query-keys';
import { ApiError } from '../../../shared/api/http';
import { LoadingPanel } from '../../../shared/components/QueryPanel';
import { useT } from '../../../shared/i18n/translate';
import { formatDateTime, formatWeekday } from '../../../shared/utils/date';
import { EMPTY_VALUE } from '../../../shared/utils/format';
import { formatMoney } from '../../../shared/utils/money';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router-dom';

import { getWeatherForecast } from '../../weather';
import { getVehicle, getBranchDetails } from '../api/vehicles.api';
import { VehicleGallery } from '../components/VehicleGallery';
import { BackLink } from '../../../shared/components/BackLink';

interface WeatherAppearance {
  readonly label: string;
  readonly icon: string;
}

/** WMO weather interpretation codes, as documented by Open-Meteo. */
function weatherAppearance(code: number): WeatherAppearance {
  if (code === 0) return { label: 'Clear', icon: 'sun' };
  if (code <= 3) return { label: 'Cloudy', icon: 'cloud-sun' };
  if (code === 45 || code === 48) return { label: 'Fog', icon: 'smog' };
  if (code >= 51 && code <= 67) return { label: 'Rain', icon: 'cloud-rain' };
  if (code >= 71 && code <= 77) return { label: 'Snow', icon: 'snowflake' };
  if (code >= 80 && code <= 82) return { label: 'Showers', icon: 'cloud-showers-heavy' };
  if (code >= 95) return { label: 'Storm', icon: 'cloud-bolt' };
  return { label: 'Mixed', icon: 'cloud' };
}

/** Four days fit the forecast strip without it turning into a second page. */
const FORECAST_DAYS = 4;

export function VehicleDetailPage() {
  const tr = useT();
  const { vehicleId } = useParams();
  const [params] = useSearchParams();
  const vehicleQuery = useQuery({
    queryKey: [queryKeys.vehicle, vehicleId],
    queryFn: () => getVehicle(vehicleId ?? ''),
    enabled: vehicleId !== undefined,
  });

  const vehicle = vehicleQuery.data;
  const branchesQuery = useQuery({
    queryKey: [queryKeys.branches],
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
    queryKey: [queryKeys.weather, branch?.latitude, branch?.longitude],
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

  if (vehicleQuery.isLoading) return <LoadingPanel label={tr('Loading vehicle…')} />;
  if (vehicleQuery.isError) {
    return (
      <wa-callout variant="danger" role="alert">
        <wa-icon slot="icon" name="circle-exclamation"></wa-icon>
        {vehicleQuery.error instanceof ApiError
          ? vehicleQuery.error.getLocalizedMessage()
          : vehicleQuery.error.message}
      </wa-callout>
    );
  }
  if (vehicle === undefined) {
    return (
      <wa-callout variant="neutral">
        <wa-icon slot="icon" name="circle-question"></wa-icon>
        {tr('Vehicle not found.')}
      </wa-callout>
    );
  }

  return (
    <div className="wa-stack wa-gap-m">
      <BackLink to={`/?${params}`} label="Back to car search" />
      <section className="detail-layout">
        <VehicleGallery key={vehicle.id} vehicleId={vehicle.id} />
        <div className="wa-stack wa-gap-l">
          <wa-card>
            <div className="wa-stack wa-gap-m">
              <div>
                <h1>
                  {vehicle.make} {vehicle.model}
                </h1>
                <p className="muted wa-cluster wa-gap-2xs">
                  <wa-icon name="location-dot"></wa-icon>
                  {vehicle.branchName}
                </p>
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
              </dl>
              <p className="price">
                <strong className="price-large">
                  {formatMoney(vehicle.dailyRate, vehicle.currency)}
                </strong>
                <span className="muted">{tr('/ day')}</span>
              </p>
              <Link
                className="wa-button wa-brand wa-accent wa-size-l"
                to={`/reserve/${vehicle.id}?${params}`}
              >
                <wa-icon name="calendar-check"></wa-icon>
                <span>{tr('Choose dates and reserve')}</span>
              </Link>
            </div>
          </wa-card>

          <wa-card>
            <div slot="header" className="wa-split">
              <h2>{tr('Weather near the car')}</h2>
              <small className="muted">{tr('Source: Open-Meteo')}</small>
            </div>
            <div className="wa-stack wa-gap-s">
              {!hasLocation && (
                <p className="muted">
                  {tr('Add location coordinates to the pick-up branch to enable the forecast.')}
                </p>
              )}
              {weatherQuery.isLoading && <LoadingPanel label={tr('Loading forecast…')} />}
              {weatherQuery.isError && weatherQuery.data === undefined && (
                <p className="muted">{tr('Forecast is temporarily unavailable.')}</p>
              )}
              {weatherQuery.data !== undefined &&
                (weatherQuery.data.isStale || weatherQuery.isError) && (
                  <wa-callout variant="warning" size="s" role="status">
                    <wa-icon slot="icon" name="triangle-exclamation"></wa-icon>
                    {tr('Showing an older forecast because the weather provider is unavailable.')}
                    {weatherQuery.data.fetchedAt !== undefined && (
                      <>
                        {' '}
                        {tr('Last updated:')} {formatDateTime(weatherQuery.data.fetchedAt)}
                      </>
                    )}
                  </wa-callout>
                )}
              {weatherQuery.data !== undefined && (
                <div className="weather-days">
                  {weatherQuery.data.days.slice(0, FORECAST_DAYS).map((day) => {
                    const appearance = weatherAppearance(day.weatherCode);
                    return (
                      <div key={day.date} className="wa-stack wa-gap-3xs">
                        <strong>{formatWeekday(day.date)}</strong>
                        <span className="wa-cluster wa-gap-2xs">
                          <wa-icon name={appearance.icon} label={tr(appearance.label)}></wa-icon>
                          {tr(appearance.label)}
                        </span>
                        <span className="muted">
                          {Math.round(day.temperatureMin)}–{Math.round(day.temperatureMax)} °C
                        </span>
                        <small className="muted">
                          {tr('rain')} {day.precipitationProbabilityMax ?? EMPTY_VALUE}%
                        </small>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </wa-card>
        </div>
      </section>
    </div>
  );
}
