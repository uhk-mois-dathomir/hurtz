import { Route, Routes } from 'react-router-dom';

import { FleetPage } from '../features/fleet/pages/FleetPage';
import { CreateReservationPage } from '../features/reservations/pages/CreateReservationPage';
import { MyReservationsPage } from '../features/reservations/pages/MyReservationsPage';
import { VehicleDetailPage } from '../features/vehicles/pages/VehicleDetailPage';
import { VehicleSearchPage } from '../features/vehicles/pages/VehicleSearchPage';
import { AppShell } from '../shared/components/AppShell';

export function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<VehicleSearchPage />} />
        <Route path="vehicles/:vehicleId" element={<VehicleDetailPage />} />
        <Route path="reserve/:vehicleId" element={<CreateReservationPage />} />
        <Route path="reservations" element={<MyReservationsPage />} />
        <Route path="admin/fleet" element={<FleetPage />} />
      </Route>
    </Routes>
  );
}
