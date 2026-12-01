import { useQuery } from '@tanstack/react-query';

import { queryKeys } from '../../../shared/api/query-keys';
import { Interval } from '../../../shared/components/Interval';
import { useT } from '../../../shared/i18n/translate';
import { describeError } from '../../../shared/api/describe-error';
import { formatDateTime } from '../../../shared/utils/date';
import { formatMoney } from '../../../shared/utils/money';
import { quoteReservation } from '../../reservations/api/reservations.api';

interface RentalTermSummaryProps {
  readonly vehicleId: string;
  readonly startAt: string;
  readonly endAt: string;
}

/**
 * Availability and the exact total for the dates carried over from the search.
 * The quote is advisory; the booking re-prices it under a lock.
 */
function useErrorText(): (error: unknown) => string {
  const tr = useT();
  return (error) => {
    const described = describeError(error);
    return described.isLocalized ? described.message : tr(described.message);
  };
}

export function RentalTermSummary({ vehicleId, startAt, endAt }: RentalTermSummaryProps) {
  const tr = useT();
  const describeErrorText = useErrorText();
  const quoteQuery = useQuery({
    queryKey: [queryKeys.vehicleAvailability, 'quote', vehicleId, startAt, endAt],
    queryFn: () => quoteReservation({ vehicleId, startAt, endAt }),
    retry: false,
  });

  if (quoteQuery.isPending) return <p className="muted">{tr('Checking availability…')}</p>;
  if (quoteQuery.isError) {
    return (
      <wa-callout variant="warning">
        <wa-icon slot="icon" name="calendar-xmark"></wa-icon>
        <strong>{tr('Not available for the selected dates')}</strong>
        <p className="muted">{describeErrorText(quoteQuery.error)}</p>
      </wa-callout>
    );
  }
  const quote = quoteQuery.data;
  return (
    <wa-callout variant="success">
      <wa-icon slot="icon" name="calendar-check"></wa-icon>
      <div className="wa-stack wa-gap-2xs">
        <strong>{tr('Available for the selected dates')}</strong>
        <span>
          <Interval from={formatDateTime(quote.startAt)} to={formatDateTime(quote.endAt)} /> ·{' '}
          {quote.rentalDays} {tr(quote.rentalDays === 1 ? 'day' : 'days')}
        </span>
        <span className="price">
          <strong className="price-large">{formatMoney(quote.totalPrice, quote.currency)}</strong>
          <span className="muted">{tr('Total')}</span>
        </span>
      </div>
    </wa-callout>
  );
}
