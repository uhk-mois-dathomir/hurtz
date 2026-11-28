import { invalidateRentalData } from '../../../shared/api/invalidate-rental-data';
import { queryKeys } from '../../../shared/api/query-keys';
import { useT } from '../../../shared/i18n/translate';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { z } from 'zod';

import { defaultRentalInterval, formatDateTime, toDateTimeLocal } from '../../../shared/utils/date';
import { formatMoney } from '../../../shared/utils/money';
import { ReturnInstructions } from '../components/ReturnInstructions';
import { getBranches } from '../../branches';
import { getVehicle } from '../../vehicles/api/vehicles.api';
import { getCurrentUser } from '../../auth/api/auth.api';
import { ApiError } from '../../../shared/api/http';
import type { ReservationQuote } from '../../../shared/api/types';
import { ErrorPanel } from '../../../shared/components/ErrorPanel';
import { Interval } from '../../../shared/components/Interval';
import { LoadingPanel } from '../../../shared/components/QueryPanel';
import { createReservation, quoteReservation } from '../api/reservations.api';

const rentalPeriodSchema = z
  .object({
    startAt: z.string().min(1),
    endAt: z.string().min(1),
    /** Empty means "use the branch the car is stationed at". */
    pickupBranchId: z.string(),
    returnBranchId: z.string(),
  })
  .superRefine((value, context) => {
    if (new Date(value.endAt).getTime() <= new Date(value.startAt).getTime()) {
      context.addIssue({ code: 'custom', path: ['endAt'], message: 'End must be after start' });
    }
  });

type RentalPeriodForm = z.infer<typeof rentalPeriodSchema>;

export function CreateReservationPage() {
  const tr = useT();
  const queryClient = useQueryClient();
  const { vehicleId } = useParams();
  const [searchParams] = useSearchParams();
  const fallback = defaultRentalInterval();
  const initialStart = searchParams.get('startAt');
  const initialEnd = searchParams.get('endAt');
  const validInitialDate = (value: string | null, fallbackValue: string): string =>
    value !== null && Number.isFinite(new Date(value).getTime())
      ? toDateTimeLocal(new Date(value))
      : fallbackValue;

  const form = useForm<RentalPeriodForm>({
    resolver: zodResolver(rentalPeriodSchema),
    defaultValues: {
      startAt: validInitialDate(initialStart, fallback.startAt),
      endAt: validInitialDate(initialEnd, fallback.endAt),
      pickupBranchId: '',
      returnBranchId: z.uuid().safeParse(searchParams.get('returnBranchId')).success
        ? (searchParams.get('returnBranchId') ?? '')
        : '',
    },
  });

  const [draftStart, draftEnd, draftReturnBranch] = useWatch({
    control: form.control,
    name: ['startAt', 'endAt', 'returnBranchId'],
  });
  const draftParams = new URLSearchParams(searchParams);
  if (draftStart && Number.isFinite(Date.parse(draftStart)))
    draftParams.set('startAt', new Date(draftStart).toISOString());
  if (draftEnd && Number.isFinite(Date.parse(draftEnd)))
    draftParams.set('endAt', new Date(draftEnd).toISOString());
  if (draftReturnBranch) draftParams.set('returnBranchId', draftReturnBranch);
  else draftParams.delete('returnBranchId');
  const signInRedirect = `/reserve/${vehicleId ?? ''}?${draftParams}`;

  const vehicleQuery = useQuery({
    queryKey: [queryKeys.vehicle, vehicleId],
    queryFn: () => getVehicle(vehicleId ?? ''),
    enabled: vehicleId !== undefined,
  });

  const userQuery = useQuery({
    queryKey: [queryKeys.authUser],
    queryFn: getCurrentUser,
    retry: false,
  });
  const branchesQuery = useQuery({ queryKey: [queryKeys.branches], queryFn: getBranches });

  const quoteMutation = useMutation({
    mutationFn: (value: RentalPeriodForm) =>
      quoteReservation({
        vehicleId: vehicleId ?? '',
        startAt: new Date(value.startAt).toISOString(),
        endAt: new Date(value.endAt).toISOString(),
        pickupBranchId: value.pickupBranchId === '' ? undefined : value.pickupBranchId,
        returnBranchId: value.returnBranchId === '' ? undefined : value.returnBranchId,
      }),
  });

  const confirmMutation = useMutation({
    // Replay the server's own terms so the fingerprint still describes this booking.
    mutationFn: (quote: ReservationQuote) =>
      createReservation({
        vehicleId: quote.vehicle.id,
        startAt: quote.startAt,
        endAt: quote.endAt,
        pickupBranchId: quote.pickupBranchId,
        returnBranchId: quote.returnBranchId,
        quoteFingerprint: quote.fingerprint,
      }),
    onSuccess: async () => {
      await invalidateRentalData(queryClient);
    },
    onError: (error: Error) => {
      // A rejected quote is no longer bookable; the customer has to accept a new price.
      if (error instanceof ApiError && error.status === 409) quoteMutation.reset();
    },
  });

  // Editing the period or a branch invalidates the quote the customer was shown.
  const quotedField = (name: keyof RentalPeriodForm) => {
    const field = form.register(name);
    return {
      ...field,
      onChange: async (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        quoteMutation.reset();
        confirmMutation.reset();
        await field.onChange(event);
      },
    };
  };

  if (vehicleQuery.isLoading) return <LoadingPanel label={tr('Loading vehicle…')} />;
  if (vehicleQuery.isError) return <ErrorPanel error={vehicleQuery.error} />;
  if (vehicleQuery.data === undefined)
    return (
      <wa-callout variant="neutral">
        <wa-icon slot="icon" name="circle-question"></wa-icon>
        {tr('Vehicle not found.')}
      </wa-callout>
    );

  const vehicle = vehicleQuery.data;
  const branches = branchesQuery.data ?? [];
  const quote = quoteMutation.data;
  const reservation = confirmMutation.data;
  const returnBranch =
    branches.find(
      (branch) =>
        branch.id === (reservation?.returnBranchId ?? quote?.returnBranchId ?? draftReturnBranch),
    ) ??
    (draftReturnBranch ? undefined : branches.find((branch) => branch.name === vehicle.branchName));
  const isSignedIn = userQuery.data !== undefined;

  if (reservation !== undefined) {
    return (
      <wa-card appearance="filled-outlined">
        <div className="wa-stack wa-gap-m wa-align-items-start">
          <wa-tag variant="success" appearance="filled" pill>
            <wa-icon name="circle-check"></wa-icon>
            {tr('CONFIRMED')}
          </wa-tag>
          <div>
            <h1>
              {vehicle.make} {vehicle.model}
            </h1>
            <p className="muted">
              {tr('Reservation')} {reservation.reservationNumber}
            </p>
          </div>
          <Interval
            from={formatDateTime(reservation.startAt)}
            to={formatDateTime(reservation.endAt)}
          />
          <p className="muted">
            {tr('Pick-up')}: {reservation.pickupBranchNameSnapshot}, {tr('Return')}:{' '}
            {reservation.returnBranchNameSnapshot}
          </p>
          {returnBranch && <ReturnInstructions branch={returnBranch} />}
          <p className="price">
            <strong className="price-large">
              {formatMoney(reservation.totalPrice, reservation.currency)}
            </strong>
            <span className="muted">{tr('Total')}</span>
          </p>
          <Link className="wa-button wa-brand wa-accent" to="/reservations">
            <wa-icon name="list-check"></wa-icon>
            <span>{tr('View my reservations')}</span>
          </Link>
        </div>
      </wa-card>
    );
  }

  return (
    <section className="detail-layout">
      <wa-card>
        <form
          noValidate
          className="wa-stack wa-gap-l"
          onSubmit={(event) => {
            void form.handleSubmit((value) => quoteMutation.mutate(value))(event);
          }}
        >
          <h1>{tr('Book your car')}</h1>
          <div className="form-grid">
            <label>
              {tr('Pick-up')}
              <input type="datetime-local" {...quotedField('startAt')} />
            </label>
            <label>
              {tr('Return')}
              <input type="datetime-local" {...quotedField('endAt')} />
              <span className="field-error">{tr(form.formState.errors.endAt?.message ?? '')}</span>
            </label>
            <label>
              {tr('Pick-up branch')}
              <select {...quotedField('pickupBranchId')} disabled>
                <option value="">
                  {tr('Where the car is stationed')} ({vehicle.branchName})
                </option>
              </select>
            </label>
            <label>
              {tr('Return branch')}
              <select {...quotedField('returnBranchId')}>
                <option value="">{tr('Same as pick-up')}</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {returnBranch && <ReturnInstructions branch={returnBranch} />}
          {branchesQuery.isError && (
            <p className="muted">
              {tr('Branches could not be loaded; the booking will use the car&apos;s own branch.')}
            </p>
          )}

          {userQuery.error instanceof ApiError && userQuery.error.status === 401 && (
            <wa-callout variant="brand">
              <wa-icon slot="icon" name="right-to-bracket"></wa-icon>
              {tr('Sign in to complete your booking.')}{' '}
              <Link to={`/account?redirect=${encodeURIComponent(signInRedirect)}`}>
                {tr('Sign in or register')}
              </Link>
            </wa-callout>
          )}

          {quoteMutation.isError && <ErrorPanel error={quoteMutation.error} />}
          {confirmMutation.isError && <ErrorPanel error={confirmMutation.error} />}

          {quote === undefined ? (
            <button
              className="wa-brand wa-accent wa-align-self-start"
              type="submit"
              disabled={quoteMutation.isPending}
            >
              <wa-icon name="calculator"></wa-icon>
              <span>{tr(quoteMutation.isPending ? 'Checking price…' : 'Show price')}</span>
            </button>
          ) : (
            <div className="wa-stack wa-gap-s">
              <p className="muted">
                {tr(
                  'Confirming accepts the price shown on the left. If it changed in the meantime, you will be asked to review a new quote.',
                )}
              </p>
              <div className="wa-cluster wa-gap-s">
                <button
                  className="wa-brand wa-accent"
                  type="button"
                  disabled={confirmMutation.isPending || !isSignedIn}
                  onClick={() => confirmMutation.mutate(quote)}
                >
                  <wa-icon name="circle-check"></wa-icon>
                  <span>
                    {confirmMutation.isPending
                      ? tr('Creating reservation…')
                      : `${tr('Confirm for')} ${formatMoney(quote.totalPrice, quote.currency)}`}
                  </span>
                </button>
                <button
                  className="wa-neutral wa-outlined"
                  type="button"
                  onClick={() => {
                    quoteMutation.reset();
                    confirmMutation.reset();
                  }}
                >
                  {tr('Change dates')}
                </button>
              </div>
            </div>
          )}
        </form>
      </wa-card>

      <wa-card className="sticky-summary">
        <div className="wa-stack wa-gap-m">
          <div>
            <h2>
              {vehicle.make} {vehicle.model}
            </h2>
            <p className="muted">
              {tr(vehicle.category)} · {tr(vehicle.transmission)} · {vehicle.seats} {tr('seats')}
            </p>
          </div>
          {returnBranch && <ReturnInstructions branch={returnBranch} />}
          <p className="price">
            <strong className="price-large">
              {formatMoney(vehicle.dailyRate, vehicle.currency)}
            </strong>
            <span className="muted">{tr('/ day')}</span>
          </p>

          {quote !== undefined && (
            <>
              <wa-divider></wa-divider>
              <dl className="wa-stack wa-gap-s">
                <div>
                  <dt className="muted">{tr('Rental period')}</dt>
                  <dd>
                    <Interval
                      from={formatDateTime(quote.startAt)}
                      to={formatDateTime(quote.endAt)}
                    />{' '}
                    · {quote.rentalDays} {tr(quote.rentalDays === 1 ? 'day' : 'days')}
                  </dd>
                </div>
                <div>
                  <dt className="muted">{tr('Branches')}</dt>
                  <dd>
                    <Interval from={quote.pickupBranchName} to={quote.returnBranchName} />
                  </dd>
                </div>
                <div>
                  <dt className="muted">{tr('Total')}</dt>
                  <dd className="price-large">{formatMoney(quote.totalPrice, quote.currency)}</dd>
                </div>
              </dl>
            </>
          )}
        </div>
      </wa-card>
    </section>
  );
}
