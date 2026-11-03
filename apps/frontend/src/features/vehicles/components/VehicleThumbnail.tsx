import { useState } from 'react';

import type { VehicleThumbnail as VehicleThumbnailData } from '../../../shared/api/types';

/**
 * Catalog cards reuse the stored photo and let CSS scale it down: Wikimedia Commons only
 * serves a fixed set of renditions per file, so a narrower width cannot be derived from the
 * URL. Lazy loading keeps the result page to the cards the visitor actually scrolls to.
 */
export function VehicleThumbnail({ thumbnail }: { readonly thumbnail: VehicleThumbnailData }) {
  const [hasFailed, setHasFailed] = useState(false);
  if (thumbnail === null || hasFailed) {
    return (
      <div className="vehicle-photo wa-frame:landscape" aria-hidden="true">
        <wa-icon name="car-side"></wa-icon>
      </div>
    );
  }
  return (
    <img
      className="vehicle-photo"
      src={thumbnail.url}
      alt={thumbnail.description}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setHasFailed(true)}
    />
  );
}
