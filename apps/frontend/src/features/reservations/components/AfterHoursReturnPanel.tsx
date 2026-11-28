import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import type { Reservation } from '../../../shared/api/types';
import { queryKeys } from '../../../shared/api/query-keys';
import { invalidateRentalData } from '../../../shared/api/invalidate-rental-data';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { ErrorPanel } from '../../../shared/components/ErrorPanel';
import { ConfirmDialog } from '../../../shared/components/ConfirmDialog';
import { useT } from '../../../shared/i18n/translate';
import { getReservationReturnBranch, reportAfterHoursReturn } from '../api/reservations.api';
import { ReturnInstructions, DropoffReport } from './ReturnInstructions';
const schema = z.object({
  notes: z.string().trim().max(2000),
  confirmed: z.boolean().refine((v) => v, 'Confirm that the vehicle and keys have been deposited'),
});
export function AfterHoursReturnPanel({ reservation }: { readonly reservation: Reservation }) {
  const tr = useT();
  const client = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { notes: '', confirmed: false },
  });
  const branch = useQuery({
    queryKey: [queryKeys.reservationReturnBranch, reservation.id],
    queryFn: () => getReservationReturnBranch(reservation.id),
    enabled: reservation.status === 'CONFIRMED' && !reservation.afterHoursReturnReportedAt,
  });
  const report = useMutation({
    onError: () => setConfirming(false),
    mutationFn: () => reportAfterHoursReturn(reservation.id, form.getValues('notes')),
    onSuccess: async () => {
      setConfirming(false);
      await invalidateRentalData(client);
    },
  });
  if (reservation.afterHoursReturnReportedAt) return <DropoffReport reservation={reservation} />;
  if (reservation.status !== 'CONFIRMED') return null;
  return (
    <div className="wa-stack wa-gap-m">
      <QueryPanel
        isPending={branch.isPending}
        error={branch.error}
        loadingLabel={tr('Loading return instructions…')}
      >
        {branch.data && <ReturnInstructions branch={branch.data} />}
      </QueryPanel>
      {branch.data?.afterHoursReturnInstructions &&
        reservation.pickupAt &&
        !reservation.returnAt && (
          <form
            noValidate
            className="wa-stack wa-gap-s"
            onSubmit={(event) => {
              void form.handleSubmit(() => setConfirming(true))(event);
            }}
          >
            <h3>{tr('Report key drop')}</h3>
            <p className="muted">
              {tr(
                'Submit only after parking the vehicle and depositing the keys. The rental remains open until staff inspect it.',
              )}
            </p>
            <label>
              {tr('Drop-off notes (optional)')}
              <textarea rows={3} maxLength={2000} {...form.register('notes')} />
            </label>
            <label>
              <input type="checkbox" {...form.register('confirmed')} />
              {tr('I have parked the vehicle and deposited the keys')}
            </label>
            <span className="field-error">
              {tr(form.formState.errors.confirmed?.message ?? '')}
            </span>
            {report.isError && <ErrorPanel error={report.error} />}
            <button type="submit" className="wa-brand wa-accent" disabled={report.isPending}>
              {tr('Report key drop')}
            </button>
          </form>
        )}
      {confirming && (
        <ConfirmDialog
          title="Confirm key drop?"
          description="Submit only after parking the vehicle and depositing the keys. The rental remains open until staff inspect it."
          confirmLabel="Report key drop"
          isPending={report.isPending}
          onCancel={() => setConfirming(false)}
          onConfirm={() => report.mutate()}
        />
      )}
    </div>
  );
}
