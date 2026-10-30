import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { useT } from '../../../shared/i18n/translate';
import { getPublicVehicleImages } from '../api/vehicles.api';

function VehiclePhoto({
  url,
  description,
}: {
  readonly url: string;
  readonly description: string;
}) {
  const tr = useT();
  const [hasFailed, setHasFailed] = useState(false);
  return hasFailed ? (
    <p className="muted">
      {tr('Photo unavailable.')} {description}
    </p>
  ) : (
    <img
      src={url}
      alt={description}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setHasFailed(true)}
    />
  );
}

export function VehicleGallery({ vehicleId }: { readonly vehicleId: string }) {
  const tr = useT();
  const imagesQuery = useQuery({
    queryKey: ['public-vehicle-images', vehicleId],
    queryFn: () => getPublicVehicleImages(vehicleId),
  });
  return (
    <section className="vehicle-gallery stack-md" aria-label={tr('Vehicle photos')}>
      {imagesQuery.isPending && <p role="status">{tr('Loading photos…')}</p>}
      {imagesQuery.isError && <p role="status">{tr('Photos are temporarily unavailable.')}</p>}
      {imagesQuery.data?.length === 0 && <p className="muted">{tr('No photos available.')}</p>}
      {imagesQuery.data?.map((image) => (
        <figure key={image.id}>
          <VehiclePhoto key={image.url} url={image.url} description={image.description} />
          <figcaption>{image.description}</figcaption>
        </figure>
      ))}
    </section>
  );
}
