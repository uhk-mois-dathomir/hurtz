import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import { queryKeys } from '../../../shared/api/query-keys';
import { BackLink } from '../../../shared/components/BackLink';
import { DriverReadinessList } from '../../../shared/components/DriverReadinessList';
import { PageHeader } from '../../../shared/components/PageHeader';
import { PaymentStatusTag } from '../../../shared/components/PaymentStatusTag';
import { QueryPanel } from '../../../shared/components/QueryPanel';
import { StatusTag } from '../../../shared/components/StatusTag';
import { useT } from '../../../shared/i18n/translate';
import { formatDate, formatDateTime } from '../../../shared/utils/date';
import { EMPTY_VALUE } from '../../../shared/utils/format';
import { formatMoney } from '../../../shared/utils/money';
import { getAdminCustomer, getAdminReservations } from '../api/admin.api';
import { AdminCustomerProfileForm } from '../components/AdminCustomerProfileForm';

const HISTORY_LIMIT = 10;

export function AdminCustomerDetailPage() {
  const tr = useT();
  const { userId = '' } = useParams();
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const customerQuery = useQuery({
    queryKey: [queryKeys.adminCustomers, userId],
    queryFn: () => getAdminCustomer(userId),
    enabled: userId !== '',
  });
  const historyFilters = { customerUserId: userId, limit: HISTORY_LIMIT } as const;
  const historyQuery = useQuery({
    queryKey: [queryKeys.adminReservations, historyFilters],
    queryFn: () => getAdminReservations(historyFilters),
    enabled: userId !== '',
  });
  const customer = customerQuery.data;

  return (
    <div className="wa-stack wa-gap-xl">
      <div className="wa-stack wa-gap-s">
        <BackLink to="/admin/customers" label="Back to customers" />
        <PageHeader title={customer?.fullName ?? tr('Customer')} description={customer?.email}>
          <Link
            className="wa-button wa-brand wa-accent"
            to={`/admin/reservations/new?customerId=${encodeURIComponent(userId)}`}
          >
            <wa-icon name="calendar-plus"></wa-icon>
            <span>{tr('New reservation')}</span>
          </Link>
        </PageHeader>
      </div>

      <QueryPanel
        isPending={customerQuery.isPending}
        error={customerQuery.error}
        loadingLabel={tr('Loading customer…')}
      >
        {customer !== undefined && (
          <div className="detail-layout">
            <wa-card>
              <div slot="header" className="wa-split wa-align-items-center">
                <h2>{tr('Contact and licence')}</h2>
                <button
                  className="wa-neutral wa-outlined wa-size-s"
                  type="button"
                  onClick={() => setIsEditingProfile((editing) => !editing)}
                >
                  <wa-icon name={isEditingProfile ? 'xmark' : 'pen'}></wa-icon>
                  <span>{tr(isEditingProfile ? 'Cancel' : 'Edit details')}</span>
                </button>
              </div>
              {isEditingProfile ? (
                <AdminCustomerProfileForm
                  userId={customer.userId}
                  profile={customer.profile}
                  onSaved={() => setIsEditingProfile(false)}
                  onCancel={() => setIsEditingProfile(false)}
                />
              ) : (
                <dl className="spec-grid">
                  <div>
                    <dt className="muted">{tr('E-mail')}</dt>
                    <dd>{customer.email}</dd>
                  </div>
                  <div>
                    <dt className="muted">{tr('Phone')}</dt>
                    <dd>{customer.phone ?? EMPTY_VALUE}</dd>
                  </div>
                  <div>
                    <dt className="muted">{tr('Date of birth')}</dt>
                    <dd>
                      {customer.profile.dateOfBirth === null
                        ? EMPTY_VALUE
                        : formatDate(customer.profile.dateOfBirth)}
                    </dd>
                  </div>
                  <div>
                    <dt className="muted">{tr('Licence number')}</dt>
                    <dd>{customer.profile.driverLicenseNumber ?? EMPTY_VALUE}</dd>
                  </div>
                  <div>
                    <dt className="muted">{tr('Licence valid until')}</dt>
                    <dd>
                      {customer.profile.driverLicenseValidUntil === null
                        ? EMPTY_VALUE
                        : formatDate(customer.profile.driverLicenseValidUntil)}
                    </dd>
                  </div>
                  <div>
                    <dt className="muted">{tr('Categories')}</dt>
                    <dd>
                      {customer.profile.driverLicenseCategories.length === 0
                        ? EMPTY_VALUE
                        : customer.profile.driverLicenseCategories.join(', ')}
                    </dd>
                  </div>
                  <div>
                    <dt className="muted">{tr('Role')}</dt>
                    <dd>
                      <wa-tag
                        variant={customer.role === 'ADMIN' ? 'brand' : 'neutral'}
                        size="s"
                        pill
                      >
                        {tr(customer.role)}
                      </wa-tag>
                    </dd>
                  </div>
                  <div>
                    <dt className="muted">{tr('Account type')}</dt>
                    <dd>
                      {tr(
                        customer.accountStatus === 'ENABLED'
                          ? 'Online account'
                          : 'Offline customer',
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="muted">{tr('Account')}</dt>
                    <dd>{tr(customer.isActive ? 'Active' : 'Deactivated')}</dd>
                  </div>
                </dl>
              )}
            </wa-card>
            <wa-card>
              <h2 slot="header">{tr('Driver profile')}</h2>
              <div className="wa-stack wa-gap-m">
                <DriverReadinessList checks={customer.readiness.checks} />
                <dl className="spec-grid">
                  <div>
                    <dt className="muted">{tr('Reservations')}</dt>
                    <dd>{customer.reservationCount}</dd>
                  </div>
                  <div>
                    <dt className="muted">{tr('Unpaid rentals')}</dt>
                    <dd>{customer.unpaidCount}</dd>
                  </div>
                </dl>
              </div>
            </wa-card>
          </div>
        )}
      </QueryPanel>

      <wa-card>
        <div slot="header" className="wa-split">
          <h2>{tr('Reservation history')}</h2>
          <Link to={`/admin/reservations?customerUserId=${encodeURIComponent(userId)}`}>
            {tr('View all')}
          </Link>
        </div>
        <QueryPanel
          isPending={historyQuery.isPending}
          error={historyQuery.error}
          loadingLabel={tr('Loading reservations…')}
        >
          {historyQuery.data?.items.length === 0 ? (
            <p className="muted">{tr('No reservations found.')}</p>
          ) : (
            <wa-scroller>
              <table className="data-table wa-zebra-rows wa-hover-rows wa-tabular-nums">
                <thead>
                  <tr>
                    <th>{tr('Reservation')}</th>
                    <th>{tr('Vehicle')}</th>
                    <th>{tr('Rental')}</th>
                    <th>{tr('Status')}</th>
                    <th>{tr('Payment')}</th>
                  </tr>
                </thead>
                <tbody>
                  {historyQuery.data?.items.map((reservation) => (
                    <tr key={reservation.id}>
                      <td>
                        <Link to={`/admin/reservations/${reservation.id}`}>
                          {reservation.reservationNumber}
                        </Link>
                      </td>
                      <td>
                        {reservation.vehicle.make} {reservation.vehicle.model}
                      </td>
                      <td>
                        {formatDateTime(reservation.startAt)}
                        <span className="cell-sub">
                          {tr('to')} {formatDateTime(reservation.endAt)}
                        </span>
                      </td>
                      <td>
                        <StatusTag status={reservation.status} />
                      </td>
                      <td>
                        <PaymentStatusTag status={reservation.balance.paymentStatus} />
                        <span className="cell-sub">
                          {formatMoney(reservation.totalPrice, reservation.currency)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </wa-scroller>
          )}
        </QueryPanel>
      </wa-card>
    </div>
  );
}
