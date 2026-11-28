import { currentLanguage } from '../../../shared/i18n/language-store';
import { translateText } from '../../../shared/i18n/translate';
import { formatNumber } from '../../../shared/utils/money';
import type { FleetVehicle } from '../../../shared/api/types';

export function createFleetTooltip(
  vehicle: Pick<FleetVehicle, 'make' | 'model' | 'odometerKm' | 'status'>,
): HTMLElement {
  const tooltip = document.createElement('div');
  const title = document.createElement('div');
  title.textContent = `${vehicle.make} ${vehicle.model}`;
  const details = document.createElement('div');
  details.textContent = `${formatNumber(vehicle.odometerKm)} km · ${translateText(vehicle.status, currentLanguage())}`;
  tooltip.append(title, details);
  return tooltip;
}
