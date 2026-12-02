import { queryKeys } from '../../../shared/api/query-keys';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { LoadingPanel } from '../../../shared/components/QueryPanel';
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
      className="gallery-image"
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
    queryKey: [queryKeys.publicVehicleImages, vehicleId],
    queryFn: () => getPublicVehicleImages(vehicleId),
  });
  const images = imagesQuery.data;

  return (
    <section className="vehicle-gallery" aria-label={tr('Vehicle photos')}>
      {imagesQuery.isPending && <LoadingPanel label={tr('Loading photos…')} />}
      {imagesQuery.isError && <p role="status">{tr('Photos are temporarily unavailable.')}</p>}
      {images?.length === 0 && <p className="muted">{tr('No photos available.')}</p>}
      {images !== undefined && images.length > 0 && (
        <wa-carousel navigation pagination mouse-dragging>
          {images.map((image) => (
            <wa-carousel-item key={image.id}>
              <figure>
                <VehiclePhoto url={image.url} description={image.description} />
                <figcaption className="muted">{image.description}</figcaption>
              </figure>
            </wa-carousel-item>
          ))}
        </wa-carousel>
      )}
    </section>
  );
}
