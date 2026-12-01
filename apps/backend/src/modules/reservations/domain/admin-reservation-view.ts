/** Operational queues of the rental office, each one a server-side filter over all bookings. */
export enum AdminReservationView {
  TODAY_PICKUPS = 'TODAY_PICKUPS',
  TODAY_RETURNS = 'TODAY_RETURNS',
  UNPAID = 'UNPAID',
  OVERDUE = 'OVERDUE',
  AWAITING_INSPECTION = 'AWAITING_INSPECTION',
}
