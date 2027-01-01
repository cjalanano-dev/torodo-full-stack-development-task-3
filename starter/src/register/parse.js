// Reading the messy cells of the desk register. Rules: docs/register-import-rules.md, section 3.
// Every function returns null (or false) when the text cannot be read. None of them throw.
// The examples in test/parse.test.js show exactly what each function must return.
export { normalisePhone } from '../phone.js';

const MONTHS = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

function makeValidDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return null;
  }
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

function parseYear(yStr) {
  if (!yStr) return null;
  const n = Number(yStr);
  if (!Number.isInteger(n)) return null;
  return yStr.length === 2 ? 2000 + n : n;
}

function defaultYearForMonth(month) {
  if (month === 12) return 2026;
  if (month === 1) return 2027;
  return null;
}

/**
 * Rule 3.1. Returns 'YYYY-MM-DD' or null.
 * '19/12/2026', '19/12/26', '19-12-2026', '2026-12-19', '19 Dec', 'Dec 19', '19-Dec-26' -> '2026-12-19'
 * The day always comes first in number dates. No year: December is 2026, January is 2027.
 */
export function parseDate(text) {
  if (typeof text !== 'string') return null;
  const s = text.trim().toLowerCase();
  if (!s) return null;

  // ISO: YYYY-MM-DD
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) {
    return makeValidDate(Number(m[1]), Number(m[2]), Number(m[3]));
  }

  // day/month/year or day-month-year (2 or 4 digit year)
  m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/);
  if (m) {
    return makeValidDate(parseYear(m[3]), Number(m[2]), Number(m[1]));
  }

  // day and month name, optional year: '19 Dec', '19-Dec-26', '5 December 2027'
  m = s.match(/^(\d{1,2})[\s-]+([a-z]+)(?:[\s-]+(\d{2}|\d{4}))?$/);
  if (m) {
    const month = MONTHS[m[2]];
    if (!month) return null;
    const year = m[3] ? parseYear(m[3]) : defaultYearForMonth(month);
    if (!year) return null;
    return makeValidDate(year, month, Number(m[1]));
  }

  // month name and day, optional year: 'Dec 19', 'January 2'
  m = s.match(/^([a-z]+)[\s-]+(\d{1,2})(?:[\s-]+(\d{2}|\d{4}))?$/);
  if (m) {
    const month = MONTHS[m[1]];
    if (!month) return null;
    const year = m[3] ? parseYear(m[3]) : defaultYearForMonth(month);
    if (!year) return null;
    return makeValidDate(year, month, Number(m[2]));
  }

  return null;
}

function parseTimeSide(side) {
  const m = side.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
  if (!m) return null;
  const hour = Number(m[1]);
  if (m[2] !== undefined && m[2] !== '00') return null;
  const ampm = m[3] || null;
  if (ampm) {
    if (hour < 1 || hour > 12) return null;
  } else {
    if (hour < 0 || hour > 24) return null;
  }
  return { hour, ampm };
}

function to24h(hour, ampm, isEnd) {
  if (!ampm) return hour;
  if (ampm === 'am') {
    if (hour === 12) return isEnd ? 24 : 0;
    return hour;
  }
  // pm
  return hour === 12 ? 12 : hour + 12;
}

/**
 * Rule 3.2. Returns the start hours of the one-hour slots, or null.
 * '6-7 pm' -> [18], '7 to 9 PM' -> [19, 20], '11pm-12am' -> [23], '18:00-20:00' -> [18, 19],
 * '7-8' -> [7] (no am/pm means the 24-hour clock), '6 pm' -> [18] (one hour).
 */
export function parseTimeRange(text) {
  if (typeof text !== 'string') return null;
  let s = text.trim().toLowerCase();
  if (!s) return null;

  s = s.replace(/\bnoon\b/g, 'pm');
  // Normalize separators: 'to', '-', '–', '—'
  const parts = s.split(/\s*(?:\bto\b|[-–—])\s*/);
  if (parts.length > 2) return null;

  const startRaw = parseTimeSide(parts[0]);
  if (!startRaw) return null;

  if (parts.length === 1) {
    const startHour = to24h(startRaw.hour, startRaw.ampm, false);
    if (startHour < 0 || startHour >= 24) return null;
    return [startHour];
  }

  const endRaw = parseTimeSide(parts[1]);
  if (!endRaw) return null;

  let startHour;
  let endHour;

  if (!startRaw.ampm && !endRaw.ampm) {
    startHour = startRaw.hour;
    endHour = endRaw.hour;
  } else if (startRaw.ampm && endRaw.ampm) {
    startHour = to24h(startRaw.hour, startRaw.ampm, false);
    endHour = to24h(endRaw.hour, endRaw.ampm, true);
  } else if (!startRaw.ampm && endRaw.ampm) {
    endHour = to24h(endRaw.hour, endRaw.ampm, true);
    const sameAmPmStart = to24h(startRaw.hour, endRaw.ampm, false);
    if (sameAmPmStart < endHour) {
      startHour = sameAmPmStart;
    } else {
      const otherAmPm = endRaw.ampm === 'am' ? 'pm' : 'am';
      startHour = to24h(startRaw.hour, otherAmPm, false);
    }
  } else {
    // startRaw.ampm && !endRaw.ampm
    if (endRaw.hour < 1 || endRaw.hour > 12) return null;
    startHour = to24h(startRaw.hour, startRaw.ampm, false);
    endHour = to24h(endRaw.hour, startRaw.ampm, true);
  }

  if (startHour < 0 || endHour > 24 || startHour >= endHour) return null;
  if (endHour - startHour > 3) return null;

  const hours = [];
  for (let h = startHour; h < endHour; h++) {
    hours.push(h);
  }
  return hours;
}

function normToken(s) {
  return (s || '').toLowerCase().replace(/[\s._-]+/g, '');
}

/** Rule 3.3. ('Vijay Nagar', 'box-1') -> 'VN-C1'. Null for an unknown venue or court. */
export function parsePitch(venueText, courtText) {
  const v = normToken(venueText);
  const c = normToken(courtText);

  if (v === 'vn' || v === 'vijaynagar') {
    if (['box1', 'b1', 'c1', 'cricket1', 'cricketbox1'].includes(c)) return 'VN-C1';
    if (['box2', 'b2', 'c2', 'cricket2', 'cricketbox2'].includes(c)) return 'VN-C2';
    return null;
  }

  if (v === 'rau') {
    if (['cricket', 'box', 'c1', 'cricketbox', 'boxcricket'].includes(c)) return 'RAU-C1';
    if (['football', 'fb', 'futsal', '5s', '5aside', 'f1'].includes(c)) return 'RAU-F1';
    return null;
  }

  if (v === 'pl' || v === 'palasia') {
    if (['', 'rooftop', 'terrace', 'football', 'f1', 'fb'].includes(c)) return 'PL-F1';
    return null;
  }

  return null;
}

/** Rule 3.5. True for 'cancelled', 'CXL', 'shifted to 24 Dec'. False for 'shifted from 19th'. */
export function isCancelled(notes) {
  if (typeof notes !== 'string') return false;
  const s = notes.toLowerCase();
  if (/\bcancel[a-z]*\b/.test(s)) return true;
  if (/\bcxl\b/.test(s)) return true;
  if (/\bshifted\s+to\b/.test(s)) return true;
  return false;
}

const WEEKDAYS = [
  ['Mon', 'monday'],
  ['Tue', 'tuesday'],
  ['Wed', 'wednesday'],
  ['Thu', 'thursday'],
  ['Fri', 'friday'],
  ['Sat', 'saturday'],
  ['Sun', 'sunday'],
];

function matchWeekday(token) {
  if (token.length < 3) return null;
  for (const [abbr, full] of WEEKDAYS) {
    if (full.startsWith(token)) return abbr;
  }
  return null;
}

/**
 * Rule 3.6. 'every Tue & Thu till 28 Jan' -> { days: ['Tue', 'Thu'], until: '2027-01-28' }.
 * null when the note has no every/weekly phrase; the text 'BAD' when it has one that cannot be read.
 */
export function parseRecurrence(notes) {
  if (typeof notes !== 'string') return null;
  const s = notes.trim();
  if (!/\b(every|weekly)\b/i.test(s)) return null;

  const m = s.match(/\b(?:every|weekly)\s+(.+?)\s+\btill\s+(.+)$/i);
  if (!m) return 'BAD';

  const daysPart = m[1].trim();
  const untilPart = m[2].trim();

  const until = parseDate(untilPart);
  if (!until) return 'BAD';

  const tokens = daysPart
    .toLowerCase()
    .split(/[\s,&/]+/)
    .filter((t) => t && t !== 'and');

  if (tokens.length === 0) return 'BAD';

  const days = [];
  for (const t of tokens) {
    const day = matchWeekday(t);
    if (!day) return 'BAD';
    if (!days.includes(day)) days.push(day);
  }

  return { days, until };
}

/**
 * Rule 3.7. Returns { kind: 'full' | 'advance' | 'none', paise }.
 * 'Y', 'paid', 'PAID (UPI)' -> full; 'adv 500', '₹300 adv' -> advance (50000 / 30000 paise); anything else -> none.
 */
export function parsePaid(text) {
  if (typeof text !== 'string') return { kind: 'none', paise: 0 };
  const s = text.trim().toLowerCase();
  if (!s || ['n', 'no', 'pending', 'not paid', 'unpaid', '-'].includes(s)) {
    return { kind: 'none', paise: 0 };
  }

  // Advance: contains adv or advance next to an amount
  if (/\badv(?:ance)?\b/.test(s)) {
    const numMatch = s.match(/(\d[\d,]*)/);
    if (numMatch) {
      const rupees = Number(numMatch[1].replace(/,/g, ''));
      if (Number.isFinite(rupees) && rupees > 0) {
        return { kind: 'advance', paise: rupees * 100 };
      }
    }
  }

  // Paid in full: starts with y, yes, paid, full, done
  if (/^(y|yes|paid|full|done)\b/.test(s)) {
    return { kind: 'full', paise: 0 };
  }

  return { kind: 'none', paise: 0 };
}
