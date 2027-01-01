// Imports the desk register into the bookings table. Rules: docs/register-import-rules.md.
import { clock } from '../clock.js';
import { parseCsv } from '../csv.js';
import { weekdayOf } from '../ist.js';
import { priceFor } from '../tariff.js';
import { getPitch, makeSlotId, openHoursOf } from '../venues.js';
import { isCancelled, normalisePhone, parseDate, parsePaid, parsePitch, parseRecurrence, parseTimeRange } from './parse.js';

export const GO_LIVE = '2026-12-15';
export const OUTCOMES = ['IMPORTED', 'DUPLICATE', 'CONFLICT_ONLINE', 'CONFLICT_REGISTER', 'PAST', 'CLOSED',
  'CANCELLED', 'BAD_DATE', 'BAD_TIME', 'UNKNOWN_PITCH', 'NEEDS_PHONE'];

/** Booking reference for a slot imported from a register row: RG-0412-20261219-18 (rule 4.5). */
export function refFor(rowNo, slotId) {
  const m = /^(.+)-(\d{4})-(\d{2})-(\d{2})-(\d{2})$/.exec(slotId);
  return `RG-${String(rowNo).padStart(4, '0')}-${m[2]}${m[3]}${m[4]}-${m[5]}`;
}

/** '2026-12-31' plus 1 day -> '2027-01-01'. */
export function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Imports the register CSV text and returns the report: one entry per line of
 * output/import-report.csv, sorted by row number (rule 6):
 *   { rowNo: 901, slotId: 'VN-C1-2026-12-19-18', outcome: 'IMPORTED', bookingRef: 'RG-0901-20261219-18', note: '' }
 * A row-level outcome (CANCELLED, BAD_DATE, ...) has slotId '' and bookingRef ''.
 */
export function importRegister(db, csvText) {
  const rows = parseCsv(csvText).sort((a, b) => {
    const cmp = (a.entered_at || '').localeCompare(b.entered_at || '');
    if (cmp !== 0) return cmp;
    return Number(a.row_no) - Number(b.row_no);
  });

  const report = [];

  db.exec('BEGIN');
  try {
    const liveBySlot = new Map();
    const existingRows = db.prepare(
      `SELECT ref, slot_id, phone, source, register_row FROM bookings WHERE status = 'booked'`
    ).all();
    for (const b of existingRows) {
      liveBySlot.set(b.slot_id, b);
    }

    const insertStmt = db.prepare(`
      INSERT INTO bookings (
        ref, slot_id, pitch_id, date, hour, customer_name, phone,
        amount_paise, paid_paise, source, register_row, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'register', ?, 'booked', ?)
    `);

    const now = clock.now();

    for (const row of rows) {
      const rowNo = Number(row.row_no);

      if (isCancelled(row.notes)) {
        report.push({ rowNo, slotId: '', outcome: 'CANCELLED', bookingRef: '', note: '' });
        continue;
      }

      const startDate = parseDate(row.date);
      const recurrence = parseRecurrence(row.notes);
      if (!startDate || recurrence === 'BAD') {
        report.push({ rowNo, slotId: '', outcome: 'BAD_DATE', bookingRef: '', note: '' });
        continue;
      }

      let dates;
      if (recurrence) {
        dates = [];
        for (let d = startDate; d <= recurrence.until; d = addDays(d, 1)) {
          if (recurrence.days.includes(weekdayOf(d))) {
            dates.push(d);
          }
        }
        if (dates.length === 0) {
          report.push({ rowNo, slotId: '', outcome: 'BAD_DATE', bookingRef: '', note: '' });
          continue;
        }
      } else {
        dates = [startDate];
      }

      const hours = parseTimeRange(row.time);
      if (!hours) {
        report.push({ rowNo, slotId: '', outcome: 'BAD_TIME', bookingRef: '', note: '' });
        continue;
      }

      const pitchId = parsePitch(row.venue, row.court);
      if (!pitchId) {
        report.push({ rowNo, slotId: '', outcome: 'UNKNOWN_PITCH', bookingRef: '', note: '' });
        continue;
      }

      const phone = normalisePhone(row.phone);
      if (!phone) {
        report.push({ rowNo, slotId: '', outcome: 'NEEDS_PHONE', bookingRef: '', note: '' });
        continue;
      }

      const customerName = (row.customer || '').trim() || '(no name)';
      const paid = parsePaid(row.paid);
      let remainingAdvance = recurrence ? 0 : (paid.kind === 'advance' ? paid.paise : 0);
      const venue = getPitch(pitchId).venue;

      for (const d of dates) {
        const openHours = openHoursOf(venue, d);
        for (const h of hours) {
          const slotId = makeSlotId(pitchId, d, h);

          if (d < GO_LIVE) {
            report.push({ rowNo, slotId, outcome: 'PAST', bookingRef: '', note: '' });
            continue;
          }

          if (!openHours.includes(h)) {
            report.push({ rowNo, slotId, outcome: 'CLOSED', bookingRef: '', note: '' });
            continue;
          }

          const existing = liveBySlot.get(slotId);
          if (existing) {
            if (existing.source === 'register' && existing.register_row === rowNo) {
              report.push({ rowNo, slotId, outcome: 'IMPORTED', bookingRef: existing.ref, note: '' });
            } else if (existing.phone === phone) {
              report.push({ rowNo, slotId, outcome: 'DUPLICATE', bookingRef: existing.ref, note: '' });
            } else if (existing.source === 'online') {
              report.push({ rowNo, slotId, outcome: 'CONFLICT_ONLINE', bookingRef: existing.ref, note: '' });
            } else {
              report.push({ rowNo, slotId, outcome: 'CONFLICT_REGISTER', bookingRef: existing.ref, note: '' });
            }
            continue;
          }

          const amountPaise = priceFor(pitchId, d, h);
          let paidPaise = 0;
          if (!recurrence) {
            if (paid.kind === 'full') {
              paidPaise = amountPaise;
            } else if (paid.kind === 'advance' && remainingAdvance > 0) {
              paidPaise = Math.min(amountPaise, remainingAdvance);
              remainingAdvance -= paidPaise;
            }
          }

          const ref = refFor(rowNo, slotId);
          insertStmt.run(
            ref, slotId, pitchId, d, h, customerName, phone,
            amountPaise, paidPaise, rowNo, now
          );

          liveBySlot.set(slotId, {
            ref,
            slot_id: slotId,
            phone,
            source: 'register',
            register_row: rowNo,
          });

          report.push({ rowNo, slotId, outcome: 'IMPORTED', bookingRef: ref, note: '' });
        }
      }
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  report.sort((a, b) => a.rowNo - b.rowNo);
  return report;
}
