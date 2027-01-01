# Import notes

## 1. Result

```text
Khelbaadi register import
register rows 537
report lines 717
IMPORTED 541
DUPLICATE 17
CONFLICT_ONLINE 12
CONFLICT_REGISTER 20
PAST 73
CLOSED 11
CANCELLED 17
BAD_DATE 6
BAD_TIME 7
UNKNOWN_PITCH 5
NEEDS_PHONE 8
imported value ₹6,80,300
paid before import ₹2,32,200
```

## 2. Rows the desks must fix in the sheet

| Outcome | Rows |
| --- | --- |
| BAD_DATE | 381, 386, 399, 501, 517, 522 |
| BAD_TIME | 367, 424, 456, 470, 476, 489, 519 |
| UNKNOWN_PITCH | 383, 403, 425, 433, 478 |
| NEEDS_PHONE | 391, 429, 435, 449, 452, 454, 509, 518 |

## 3. Customers to call

| Outcome | Row | Slot | Booking keeping the slot |
| --- | --- | --- | --- |
| CONFLICT_ONLINE | 180 | VN-C2-2026-12-15-07 | KB-8WCUUQ |
| CONFLICT_ONLINE | 236 | VN-C1-2026-12-17-17 | KB-NTTCSJ |
| CONFLICT_ONLINE | 288 | VN-C2-2026-12-27-17 | KB-4QDDDW |
| CONFLICT_ONLINE | 295 | RAU-F1-2026-12-15-17 | KB-38RM4G |
| CONFLICT_ONLINE | 304 | RAU-F1-2026-12-26-17 | KB-QMTL4J |
| CONFLICT_ONLINE | 334 | RAU-C1-2026-12-17-06 | KB-7ESE66 |
| CONFLICT_ONLINE | 334 | RAU-C1-2026-12-24-06 | KB-FC79DP |
| CONFLICT_ONLINE | 349 | RAU-C1-2026-12-27-21 | KB-97E7XX |
| CONFLICT_ONLINE | 378 | RAU-C1-2026-12-28-21 | KB-F4JA79 |
| CONFLICT_ONLINE | 389 | RAU-C1-2026-12-26-20 | KB-CTNFL6 |
| CONFLICT_ONLINE | 415 | VN-C2-2026-12-22-21 | KB-DM9AHM |
| CONFLICT_ONLINE | 427 | RAU-C1-2026-12-17-17 | KB-YF79LG |
| CONFLICT_REGISTER | 20 | VN-C2-2026-12-25-13 | RG-0038-20261225-13 |
| CONFLICT_REGISTER | 22 | VN-C1-2026-12-24-19 | RG-0036-20261224-19 |
| CONFLICT_REGISTER | 118 | PL-F1-2026-12-29-07 | RG-0093-20261229-07 |
| CONFLICT_REGISTER | 134 | VN-C2-2026-12-29-22 | RG-0115-20261229-22 |
| CONFLICT_REGISTER | 172 | VN-C1-2027-01-01-21 | RG-0165-20270101-21 |
| CONFLICT_REGISTER | 175 | PL-F1-2026-12-30-18 | RG-0130-20261230-18 |
| CONFLICT_REGISTER | 216 | RAU-F1-2027-01-13-07 | RG-0057-20270113-07 |
| CONFLICT_REGISTER | 242 | VN-C1-2027-01-10-07 | RG-0234-20270110-07 |
| CONFLICT_REGISTER | 245 | VN-C1-2027-01-01-19 | RG-0250-20270101-19 |
| CONFLICT_REGISTER | 292 | VN-C2-2027-01-13-17 | RG-0277-20270113-17 |
| CONFLICT_REGISTER | 301 | VN-C2-2026-12-15-06 | RG-0180-20261215-06 |
| CONFLICT_REGISTER | 330 | VN-C2-2027-01-05-17 | RG-0323-20270105-17 |
| CONFLICT_REGISTER | 339 | VN-C2-2026-12-15-06 | RG-0180-20261215-06 |
| CONFLICT_REGISTER | 384 | RAU-F1-2026-12-23-06 | RG-0216-20261223-06 |
| CONFLICT_REGISTER | 408 | RAU-F1-2026-12-18-07 | RG-0216-20261218-07 |
| CONFLICT_REGISTER | 418 | RAU-F1-2027-01-08-06 | RG-0216-20270108-06 |
| CONFLICT_REGISTER | 477 | RAU-F1-2027-01-01-21 | RG-0373-20270101-21 |
| CONFLICT_REGISTER | 485 | RAU-F1-2027-01-06-06 | RG-0216-20270106-06 |
| CONFLICT_REGISTER | 500 | VN-C1-2026-12-28-15 | RG-0044-20261228-15 |
| CONFLICT_REGISTER | 506 | RAU-C1-2026-12-30-21 | RG-0512-20261230-21 |

## 4. Three decisions

1. **Processing order (`entered_at`, then `row_no`):** Rule 4.1 requires sorting by `entered_at` first rather than file order. That is why a later row number with an earlier `entered_at` (e.g., row 38 vs row 20) keeps the slot, and row 20 gets `CONFLICT_REGISTER`.
2. **12-hour time ranges with `am`/`pm` only at the end (`11-12 pm` vs `11-12 am`):** Rule 3.2 applies the trailing `am`/`pm` to the start hour unless that would make `start >= end`, in which case it flips the start to the other half of the day. So `11-12 pm` becomes 11:00–12:00 (1 hour), whereas `11-12 am` becomes 11:00–24:00 (13 hours, rejected as `BAD_TIME` because bookings are at most 3 hours).
3. **Advance payments on multi-hour vs repeating rows:** Rule 4.4 applies an advance sequentially across a non-repeating row's imported slots up to each slot's tariff price, while repeating rows always import with `paid_paise = 0` because academies settle monthly at the desk.

## 5. One question for the owner

If a multi-hour register row has an advance payment (e.g. `adv 500`) and its first slot is `CONFLICT_ONLINE` while its second slot is `IMPORTED`, should the advance still be applied to the second slot, or should the desk refund/hold it manually? (Right now, the code applies the advance to the row's imported slots in slot order.)
