/** Items of the visual inspection ticked off at a hand-over, by staff and by the customer. */
export const INSPECTION_ITEMS = [
  'EXTERIOR_WITHOUT_DAMAGE',
  'INTERIOR_CLEAN',
  'LIGHTS_AND_TYRES_OK',
  'KEYS_AND_DOCUMENTS',
] as const;

export type InspectionItem = (typeof INSPECTION_ITEMS)[number];

export const INSPECTION_LABELS: Readonly<Record<InspectionItem, string>> = {
  EXTERIOR_WITHOUT_DAMAGE: 'Bodywork without visible damage',
  INTERIOR_CLEAN: 'Interior clean and undamaged',
  LIGHTS_AND_TYRES_OK: 'Lights and tyres in order',
  KEYS_AND_DOCUMENTS: 'Keys and vehicle documents present',
};
