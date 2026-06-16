// END-TO-END test: fetch real meter history from the PEAK API for the three
// aggregate intervals (monthly / daily / hourly) and validate the SHAPE of the
// output — not exact numbers.
//
// Rationale: numeric values can change if the platform backfills/revises
// historical data, so asserting exact values would make this test flaky. The
// timestamp labels, on the other hand, are derived purely from the requested
// window (not from live data), so they're safe to pin. We therefore check:
//   - the result envelope (unit, timezone, period, row count)
//   - the CSV header and the first/last timestamp (pins the window)
//   - every label's format and the year-over-year alignment of the comparison
//   - that values are numeric-or-blank, and that the grid is mostly populated
//
// `now` is pinned to the export date (16 Jun 2026) so windows are deterministic.
// Auto-skipped when .env has no credentials. Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { hasCredentials } from '../src/config.js';
import { getAggregatedMeterHistory } from '../src/history.js';
import { toCsv } from '../src/csv.js';

const SITE = 786;
const NOW = '2026-06-16T03:00:00Z'; // ~13:00 Melbourne, 16 Jun 2026
const TZ = 'Australia/Melbourne';
const HEADER =
  'Timestamp (Australia/Melbourne),All Usage kWh,' +
  'Comparison Timestamp (Australia/Melbourne),All Usage (Previous) kWh';
const skip = hasCredentials() ? false : 'no credentials in .env';

// A cell is either empty (not-yet-ingested) or a number with up to 2 decimals.
const NUMERIC_OR_BLANK = /^(\d+(\.\d{1,2})?)?$/;
const WD = '(Mon|Tue|Wed|Thu|Fri|Sat|Sun)';
const LABEL = {
  month: /^[A-Z][a-z]{2} \d{4}$/, //                Jun 2025
  day: new RegExp(`^${WD} \\d{2}-\\d{2}-\\d{4}$`), // Sun 01-06-2025
  hour: new RegExp(`^${WD} \\d{2}-[A-Z][a-z]{2}-\\d{4} \\d{2}:00$`), // Tue 09-Jun-2026 00:00
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_MS = 24 * 60 * 60 * 1000;

// Parse a day label "Sun 01-06-2025" -> epoch ms (UTC).
function dayLabelToMs(label) {
  const [d, m, y] = label.split(' ')[1].split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}
// Parse an hour label "Tue 09-Jun-2026 00:00" -> epoch ms (UTC).
function hourLabelToMs(label) {
  const [, dmy, hm] = label.split(' ');
  const [d, mon, y] = dmy.split('-');
  return Date.UTC(Number(y), MONTHS.indexOf(mon), Number(d), Number(hm.split(':')[0]));
}

function csvLines(result) {
  return toCsv(result.rows, {
    tz: result.timezone,
    unit: result.unit,
    valueLabel: 'All Usage',
    compare: result.compare,
  })
    .replace(/\n$/, '')
    .split('\n');
}

// Verify the comparison label is the correct year-over-year of the current label.
function assertAligned(period, cur, cmp) {
  if (period === 'month') {
    // calendar comparison: same month name, one year earlier
    const [cm, cy] = cur.split(' ');
    const [pm, py] = cmp.split(' ');
    assert.equal(pm, cm, `month name preserved (${cur} vs ${cmp})`);
    assert.equal(Number(py), Number(cy) - 1, `year-1 (${cur} vs ${cmp})`);
  } else if (period === 'day') {
    // align_weekdays: same weekday, exactly 52 weeks (364 days) earlier
    assert.equal(cmp.split(' ')[0], cur.split(' ')[0], `weekday preserved (${cur} vs ${cmp})`);
    assert.equal((dayLabelToMs(cur) - dayLabelToMs(cmp)) / DAY_MS, 364, `-364d (${cur} vs ${cmp})`);
  } else {
    // hour: same weekday and time of day, exactly 364 days earlier
    assert.equal(cmp.split(' ')[0], cur.split(' ')[0], `weekday preserved (${cur} vs ${cmp})`);
    assert.equal(cur.slice(-5), cmp.slice(-5), `hour preserved (${cur} vs ${cmp})`);
    assert.equal((hourLabelToMs(cur) - hourLabelToMs(cmp)) / DAY_MS, 364, `-364d (${cur} vs ${cmp})`);
  }
}

async function fetchAndCheck({ period, expectedRows, firstLabel, lastLabel, opts = {} }) {
  const result = await getAggregatedMeterHistory({
    siteId: SITE,
    aggregatePeriod: period,
    now: NOW,
    ...opts,
  });

  // Envelope
  assert.equal(result.unit, 'kWh');
  assert.equal(result.timezone, TZ);
  assert.equal(result.period, period);
  assert.equal(result.compare, true);
  assert.equal(result.rows.length, expectedRows);

  const lines = csvLines(result);
  assert.equal(lines[0], HEADER, 'header');
  assert.equal(lines.length, expectedRows + 1, 'header + rows');

  let populated = 0;
  for (let i = 1; i < lines.length; i += 1) {
    const f = lines[i].split(',');
    assert.equal(f.length, 4, `4 columns @row ${i}`);
    const [ts, value, cmpTs, prev] = f;

    assert.match(ts, LABEL[period], `current label @row ${i}`);
    assert.match(cmpTs, LABEL[period], `comparison label @row ${i}`);
    assertAligned(period, ts, cmpTs);

    assert.match(value, NUMERIC_OR_BLANK, `current value shape @row ${i}: "${value}"`);
    assert.match(prev, NUMERIC_OR_BLANK, `previous value shape @row ${i}: "${prev}"`);
    if (value !== '') populated += 1;
  }

  // Window is pinned by first/last labels (deterministic from `now`).
  assert.equal(lines[1].split(',')[0], firstLabel, 'first timestamp');
  assert.equal(lines.at(-1).split(',')[0], lastLabel, 'last timestamp');

  // Sanity: we actually received data, not an all-blank grid.
  assert.ok(
    populated >= Math.floor(expectedRows / 2),
    `expected mostly-populated current values, got ${populated}/${expectedRows}`,
  );
}

test('e2e monthly: last 12 months has the right shape', { skip }, async () => {
  await fetchAndCheck({
    period: 'month',
    expectedRows: 12,
    firstLabel: 'Jun 2025',
    lastLabel: 'May 2026',
  });
});

test('e2e daily: last 12 months has the right shape', { skip }, async () => {
  await fetchAndCheck({
    period: 'day',
    expectedRows: 365,
    firstLabel: 'Sun 01-06-2025',
    lastLabel: 'Sun 31-05-2026',
  });
});

test('e2e hourly: last 7 days has the right shape', { skip }, async () => {
  await fetchAndCheck({
    period: 'hour',
    expectedRows: 192, // 8 days * 24h (last 7 days + today)
    firstLabel: 'Tue 09-Jun-2026 00:00',
    lastLabel: 'Tue 16-Jun-2026 23:00',
  });
});
