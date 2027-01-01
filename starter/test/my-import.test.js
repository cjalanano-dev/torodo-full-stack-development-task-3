// YOUR tests. Add at least 6 tests here for rules the provided tests do not cover.
// Name each test after the rule it checks, for example "4.2 PAST beats CLOSED".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { addPayment, bookingView } from '../src/desk.js';
import { importRegister } from '../src/register/importer.js';
import { normalisePhone, parseDate, parseTimeRange } from '../src/register/parse.js';

const HEADER = 'row_no,entered_at,entered_by,venue,date,time,court,customer,phone,amount,paid,notes';

test('example: 3.1 a two-digit year means 20xx', () => {
  assert.equal(parseDate('01/01/27'), '2027-01-01');
});

test('3.2 12-1 pm is one hour starting at noon', () => {
  assert.deepEqual(parseTimeRange('12-1 pm'), [12]);
});

test('3.4 phone normalisation strips 91 prefix and spaces', () => {
  assert.equal(normalisePhone('91 98260 11001'), '9826011001');
  assert.equal(normalisePhone('098260-11001'), '9826011001');
});

test('3.6 repeat whose first date is not one of its weekdays and crosses into January', () => {
  const db = openDb(':memory:');
  // 2026-12-28 is Monday; repeat is Wed till 2027-01-06 -> 2026-12-30 and 2027-01-06
  const csv = [
    HEADER,
    '1,2026-12-10 10:00:00,vn.desk1,VN,28/12/2026,6-7 pm,Box 1,Academy,9826011001,1600,N,every Wed till 6 Jan',
  ].join('\n');
  const report = importRegister(db, csv);
  assert.deepEqual(report.map((r) => r.slotId), ['VN-C1-2026-12-30-18', 'VN-C1-2027-01-06-18']);
  assert.ok(report.every((r) => r.outcome === 'IMPORTED'));
  db.close();
});

test('4.1 same entered_at tie-broken by smaller row_no', () => {
  const db = openDb(':memory:');
  const csv = [
    HEADER,
    '20,2026-12-10 10:00:00,vn.desk1,VN,19/12/2026,6-7 pm,Box 1,Second,9826022222,1600,N,',
    '10,2026-12-10 10:00:00,vn.desk1,VN,19/12/2026,6-7 pm,Box 1,First,9826011111,1600,N,',
  ].join('\n');
  const report = importRegister(db, csv);
  assert.equal(report.find((r) => r.rowNo === 10).outcome, 'IMPORTED');
  assert.equal(report.find((r) => r.rowNo === 20).outcome, 'CONFLICT_REGISTER');
  db.close();
});

test('4.3 PAST beats CLOSED', () => {
  const db = openDb(':memory:');
  // 2026-12-14 is Monday (Palasia is closed on Mondays) AND before go-live 2026-12-15
  const csv = [
    HEADER,
    '1,2026-12-10 10:00:00,pl.desk,PL,14/12/2026,6-7 pm,,Rohan,9826011001,1600,N,',
  ].join('\n');
  const report = importRegister(db, csv);
  assert.equal(report[0].outcome, 'PAST');
  db.close();
});

test('4.3 register row with same phone as website booking is DUPLICATE', () => {
  const db = openDb(':memory:');
  db.prepare(`
    INSERT INTO bookings (ref, slot_id, pitch_id, date, hour, customer_name, phone, amount_paise, paid_paise, source, status, created_at)
    VALUES ('KB-ONLINE1', 'VN-C1-2026-12-19-18', 'VN-C1', '2026-12-19', 18, 'Rohit', '9826011001', 160000, 160000, 'online', 'booked', 1000)
  `).run();
  const csv = [
    HEADER,
    '1,2026-12-10 10:00:00,vn.desk1,VN,19/12/2026,6-7 pm,Box 1,Rohit,9826011001,1600,N,',
  ].join('\n');
  const report = importRegister(db, csv);
  assert.equal(report[0].outcome, 'DUPLICATE');
  assert.equal(report[0].bookingRef, 'KB-ONLINE1');
  db.close();
});

test('D5 payment that makes due amount exactly 0', () => {
  const db = openDb(':memory:');
  const res = db.prepare(`
    INSERT INTO bookings (ref, slot_id, pitch_id, date, hour, customer_name, phone, amount_paise, paid_paise, source, status, created_at)
    VALUES ('RG-0001-20261219-18', 'VN-C1-2026-12-19-18', 'VN-C1', '2026-12-19', 18, 'Aditi', '9826011002', 160000, 50000, 'register', 'booked', 1000)
  `).run();
  const updated = addPayment(db, Number(res.lastInsertRowid), { amountPaise: 110000, method: 'upi' }, 2000);
  assert.equal(updated.paidPaise, 160000);
  assert.equal(updated.duePaise, 0);
  db.close();
});
