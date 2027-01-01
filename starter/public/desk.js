// Front-desk day sheet. Talks to the API in docs/desk-rules.md (section D6).
import { formatHour, formatRupees } from './format.js';

const $ = (id) => document.getElementById(id);
const els = {
  pick: $('pick'), venue: $('venue'), date: $('date'), print: $('print'), title: $('title'), status: $('status'),
  totals: $('totals'), thead: document.querySelector('#sheet thead'), tbody: document.querySelector('#sheet tbody'),
  payDialog: $('pay-dialog'), payForm: $('pay-form'), paySummary: $('pay-summary'), payAmount: $('pay-amount'),
  payError: $('pay-error'), payCancel: $('pay-cancel'),
};
let paying = null;

async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(data?.error?.message || `Request failed (${res.status})`);
  return data;
}

const el = (tag, attrs = {}, ...children) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const c of children) if (c !== null && c !== undefined) node.append(c);
  return node;
};

function renderTotals(t) {
  els.totals.replaceChildren(
    el('div', { class: 'stat' }, el('span', {}, 'Bookings'), el('strong', {}, String(t.bookings))),
    el('div', { class: 'stat' }, el('span', {}, 'Arrived'), el('strong', {}, String(t.arrived))),
    el('div', { class: 'stat' }, el('span', {}, 'No-show'), el('strong', {}, String(t.noShow))),
    el('div', { class: 'stat' }, el('span', {}, 'Value'), el('strong', {}, formatRupees(t.amountPaise))),
    el('div', { class: 'stat' }, el('span', {}, 'Paid'), el('strong', {}, formatRupees(t.paidPaise))),
    el('div', { class: 'stat' }, el('span', {}, 'Still due'), el('strong', {}, formatRupees(t.duePaise))),
  );
}

function bookingCell(b) {
  const buttons = [
    el('button', { type: 'button', onclick: () => checkin(b, 'arrived') }, 'Arrived'),
    el('button', { type: 'button', onclick: () => checkin(b, 'no_show') }, 'No-show'),
  ];
  if (b.checkin) {
    buttons.push(el('button', { type: 'button', onclick: () => checkin(b, null) }, 'Undo'));
  }
  if (b.duePaise > 0) {
    buttons.push(el('button', { type: 'button', onclick: () => openPayment(b) }, 'Take payment'));
  }

  return el(
    'div',
    { class: `booking ${b.checkin ? `is-${b.checkin}` : ''}` },
    el('div', { class: 'booking-head' },
      el('strong', {}, b.name),
      el('span', { class: `badge badge-${b.source}` }, b.source),
    ),
    el('div', { class: 'meta' }, `Phone ending ${b.phoneLast4}`),
    el('div', { class: 'money' },
      `Amt ${formatRupees(b.amountPaise)} · Paid ${formatRupees(b.paidPaise)} · `,
      el('strong', {}, `Due ${formatRupees(b.duePaise)}`),
    ),
    b.checkin ? el('div', { class: 'checkin-state' }, `Check-in: ${b.checkin.replace('_', '-')}`) : null,
    el('div', { class: 'actions no-print' }, ...buttons),
  );
}

function renderSheet(day) {
  els.title.textContent = `${day.venue.name} - ${day.weekday} ${day.date}`;
  els.status.textContent = day.closed ? 'Closed on this day.' : '';
  renderTotals(day.totals);

  if (day.closed) {
    els.thead.replaceChildren();
    els.tbody.replaceChildren();
    return;
  }

  els.thead.replaceChildren(
    el('tr', {},
      el('th', {}, 'Time'),
      ...day.pitches.map((p) => el('th', {}, p.name)),
    ),
  );

  els.tbody.replaceChildren(
    ...day.rows.map((row) =>
      el('tr', {},
        el('th', { scope: 'row' }, `${formatHour(row.start)} - ${formatHour(row.end)}`),
        ...row.cells.map((cell) =>
          el('td', { class: cell ? '' : 'free' }, cell ? bookingCell(cell) : 'free')
        ),
      )
    ),
  );
}

async function loadDay() {
  const params = new URLSearchParams({ venue: els.venue.value, date: els.date.value });
  history.replaceState(null, '', `?${params}`);
  els.status.textContent = 'Loading...';
  try {
    renderSheet(await api('GET', `/api/desk/day?${params}`));
  } catch (err) {
    els.status.textContent = err.message;
  }
}

async function checkin(b, status) {
  try {
    await api('POST', `/api/desk/bookings/${b.id}/checkin`, { status });
    await loadDay();
  } catch (err) {
    els.status.textContent = err.message;
  }
}

function openPayment(b) {
  paying = b;
  els.paySummary.textContent = `${b.name} (${b.ref}) — Due: ${formatRupees(b.duePaise)}`;
  els.payAmount.value = String(Math.round(b.duePaise / 100));
  els.payAmount.max = String(Math.round(b.duePaise / 100));
  els.payError.textContent = '';
  els.payDialog.showModal();
}

els.payForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!paying) return;
  const amountPaise = Math.round(Number(els.payAmount.value) * 100);
  const method = els.payForm.elements.method.value;
  try {
    await api('POST', `/api/desk/bookings/${paying.id}/payments`, { amountPaise, method });
    els.payDialog.close();
    paying = null;
    await loadDay();
  } catch (err) {
    els.payError.textContent = err.message;
  }
});
els.payCancel.addEventListener('click', () => els.payDialog.close());
els.pick.addEventListener('submit', (event) => { event.preventDefault(); loadDay(); });
els.print.addEventListener('click', () => window.print());

const { venues } = await api('GET', '/api/venues');
for (const v of venues) els.venue.append(el('option', { value: v.id }, v.name));
const params = new URLSearchParams(location.search);
els.venue.value = params.get('venue') || 'VN';
els.date.value = params.get('date') || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
loadDay();
