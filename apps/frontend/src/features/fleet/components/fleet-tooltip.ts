import type { FleetVehicle } from '../../../shared/api/types';

export function createFleetTooltip(
  vehicle: Pick<FleetVehicle, 'make' | 'model' | 'odometerKm' | 'status'>,
): HTMLElement {
  const tooltip = document.createElement('div');
  const title = document.createElement('div');
  title.textContent = `${vehicle.make} ${vehicle.model}`;
  const details = document.createElement('div');
  details.textContent = `${vehicle.odometerKm.toLocaleString('cs-CZ')} km · ${vehicle.status}`;
  tooltip.append(title, details);
  return tooltip;
}
