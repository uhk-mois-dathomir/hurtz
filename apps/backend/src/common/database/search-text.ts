/** Czech vehicle labels match with or without accents; values stay parameterized. */
export function foldSearchText(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}
export function foldedSearchColumn(expression: string): string {
  return `translate(lower(${expression}), 'áčďéěíňóřšťúůýž', 'acdeeinorstuuyz')`;
}
