/** Latin vehicle labels match with or without composed/decomposed diacritics. */
export function foldSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/gu, '')
    .toLowerCase();
}
export function foldedSearchColumn(expression: string): string {
  // Match query-side NFD normalization, including ë in Citroën. The same expressions
  // are indexed by NormalizeVehicleSearch; do not interpolate untrusted expressions.
  return `lower(regexp_replace(normalize(${expression}, NFD), U&'[\\0300-\\036f]', '', 'g'))`;
}
