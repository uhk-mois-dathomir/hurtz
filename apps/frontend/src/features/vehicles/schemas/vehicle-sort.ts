export const VEHICLE_SORTS = ['PRICE_ASC', 'PRICE_DESC', 'NAME_ASC'] as const;
export type VehicleSort = (typeof VEHICLE_SORTS)[number];
