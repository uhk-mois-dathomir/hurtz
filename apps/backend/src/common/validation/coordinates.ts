import { BadRequestException } from '@nestjs/common';

export function assertCoordinates(latitude: number | null, longitude: number | null): void {
  if ((latitude === null) !== (longitude === null)) {
    throw new BadRequestException('Latitude and longitude must be supplied together');
  }
  if (latitude !== null && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) {
    throw new BadRequestException('Latitude must be between -90 and 90');
  }
  if (longitude !== null && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180)) {
    throw new BadRequestException('Longitude must be between -180 and 180');
  }
}
