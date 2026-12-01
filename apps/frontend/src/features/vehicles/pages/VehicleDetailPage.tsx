import { ErrorPanel } from '../../../shared/components/ErrorPanel';
import { queryKeys } from '../../../shared/api/query-keys';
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
import { RentalTermSummary } from '../components/RentalTermSummary';
import { BranchOpeningHours } from '../../../shared/components/BranchOpeningHours';
import { localizeBranchInstructions } from '../../../shared/i18n/branch-instructions';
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

function readDate(value: string | null): string | undefined {
  return value !== null && Number.isFinite(Date.parse(value)) ? value : undefined;
}

const RENTAL_CONDITIONS = [
  'A driving licence with category B, valid for the whole rental',
  'Minimum driver age 18',
  'An identity document; staff check both documents at pick-up',
  'Pick-up during branch opening hours, at most 12 hours before the booked start',
  'Return the car to the agreed branch by the booked return time',
] as const;

export function VehicleDetailPage() {
  const tr = useT();
  const { vehicleId } = useParams();
  const [params] = useSearchParams();
  const termStart = readDate(params.get('startAt'));
  const termEnd = readDate(params.get('endAt'));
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
    return <ErrorPanel error={vehicleQuery.error} />;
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
                  <dt>{tr('Category')}</dt>
                  <dd>{tr(vehicle.category)}</dd>
                </div>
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
              {termStart !== undefined && termEnd !== undefined ? (
                <RentalTermSummary vehicleId={vehicle.id} startAt={termStart} endAt={termEnd} />
              ) : (
                <p className="muted">
                  {tr('Choose dates in the search to see availability and the total price.')}
                </p>
              )}
              <Link
                className="wa-button wa-brand wa-accent wa-size-l"
                to={`/reserve/${vehicle.id}?${params}`}
              >
                <wa-icon name="calendar-check"></wa-icon>
                <span>{tr('Choose dates and reserve')}</span>
              </Link>
            </div>
          </wa-card>

          {branch !== undefined && (
            <wa-card>
              <h2 slot="header">{tr('Pick-up branch')}</h2>
              <div className="wa-stack wa-gap-m">
                <div>
                  <strong>{branch.name}</strong>
                  {branch.address !== null && <p className="muted">{branch.address}</p>}
                </div>
                <BranchOpeningHours openingHours={branch.openingHours} />
                {branch.afterHoursReturnInstructions !== null ? (
                  <wa-callout variant="neutral" size="s">
                    <wa-icon slot="icon" name="moon"></wa-icon>
                    <div className="wa-stack wa-gap-2xs">
                      <strong>{tr('After-hours return possible')}</strong>
                      <span className="muted">
                        {localizeBranchInstructions(branch.afterHoursReturnInstructions)}
                      </span>
                    </div>
                  </wa-callout>
                ) : (
                  <p className="muted">
                    {tr('This branch accepts returns only during opening hours.')}
                  </p>
                )}
              </div>
            </wa-card>
          )}

          <wa-card>
            <h2 slot="header">{tr('Rental conditions')}</h2>
            <ul className="check-list">
              {RENTAL_CONDITIONS.map((condition) => (
                <li key={condition} className="check-ok">
                  <wa-icon name="circle-check"></wa-icon>
                  <span>{tr(condition)}</span>
                </li>
              ))}
            </ul>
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
