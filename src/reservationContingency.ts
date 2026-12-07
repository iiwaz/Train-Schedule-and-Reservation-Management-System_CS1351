import { ref, push, set } from 'firebase/database';

// R2: Handle network disconnection during a reservation
export async function executeR2NetworkContingency(
  reservationData: any,
  dbRef: any,
  uid: string
): Promise<string> {

  // Check if the internet connection is available
  if (!navigator.onLine) {
    saveBookingLocally(reservationData, uid);
    return 'Connection lost. Reservation saved locally.';
  }

  // Try to save the reservation to Firebase
  try {
    const ticketsRef = ref(dbRef, `tickets/${uid}`);
    const newTicketRef = push(ticketsRef);

    await set(newTicketRef, reservationData);

    return 'Reservation saved successfully!';
  } catch (error) {
    // Save the reservation locally if Firebase is unavailable
    console.warn('Network error. Saving reservation locally.');
    saveBookingLocally(reservationData, uid);

    return 'Connection interrupted. Reservation saved locally.';
  }
}

// Save pending reservations in the browser
function saveBookingLocally(data: any, uid: string): void {
  const pending = JSON.parse(
    localStorage.getItem('rihal_pending_reservations') || '[]'
  );

  pending.push({ uid, data });

  localStorage.setItem(
    'rihal_pending_reservations',
    JSON.stringify(pending)
  );
}

// Sync pending reservations when the internet returns
export async function syncPendingReservations(dbRef: any, uid: string): Promise<void> {
  const pending = JSON.parse(
    localStorage.getItem('rihal_pending_reservations') || '[]'
  );

  const remaining = [];

  for (const reservation of pending) {
    // Keep reservations that belong to another account
    if (reservation.uid !== uid) {
      remaining.push(reservation);
      continue;
    }

    try {
      const ticketsRef = ref(dbRef, `tickets/${uid}`);
      const newTicketRef = push(ticketsRef);

      await set(newTicketRef, reservation.data);
    } catch (error) {
      remaining.push(reservation);
    }
  }

  localStorage.setItem(
    'rihal_pending_reservations',
    JSON.stringify(remaining)
  );
}

// Automatically sync when the connection returns
export function enableReservationSync(dbRef: any, uid: string): void {
  window.addEventListener('online', () => {
    syncPendingReservations(dbRef, uid);
  });
}

// Notify the user about the connection status
export function watchConnectionStatus(
  onStatusChange: (isOnline: boolean) => void
): () => void {
  const handleOnline = () => onStatusChange(true);
  const handleOffline = () => onStatusChange(false);

  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);

  // Report the current status immediately
  onStatusChange(navigator.onLine);

  // Return a function that stops watching
  return () => {
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
  };
}