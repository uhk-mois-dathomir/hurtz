import type { FleetVehicle } from '../../../shared/api/types';
import type { UpdateFleetVehicleInput } from './fleet.api';

const EDITABLE_FIELDS = [
  'registrationPlate',
  'vin',
  'make',
  'model',
  'category',
  'transmission',
  'fuelType',
  'seats',
  'dailyRate',
  'status',
  'odometerKm',
  'branchName',
  'latitude',
  'longitude',
] as const satisfies readonly (keyof UpdateFleetVehicleInput & keyof FleetVehicle)[];

/** Do not replay projected maintenance status or protected rental fields in unrelated edits. */
export function toFleetVehiclePatch(
  vehicle: FleetVehicle,
  input: UpdateFleetVehicleInput,
): UpdateFleetVehicleInput {
  const patch = { ...input };
  for (const field of EDITABLE_FIELDS) {
    if (patch[field] === undefined || patch[field] === vehicle[field]) delete patch[field];
  }
  if (vehicle.status === 'RENTED') {
    delete patch.status;
    delete patch.odometerKm;
  }
  return patch;
}
