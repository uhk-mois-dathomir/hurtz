import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';

import { getVehicle } from '../api/vehicles.api';

export function VehicleDetailPage() {
  const { vehicleId } = useParams();
  const vehicleQuery = useQuery({
    queryKey: ['vehicle', vehicleId],
    queryFn: () => getVehicle(vehicleId ?? ''),
    enabled: vehicleId !== undefined,
  });

  if (vehicleQuery.isLoading) return <div className="panel">Loading vehicle…</div>;
  if (vehicleQuery.isError) return <div className="error-panel">{vehicleQuery.error.message}</div>;
  if (vehicleQuery.data === undefined) return <div className="panel">Vehicle not found.</div>;

  const vehicle = vehicleQuery.data;

  return (
    <section className="detail-layout">
      <div className="vehicle-visual" aria-hidden="true">
        <span>{vehicle.category}</span>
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
            <dt>Transmission</dt>
            <dd>{vehicle.transmission}</dd>
          </div>
          <div>
            <dt>Fuel</dt>
            <dd>{vehicle.fuelType}</dd>
          </div>
          <div>
            <dt>Seats</dt>
            <dd>{vehicle.seats}</dd>
          </div>
          <div>
            <dt>Daily rate</dt>
            <dd>{vehicle.dailyRate.toLocaleString('cs-CZ')} Kč</dd>
          </div>
        </dl>
        <Link className="button button-primary" to={`/reserve/${vehicle.id}`}>
          Choose dates and reserve
        </Link>
      </div>
    </section>
  );
}
