// Month-window helpers. All "month keys" are strings "YYYY-MM". Arithmetic on
// month keys is timezone-free; the only place we touch a timezone is when mapping
// an absolute timestamp (a data point's `ts`) to the month it falls in, and when
// deciding which month "now" is in.

const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const ymFormatterCache = new Map();
function ymFormatter(tz) {
  if (!ymFormatterCache.has(tz)) {
    ymFormatterCache.set(
      tz,
      new Intl.DateTimeFormat('en-CA', {
        year: 'numeric',
        month: '2-digit',
        timeZone: tz,
      }),
    );
  }
  return ymFormatterCache.get(tz);
}

/** Month key ("YYYY-MM") that the given instant falls into, in timezone `tz`. */
export function tsToMonthKey(ts, tz) {
  const parts = ymFormatter(tz).formatToParts(new Date(ts));
  const year = parts.find((p) => p.type === 'year').value;
  const month = parts.find((p) => p.type === 'month').value;
  return `${year}-${month}`;
}

/** The month key that "now" (an instant) falls into, in timezone `tz`. */
export function currentMonthKey(now, tz) {
  return tsToMonthKey(now, tz);
}

function keyToIndex(key) {
  const [y, m] = key.split('-').map(Number);
  return y * 12 + (m - 1);
}

function indexToKey(index) {
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${year}-${String(month).padStart(2, '0')}`;
}

/** Add `delta` months (may be negative) to a month key. */
export function addMonths(key, delta) {
  return indexToKey(keyToIndex(key) + delta);
}

/** Inclusive list of month keys from `startKey` to `endKey`. */
export function monthRange(startKey, endKey) {
  const keys = [];
  for (let i = keyToIndex(startKey); i <= keyToIndex(endKey); i++) {
    keys.push(indexToKey(i));
  }
  return keys;
}

/** Human label for a month key, e.g. "2025-06" -> "Jun 2025". */
export function monthLabelFromKey(key) {
  const [y, m] = key.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

/** First day of a month key as a local wall-clock ISO string (no offset). */
export function monthStartLocalIso(key) {
  return `${key}-01T00:00:00`;
}

// ---------------------------------------------------------------------------
// Generic period support (hour / day / month / year). Bucket keys are:
//   hour  -> "YYYY-MM-DDTHH"   day -> "YYYY-MM-DD"
//   month -> "YYYY-MM"         year -> "YYYY"
// Month is the default and the verified gold path.
//
// Comparison ("previous"): month/year use the same period one calendar year
// earlier (decrement the leading year). day/hour can additionally align by
// weekday (the PEAK `align_weekdays` option), which shifts back exactly 52 weeks
// (364 days) so the weekday — and, for hours, the time of day — is preserved.
// ---------------------------------------------------------------------------

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Canonical period name ('hour'|'day'|'month'|'year') from a friendly value. */
export function normalizePeriod(period) {
  const k = String(period ?? 'month').toLowerCase().trim();
  if (['hour', 'hourly', 'pt1h', '1 hour'].includes(k)) return 'hour';
  if (['day', 'daily', 'p1d', '1 day'].includes(k)) return 'day';
  if (['year', 'yearly', 'p1y', '1 year'].includes(k)) return 'year';
  return 'month';
}

const ymdFormatterCache = new Map();
function ymdFormatter(tz) {
  if (!ymdFormatterCache.has(tz)) {
    ymdFormatterCache.set(
      tz,
      new Intl.DateTimeFormat('en-CA', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        timeZone: tz,
      }),
    );
  }
  return ymdFormatterCache.get(tz);
}

function ymdPartsInTz(ts, tz) {
  const parts = ymdFormatter(tz).formatToParts(new Date(ts));
  const get = (t) => parts.find((p) => p.type === t).value;
  return { y: get('year'), m: get('month'), d: get('day') };
}

const ymdhFormatterCache = new Map();
function ymdhFormatter(tz) {
  if (!ymdhFormatterCache.has(tz)) {
    ymdhFormatterCache.set(
      tz,
      new Intl.DateTimeFormat('en-CA', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        hourCycle: 'h23',
        timeZone: tz,
      }),
    );
  }
  return ymdhFormatterCache.get(tz);
}

function ymdhPartsInTz(ts, tz) {
  const parts = ymdhFormatter(tz).formatToParts(new Date(ts));
  const get = (t) => parts.find((p) => p.type === t).value;
  return {
    y: get('year'),
    m: get('month'),
    d: get('day'),
    h: get('hour').padStart(2, '0'),
  };
}

/** Bucket key for an instant in `tz`, at the given period granularity. */
export function tsToPeriodKey(ts, tz, period) {
  switch (normalizePeriod(period)) {
    case 'hour': {
      const { y, m, d, h } = ymdhPartsInTz(ts, tz);
      return `${y}-${m}-${d}T${h}`;
    }
    case 'day': {
      const { y, m, d } = ymdPartsInTz(ts, tz);
      return `${y}-${m}-${d}`;
    }
    case 'year':
      return ymdPartsInTz(ts, tz).y;
    default: {
      const { y, m } = ymdPartsInTz(ts, tz);
      return `${y}-${m}`;
    }
  }
}

/** Weekday abbreviation ("Sun".."Sat") for a calendar date. */
function weekdayOf(y, m, d) {
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/**
 * Human label for a period key:
 *   hour  -> "Tue 09-Jun-2026 00:00"   day -> "Sun 01-06-2025"
 *   month -> "Jun 2025"                year -> "2025"
 */
export function periodLabel(key, period) {
  switch (normalizePeriod(period)) {
    case 'hour': {
      const [date, h] = key.split('T');
      const [y, m, d] = date.split('-');
      const wd = weekdayOf(Number(y), Number(m), Number(d));
      return `${wd} ${d}-${MONTHS[Number(m) - 1]}-${y} ${h}:00`;
    }
    case 'day': {
      const [y, m, d] = key.split('-');
      const wd = weekdayOf(Number(y), Number(m), Number(d));
      return `${wd} ${d}-${m}-${y}`;
    }
    case 'year':
      return key;
    default: {
      const [y, m] = key.split('-');
      return `${MONTHS[Number(m) - 1]} ${y}`;
    }
  }
}

/** Same period one calendar year earlier — decrement the leading year. */
export function previousYearKey(key) {
  const parts = key.split('-');
  parts[0] = String(Number(parts[0]) - 1);
  return parts.join('-');
}

// Step calendar days at noon UTC to sidestep DST/offset edge cases.
const DAY_MS = 24 * 60 * 60 * 1000;
function ymdToNoonUtc(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return Date.UTC(y, m - 1, d, 12);
}
function noonUtcToYmd(ms) {
  const dt = new Date(ms);
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${dt.getUTCFullYear()}-${m}-${d}`;
}

/** Shift a day key "YYYY-MM-DD" by whole days. */
export function shiftDayKey(dayKey, deltaDays) {
  return noonUtcToYmd(ymdToNoonUtc(dayKey) + deltaDays * DAY_MS);
}

/** Shift an hour key "YYYY-MM-DDTHH" by whole days, preserving the hour. */
export function shiftHourKey(hourKey, deltaDays) {
  const [date, h] = hourKey.split('T');
  return `${shiftDayKey(date, deltaDays)}T${h}`;
}

/**
 * The comparison key ("previous") for a period key.
 *   month/year: same period one calendar year earlier.
 *   day/hour:   weekday-aligned -> shift back 52 weeks (364 days); otherwise
 *               one calendar year earlier.
 */
export function comparisonKey(key, period, alignWeekdays = true) {
  const p = normalizePeriod(period);
  if (alignWeekdays && p === 'day') return shiftDayKey(key, -364);
  if (alignWeekdays && p === 'hour') return shiftHourKey(key, -364);
  return previousYearKey(key);
}

/** Inclusive list of day keys "YYYY-MM-DD" from `startYmd` to `endYmd`. */
export function dayRange(startYmd, endYmd) {
  const keys = [];
  const end = ymdToNoonUtc(endYmd);
  for (let t = ymdToNoonUtc(startYmd); t <= end; t += DAY_MS) {
    keys.push(noonUtcToYmd(t));
  }
  return keys;
}

/** Inclusive list of hour keys "YYYY-MM-DDTHH" across the day range. */
export function hourRange(startYmd, endYmd) {
  const keys = [];
  for (const day of dayRange(startYmd, endYmd)) {
    for (let h = 0; h < 24; h += 1) keys.push(`${day}T${String(h).padStart(2, '0')}`);
  }
  return keys;
}

/** Last calendar day ("YYYY-MM-DD") of a month key. */
export function lastDayOfMonth(monthKey) {
  return noonUtcToYmd(ymdToNoonUtc(`${addMonths(monthKey, 1)}-01`) - DAY_MS);
}

/** Ordered current-period keys covering the inclusive month range. */
export function periodKeysInMonthRange(period, firstMonthKey, lastMonthKey) {
  switch (normalizePeriod(period)) {
    case 'day':
      return dayRange(`${firstMonthKey}-01`, lastDayOfMonth(lastMonthKey));
    case 'year': {
      const y0 = Number(firstMonthKey.slice(0, 4));
      const y1 = Number(lastMonthKey.slice(0, 4));
      const out = [];
      for (let y = y0; y <= y1; y += 1) out.push(String(y));
      return out;
    }
    default:
      return monthRange(firstMonthKey, lastMonthKey);
  }
}

// The API's aggregate_period is a Postgres/ISO-8601 interval. It rejects
// friendly forms like "1 month" / "month", so we map the common ones to ISO
// duration strings ("P1M" etc). Unknown values pass through unchanged, letting
// advanced callers supply a raw interval (e.g. "P1M", "1 mon", "P1D").
// Verified against the API: P1D, P1M, P1Y work with month-aligned windows.
// (Weekly intervals exist but require a week-aligned start, so we don't expose a
// friendly alias for them — pass a raw interval if you need one.)
const PERIOD_TO_INTERVAL = {
  hour: 'PT1H',
  hourly: 'PT1H',
  '1 hour': 'PT1H',
  day: 'P1D',
  daily: 'P1D',
  '1 day': 'P1D',
  month: 'P1M',
  monthly: 'P1M',
  '1 month': 'P1M',
  year: 'P1Y',
  yearly: 'P1Y',
  '1 year': 'P1Y',
};

export function toAggregateInterval(period) {
  if (period === undefined || period === null) return period;
  const key = String(period).toLowerCase().trim();
  return PERIOD_TO_INTERVAL[key] || period;
}
