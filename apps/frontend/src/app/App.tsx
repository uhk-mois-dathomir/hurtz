import { Route, Routes } from 'react-router-dom';

import { AdminDashboardPage, AdminReservationsPage } from '../features/admin';
import { AccountPage } from '../features/auth';
import { FleetPage } from '../features/fleet';
import { CreateReservationPage, MyReservationsPage } from '../features/reservations';
import { VehicleDetailPage, VehicleSearchPage } from '../features/vehicles';
import { AppShell } from '../shared/components/AppShell';

export function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<VehicleSearchPage />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="vehicles/:vehicleId" element={<VehicleDetailPage />} />
        <Route path="reserve/:vehicleId" element={<CreateReservationPage />} />
        <Route path="reservations" element={<MyReservationsPage />} />
        <Route path="admin" element={<AdminDashboardPage />} />
        <Route path="admin/reservations" element={<AdminReservationsPage />} />
        <Route path="admin/fleet" element={<FleetPage />} />
      </Route>
    </Routes>
  );
}
