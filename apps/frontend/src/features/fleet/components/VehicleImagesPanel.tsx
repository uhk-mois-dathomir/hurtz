import { VehiclePhotoRow } from './VehiclePhotoRow';
import type { FleetVehicleModel } from '../hooks/useFleetVehicle';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { MAX_IMAGES } from '../hooks/useFleetVehicle';

export function VehicleImagesPanel({ model }: { readonly model: FleetVehicleModel }) {
  const {
    tr,
    imagesQuery,
    images,
    imageUrl,
    setImageUrl,
    imageDescription,
    setImageDescription,
    imagesMutation,
    setActionError,
    setImageIndexToRemove,
  } = model;
  return (
    <wa-tab-panel name="photos">
      <div className="wa-stack wa-gap-m">
        <QueryPanel
          isPending={imagesQuery.isPending}
          error={imagesQuery.error}
          loadingLabel={tr('Loading photos…')}
        >
          {images.length === 0 ? (
            <p className="muted">{tr('No photos yet.')}</p>
          ) : (
            <wa-scroller>
              <table className="data-table wa-zebra-rows wa-hover-rows wa-tabular-nums">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>{tr('Photo')}</th>
                    <th>{tr('Description')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {images.map((image, index) => (
                    <VehiclePhotoRow
                      key={image.id}
                      image={image}
                      index={index}
                      images={images}
                      isPending={imagesMutation.isPending}
                      onSave={(next) => {
                        setActionError(null);
                        imagesMutation.mutate(next);
                      }}
                      onRemove={() => {
                        setActionError(null);
                        setImageIndexToRemove(index);
                      }}
                    />
                  ))}
                </tbody>
              </table>
            </wa-scroller>
          )}
        </QueryPanel>

        <div className="wa-stack wa-gap-m">
          <h3>{tr('Add a photo')}</h3>
          <div className="form-grid">
            <label>
              {tr('Image URL')}
              <input
                maxLength={2048}
                placeholder="https://…"
                value={imageUrl}
                onChange={(event) => setImageUrl(event.target.value)}
              />
            </label>
            <label>
              {tr('Description')}
              <input
                maxLength={240}
                value={imageDescription}
                onChange={(event) => setImageDescription(event.target.value)}
              />
            </label>
          </div>
          <button
            className="wa-brand wa-accent"
            type="button"
            disabled={
              imagesMutation.isPending ||
              imageUrl.trim() === '' ||
              imageDescription.trim() === '' ||
              images.length >= MAX_IMAGES
            }
            onClick={() => {
              setActionError(null);
              imagesMutation.mutate([
                ...images.map(({ url, description }) => ({ url, description })),
                { url: imageUrl.trim(), description: imageDescription.trim() },
              ]);
            }}
          >
            <wa-icon name="plus"></wa-icon>
            <span>{tr(imagesMutation.isPending ? 'Saving…' : 'Add photo')}</span>
          </button>
          {images.length >= MAX_IMAGES && (
            <p className="muted">
              {tr('The gallery is limited to')} {MAX_IMAGES} {tr('photos.')}
            </p>
          )}
        </div>
      </div>
    </wa-tab-panel>
  );
}
