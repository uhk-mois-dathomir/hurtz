import type { ReservationStatus, VehicleStatus } from '../api/types';
import { useT } from '../i18n/translate';

type TagVariant = 'brand' | 'neutral' | 'success' | 'warning' | 'danger';

/** Vehicle and reservation states share one colour language across the whole UI. */
const STATUS_VARIANTS: Readonly<Record<VehicleStatus | ReservationStatus, TagVariant>> = {
  AVAILABLE: 'success',
  RENTED: 'brand',
  MAINTENANCE: 'warning',
  INACTIVE: 'neutral',
  CONFIRMED: 'brand',
  COMPLETED: 'success',
  CANCELLED: 'neutral',
  NO_SHOW: 'danger',
};

interface StatusTagProps {
  readonly status: VehicleStatus | ReservationStatus;
}

export function StatusTag({ status }: StatusTagProps) {
  const tr = useT();
  return (
    <wa-tag variant={STATUS_VARIANTS[status]} appearance="filled" size="s" pill>
      {tr(status)}
    </wa-tag>
  );
}
