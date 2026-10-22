import { useT } from '../../../shared/i18n/translate';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { ApiError } from '../../../shared/api/http';
import type { Reservation } from '../../../shared/api/types';
import { formatDateTime, toDateTimeLocal } from '../../../shared/utils/date';
import { formatMoney } from '../../../shared/utils/money';
import {
  changeReservation,
  quoteReservationChange,
  type ReservationChangeQuote,
} from '../api/reservations.api';

const changeDatesSchema = z
  .object({
    startAt: z.string().min(1),
    endAt: z.string().min(1),
  })
  .superRefine((value, context) => {
    if (new Date(value.endAt).getTime() <= new Date(value.startAt).getTime()) {
      context.addIssue({ code: 'custom', path: ['endAt'], message: 'End must be after start' });
    }
  });

type ChangeDatesForm = z.infer<typeof changeDatesSchema>;

interface ChangeReservationDatesFormProps {
  readonly reservation: Reservation;
  readonly onChanged: () => Promise<void>;
}

/**
 * Two steps on purpose: the server prices the new window first, and the customer
 * confirms the exact terms it returned. A stale quote is rejected with 409.
 */
export function ChangeReservationDatesForm({
  reservation,
  onChanged,
}: ChangeReservationDatesFormProps) {
  const tr = useT();
  // After pick-up only the return may move, so the start field is fixed.
  const isOnRental = reservation.pickupAt !== null;

  const form = useForm<ChangeDatesForm>({
    resolver: zodResolver(changeDatesSchema),
    defaultValues: {
      startAt: toDateTimeLocal(new Date(reservation.startAt)),
      endAt: toDateTimeLocal(new Date(reservation.endAt)),
    },
  });

  const quoteMutation = useMutation({
    mutationFn: (value: ChangeDatesForm) =>
      quoteReservationChange(reservation.id, {
        startAt: new Date(isOnRental ? reservation.startAt : value.startAt).toISOString(),
        endAt: new Date(value.endAt).toISOString(),
      }),
  });

  const confirmMutation = useMutation({
    mutationFn: (quote: ReservationChangeQuote) =>
      changeReservation(reservation.id, {
        startAt: quote.startAt,
        endAt: quote.endAt,
        quoteFingerprint: quote.fingerprint,
        quotedTotalPriceCents: quote.totalPriceCents,
        quotedCurrency: quote.currency,
      }),
    onSuccess: async () => {
      quoteMutation.reset();
      await onChanged();
    },
    onError: (error: Error) => {
      // The quoted terms no longer hold; the customer must accept a new price.
      if (error instanceof ApiError && error.status === 409) quoteMutation.reset();
    },
  });

  const dateField = (name: keyof ChangeDatesForm) => {
    const field = form.register(name);
    return {
      ...field,
      onChange: async (event: React.ChangeEvent<HTMLInputElement>) => {
        quoteMutation.reset();
        confirmMutation.reset();
        await field.onChange(event);
      },
    };
  };

  const quote = quoteMutation.data;

  return (
    <form
      className="stack-md"
      onSubmit={(event) => {
        void form.handleSubmit((value) => quoteMutation.mutate(value))(event);
      }}
    >
      <h3>{tr('Change dates')}</h3>
      <p className="muted">
        {tr(
          isOnRental
            ? 'The car is already out, so only the return time can be extended.'
            : 'Pick a new rental window; the vehicle and both branches stay the same.',
        )}
      </p>
      <div className="form-grid">
        <label>
          {tr('Pick-up')}
          <input type="datetime-local" disabled={isOnRental} {...dateField('startAt')} />
        </label>
        <label>
          {tr('Return')}
          <input type="datetime-local" {...dateField('endAt')} />
          <span className="field-error">{tr(form.formState.errors.endAt?.message ?? '')}</span>
        </label>
      </div>

      {quoteMutation.isError && (
        <div className="error-panel">
          {quoteMutation.error instanceof ApiError
            ? quoteMutation.error.getLocalizedMessage()
            : quoteMutation.error.message}
        </div>
      )}
      {confirmMutation.isError && (
        <div className="error-panel">
          {confirmMutation.error instanceof ApiError
            ? confirmMutation.error.getLocalizedMessage()
            : confirmMutation.error.message}
        </div>
      )}

      {quote === undefined ? (
        <button
          className="button button-secondary"
          type="submit"
          disabled={quoteMutation.isPending}
        >
          {tr(quoteMutation.isPending ? 'Checking price…' : 'Show new price')}
        </button>
      ) : (
        <>
          <dl className="spec-grid">
            <div>
              <dt className="muted">{tr('New period')}</dt>
              <dd>
                {formatDateTime(quote.startAt)} → {formatDateTime(quote.endAt)} · {quote.rentalDays}{' '}
                {tr(quote.rentalDays === 1 ? 'day' : 'days')}
              </dd>
            </div>
            <div>
              <dt className="muted">{tr('Previous total')}</dt>
              <dd>{formatMoney(quote.previousTotalPrice, quote.currency)}</dd>
            </div>
            <div>
              <dt className="muted">{tr('New total')}</dt>
              <dd className="price-large">{formatMoney(quote.totalPrice, quote.currency)}</dd>
            </div>
            <div>
              <dt className="muted">{tr('Difference')}</dt>
              <dd>{formatMoney(quote.priceDifference, quote.currency)}</dd>
            </div>
          </dl>
          <p className="muted">
            {tr(
              'A lower total is not refunded automatically; the branch settles the difference.',
            )}{' '}
          </p>
          <div className="card-actions">
            <button
              className="button button-primary"
              type="button"
              disabled={confirmMutation.isPending}
              onClick={() => confirmMutation.mutate(quote)}
            >
              {tr(confirmMutation.isPending ? 'Applying…' : 'Confirm new dates')}
            </button>
            <button
              className="button button-secondary"
              type="button"
              onClick={() => {
                quoteMutation.reset();
                confirmMutation.reset();
              }}
            >
              {tr('Discard')}
            </button>
          </div>
        </>
      )}
    </form>
  );
}
