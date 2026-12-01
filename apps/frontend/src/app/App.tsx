import { Suspense, lazy } from 'react';
import { Link, Route, Routes } from 'react-router-dom';

import { AppShell } from '../shared/components/AppShell';
import { useLanguage } from '../shared/i18n/language';
import { LoadingPanel } from '../shared/components/QueryPanel';
import { RequireAuth } from '../shared/components/RequireAuth';
import { AccountPage } from '../features/auth';

// Every route component is loaded through its feature's public barrel. Mixing a
// static and a dynamic import of the same barrel would cancel the code split,
// so the catalogue is lazy as well.
const HomePage = lazy(async () => ({ default: (await import('../features/home')).HomePage }));
const VehicleSearchPage = lazy(async () => ({
  default: (await import('../features/vehicles')).VehicleSearchPage,
}));
const VehicleDetailPage = lazy(async () => ({
  default: (await import('../features/vehicles')).VehicleDetailPage,
}));
const CreateReservationPage = lazy(async () => ({
  default: (await import('../features/reservations')).CreateReservationPage,
}));
const MyReservationsPage = lazy(async () => ({
  default: (await import('../features/reservations')).MyReservationsPage,
}));
const ReservationDetailPage = lazy(async () => ({
  default: (await import('../features/reservations')).ReservationDetailPage,
}));
const ProfilePage = lazy(async () => ({
  default: (await import('../features/customers')).ProfilePage,
}));
const AdminDashboardPage = lazy(async () => ({
  default: (await import('../features/admin')).AdminDashboardPage,
}));
const AdminReservationsPage = lazy(async () => ({
  default: (await import('../features/admin')).AdminReservationsPage,
}));
const AdminOverdueRentalsPage = lazy(async () => ({
  default: (await import('../features/admin')).AdminOverdueRentalsPage,
}));
const AdminReservationDetailPage = lazy(async () => ({
  default: (await import('../features/admin')).AdminReservationDetailPage,
}));
const AdminCreateReservationPage = lazy(async () => ({
  default: (await import('../features/admin')).AdminCreateReservationPage,
}));
const AdminCustomersPage = lazy(async () => ({
  default: (await import('../features/admin')).AdminCustomersPage,
}));
const AdminCustomerDetailPage = lazy(async () => ({
  default: (await import('../features/admin')).AdminCustomerDetailPage,
}));
const FleetCalendarPage = lazy(async () => ({
  default: (await import('../features/fleet')).FleetCalendarPage,
}));
const FleetPage = lazy(async () => ({ default: (await import('../features/fleet')).FleetPage }));
const FleetVehiclePage = lazy(async () => ({
  default: (await import('../features/fleet')).FleetVehiclePage,
}));
const BranchesPage = lazy(async () => ({
  default: (await import('../features/branches')).BranchesPage,
}));
const AuditPage = lazy(async () => ({ default: (await import('../features/audit')).AuditPage }));

function NotFoundPage() {
  const { t } = useLanguage();
  return (
    <wa-card>
      <div className="wa-stack wa-gap-s wa-align-items-start">
        <h1>{t('notFound')}</h1>
        <p className="muted">{t('notFoundBody')}</p>
        <Link className="wa-button wa-brand wa-accent" to="/">
          <wa-icon name="arrow-left"></wa-icon>
          <span>{t('back')}</span>
        </Link>
      </div>
    </wa-card>
  );
}

export function App() {
  const { t } = useLanguage();
  return (
    <Suspense fallback={<LoadingPanel label={t('loading')} />}>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<VehicleSearchPage />} />
          <Route path="about" element={<HomePage />} />
          <Route path="account" element={<AccountPage />} />
          <Route path="vehicles/:vehicleId" element={<VehicleDetailPage />} />
          <Route path="reserve/:vehicleId" element={<CreateReservationPage />} />

          <Route element={<RequireAuth />}>
            <Route path="reservations" element={<MyReservationsPage />} />
            <Route path="reservations/:reservationId" element={<ReservationDetailPage />} />
          </Route>

          <Route element={<RequireAuth role="CUSTOMER" />}>
            <Route path="profile" element={<ProfilePage />} />
          </Route>

          <Route path="admin" element={<RequireAuth role="ADMIN" />}>
            <Route index element={<AdminDashboardPage />} />
            <Route path="reservations" element={<AdminReservationsPage />} />
            <Route path="reservations/new" element={<AdminCreateReservationPage />} />
            <Route path="reservations/:reservationId" element={<AdminReservationDetailPage />} />
            <Route path="overdue" element={<AdminOverdueRentalsPage />} />
            <Route path="customers" element={<AdminCustomersPage />} />
            <Route path="customers/:userId" element={<AdminCustomerDetailPage />} />
            <Route path="fleet" element={<FleetPage />} />
            <Route path="calendar" element={<FleetCalendarPage />} />
            <Route path="fleet/:vehicleId" element={<FleetVehiclePage />} />
            <Route path="branches" element={<BranchesPage />} />
            <Route path="audit" element={<AuditPage />} />
          </Route>

          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
