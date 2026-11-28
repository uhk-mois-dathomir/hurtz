import { currentLanguage } from './language-store';
export const DEFAULT_RETURN_INSTRUCTIONS =
  'Vozidlo zaparkujte na označeném místě pro vrácení u pobočky, uzamkněte jej a klíče vložte do označené schránky. Poté v detailu rezervace nahlaste odevzdání. Pokud místo nebo schránku nenajdete, kontaktujte pobočku; klíče nenechávejte volně u vozidla.';
export function localizeBranchInstructions(value: string | null): string {
  return value === DEFAULT_RETURN_INSTRUCTIONS && currentLanguage() === 'en'
    ? 'Park the vehicle in the marked return area at the branch, lock it and deposit the keys in the marked key box. Then report the drop-off in your reservation detail. If you cannot find the return area or key box, contact the branch; do not leave the keys unattended by the vehicle.'
    : (value ?? '');
}
