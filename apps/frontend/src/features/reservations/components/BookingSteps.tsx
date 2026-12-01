import { useT } from '../../../shared/i18n/translate';

export const BOOKING_STEPS = [
  'Choose a car',
  'Dates and branches',
  'Driver details',
  'Confirm booking',
  'Payment',
] as const;

export type BookingStep = 1 | 2 | 3 | 4 | 5;

/** Tells the customer where they are in the booking and what comes next. */
export function BookingSteps({ current }: { readonly current: BookingStep }) {
  const tr = useT();
  return (
    <ol className="booking-steps" aria-label={tr('Booking progress')}>
      {BOOKING_STEPS.map((label, index) => {
        const step = index + 1;
        const state = step < current ? 'done' : step === current ? 'current' : 'upcoming';
        return (
          <li key={label} className={`booking-step booking-step-${state}`}>
            <span className="booking-step-marker" aria-hidden="true">
              {state === 'done' ? <wa-icon name="check"></wa-icon> : step}
            </span>
            <span aria-current={state === 'current' ? 'step' : undefined}>{tr(label)}</span>
          </li>
        );
      })}
    </ol>
  );
}
