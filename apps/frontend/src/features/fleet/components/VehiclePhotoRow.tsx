import { useState } from 'react';
import { useT } from '../../../shared/i18n/translate';
import type { VehicleImage } from '../api/fleet.api';

interface PhotoInput {
  readonly url: string;
  readonly description: string;
}
interface PhotoRowProps {
  readonly image: VehicleImage;
  readonly index: number;
  readonly images: readonly PhotoInput[];
  readonly isPending: boolean;
  readonly onSave: (images: readonly PhotoInput[]) => void;
  readonly onRemove: () => void;
}
export function VehiclePhotoRow({
  image,
  index,
  images,
  isPending,
  onSave,
  onRemove,
}: PhotoRowProps) {
  const tr = useT();
  const [description, setDescription] = useState(image.description);
  const move = (target: number) => {
    const next = [...images];
    const removed = next.splice(index, 1)[0];
    if (removed) {
      next.splice(target, 0, removed);
      onSave(next);
    }
  };
  return (
    <tr>
      <td>
        <div className="wa-cluster wa-gap-s">
          <span>{index + 1}</span>
          {index === 0 && (
            <wa-tag variant="brand" size="s">
              {tr('Main photo')}
            </wa-tag>
          )}
        </div>
      </td>
      <td>
        <img className="image-thumb" src={image.url} alt={image.description} loading="lazy" />
        <span className="image-url">{image.url}</span>
      </td>
      <td>
        <form
          noValidate
          className="wa-stack wa-gap-s"
          onSubmit={(event) => {
            event.preventDefault();
            onSave(
              images.map((photo, position) =>
                position === index ? { ...photo, description: description.trim() } : photo,
              ),
            );
          }}
        >
          <input
            aria-label={`${tr('Description')}: ${index + 1}`}
            value={description}
            maxLength={240}
            required
            onChange={(event) => setDescription(event.target.value)}
          />
          <button
            type="submit"
            className="wa-neutral wa-outlined wa-size-s"
            disabled={isPending || !description.trim() || description.trim() === image.description}
          >
            {tr('Save description')}
          </button>
        </form>
      </td>
      <td>
        <div className="wa-cluster wa-gap-xs">
          <button
            type="button"
            className="wa-neutral wa-outlined wa-size-s"
            aria-label={`${tr('Move up')}: ${image.description}`}
            disabled={isPending || index === 0}
            onClick={() => move(index - 1)}
          >
            <wa-icon name="chevron-up"></wa-icon>
          </button>
          <button
            type="button"
            className="wa-neutral wa-outlined wa-size-s"
            aria-label={`${tr('Move down')}: ${image.description}`}
            disabled={isPending || index === images.length - 1}
            onClick={() => move(index + 1)}
          >
            <wa-icon name="chevron-down"></wa-icon>
          </button>
          <button
            type="button"
            className="wa-neutral wa-outlined wa-size-s"
            disabled={isPending || index === 0}
            onClick={() => move(0)}
          >
            {tr('Make primary')}
          </button>
          <button
            type="button"
            className="wa-danger wa-outlined wa-size-s"
            disabled={isPending}
            onClick={onRemove}
          >
            {tr('Remove')}
          </button>
        </div>
      </td>
    </tr>
  );
}
