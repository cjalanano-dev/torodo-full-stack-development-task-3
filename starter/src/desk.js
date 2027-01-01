// The front-desk day sheet, check-in and desk payments. Rules: docs/desk-rules.md.
import { ApiError } from './http.js';
import { istMs, istParts, isValidDate, weekdayOf } from './ist.js';
import { getVenue, openHoursOf } from './venues.js';

/** Rule D2: what the desk may see about one booking (a row of the bookings table). */
export function bookingView(row) {
  return {
    id: row.id,
    ref: row.ref,
    slotId: row.slot_id,
    start: `${String(row.hour).padStart(2, '0')}:00`,
    name: row.customer_name,
    phoneLast4: row.phone.slice(-4),
    source: row.source,
    amountPaise: row.amount_paise,
    paidPaise: row.paid_paise,
    duePaise: row.amount_paise - row.paid_paise,
    checkin: row.checkin ?? null,
  };
}

/** Rules D1 and D3: GET /api/desk/day?venue=VN&date=2026-12-19 */
export function daySheet(db, venueId, date) {
  const venue = getVenue(venueId);
  if (!venue) {
    throw new ApiError(404, 'NO_SUCH_VENUE', `Unknown venue: ${venueId}`);
  }
  if (!isValidDate(date)) {
    throw new ApiError(400, 'INVALID_INPUT', `Invalid date: ${date}`);
  }

  const weekday = weekdayOf(date);
  const hours = openHoursOf(venue, date);
  const pitches = venue.pitches.map((p) => ({ id: p.id, name: p.name }));

  if (hours.length === 0) {
    return {
      venue: { id: venue.id, name: venue.name },
      date,
      weekday,
      closed: true,
      pitches,
      rows: [],
      totals: { bookings: 0, arrived: 0, noShow: 0, amountPaise: 0, paidPaise: 0, duePaise: 0 },
    };
  }

  const pitchIds = venue.pitches.map((p) => p.id);
  const placeholders = pitchIds.map(() => '?').join(',');
  const bookings = db.prepare(`
    SELECT * FROM bookings
    WHERE date = ? AND status = 'booked' AND pitch_id IN (${placeholders})
  `).all(date, ...pitchIds);

  const bySlot = new Map();
  let arrived = 0;
  let noShow = 0;
  let amountPaise = 0;
  let paidPaise = 0;

  for (const b of bookings) {
    bySlot.set(b.slot_id, bookingView(b));
    if (b.checkin === 'arrived') arrived++;
    else if (b.checkin === 'no_show') noShow++;
    amountPaise += b.amount_paise;
    paidPaise += b.paid_paise;
  }

  const rows = hours.map((h) => {
    const start = `${String(h).padStart(2, '0')}:00`;
    const end = `${String(h + 1).padStart(2, '0')}:00`;
    const cells = venue.pitches.map((p) => bySlot.get(`${p.id}-${date}-${String(h).padStart(2, '0')}`) ?? null);
    return { start, end, cells };
  });

  return {
    venue: { id: venue.id, name: venue.name },
    date,
    weekday,
    closed: false,
    pitches,
    rows,
    totals: {
      bookings: bookings.length,
      arrived,
      noShow,
      amountPaise,
      paidPaise,
      duePaise: amountPaise - paidPaise,
    },
  };
}

/** Rule D4: POST /api/desk/bookings/:id/checkin  { "status": "arrived" | "no_show" | null } */
export function setCheckin(db, id, body, now) {
  const status = body?.status;
  if (status !== 'arrived' && status !== 'no_show' && status !== null) {
    throw new ApiError(400, 'INVALID_INPUT', 'status must be "arrived", "no_show", or null');
  }

  const row = db.prepare('SELECT * FROM bookings WHERE id = ?').get(id);
  if (!row) {
    throw new ApiError(404, 'NO_SUCH_BOOKING', `Unknown booking: ${id}`);
  }
  if (row.status === 'cancelled') {
    throw new ApiError(409, 'CANCELLED', 'Booking is cancelled');
  }

  const todayIst = istParts(now).date;
  if (todayIst > row.date) {
    throw new ApiError(422, 'DAY_CLOSED', 'The booking day is already over');
  }

  const slotStartMs = istMs(row.date, row.hour);
  if (status === 'arrived' && now < slotStartMs - 30 * 60 * 1000) {
    throw new ApiError(422, 'TOO_EARLY', 'Too early to mark arrived (allowed 30 minutes before start)');
  }
  if (status === 'no_show' && now < slotStartMs + 15 * 60 * 1000) {
    throw new ApiError(422, 'TOO_EARLY', 'Too early to mark no-show (allowed 15 minutes after start)');
  }

  const checkinAt = status === null ? null : now;
  db.prepare('UPDATE bookings SET checkin = ?, checkin_at = ? WHERE id = ?').run(status, checkinAt, id);

  const updated = db.prepare('SELECT * FROM bookings WHERE id = ?').get(id);
  return bookingView(updated);
}

/** Rule D5: POST /api/desk/bookings/:id/payments  { "amountPaise": 50000, "method": "cash" | "upi" } */
export function addPayment(db, id, body, now) {
  const amountPaise = body?.amountPaise;
  const method = body?.method;
  if (!Number.isInteger(amountPaise) || amountPaise <= 0 || (method !== 'cash' && method !== 'upi')) {
    throw new ApiError(400, 'INVALID_INPUT', 'amountPaise must be a positive integer and method must be "cash" or "upi"');
  }

  const row = db.prepare('SELECT * FROM bookings WHERE id = ?').get(id);
  if (!row) {
    throw new ApiError(404, 'NO_SUCH_BOOKING', `Unknown booking: ${id}`);
  }
  if (row.status === 'cancelled') {
    throw new ApiError(409, 'CANCELLED', 'Booking is cancelled');
  }

  if (row.paid_paise + amountPaise > row.amount_paise) {
    throw new ApiError(422, 'OVERPAY', 'Payment exceeds amount due');
  }

  db.exec('BEGIN');
  try {
    db.prepare('INSERT INTO desk_payments (booking_id, amount_paise, method, created_at) VALUES (?, ?, ?, ?)').run(
      id, amountPaise, method, now
    );
    db.prepare('UPDATE bookings SET paid_paise = paid_paise + ? WHERE id = ?').run(amountPaise, id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const updated = db.prepare('SELECT * FROM bookings WHERE id = ?').get(id);
  return bookingView(updated);
}
