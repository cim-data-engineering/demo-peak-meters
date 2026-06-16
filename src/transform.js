// Pure transforms: API response -> period-keyed totals -> year-over-year rows.
// No network or I/O here, so this is the unit that the gold-standard fixture
// test exercises. Works for day / month / year periods (month is the default).
import { tsToPeriodKey, periodLabel, comparisonKey } from './dates.js';

/**
 * Format a numeric value the way the PEAK web export does: round to 2 decimals
 * and strip trailing zeros (89927.90 -> "89927.9", 102615.58 -> "102615.58").
 * Nullish values become an empty string.
 */
export function formatNumber(value) {
  if (value === null || value === undefined || Number.isNaN(value)) return '';
  return String(Number(Number(value).toFixed(2)));
}

/**
 * Collapse the API's `meterdata_history` series into a Map of periodKey -> total.
 * Sums across series (so multiple meters/streams fold into one total). When
 * `usageSeries` is given, only the matching series is kept — the API returns
 * several series for electricity (net/export, active/reactive) and `usageSeries`
 * picks the consumption one. The period controls the bucket granularity, in `tz`.
 * @returns {{ map: Map<string, number>, unit: string|undefined }}
 */
export function seriesToPeriodMap(meterdataHistory, tz, usageSeries, period) {
  const map = new Map();
  let unit;
  for (const series of meterdataHistory || []) {
    if (usageSeries && series.data_type && series.data_type !== usageSeries) continue;
    if (!unit) unit = series.unit_name;
    for (const point of series.data || []) {
      if (point.data === null || point.data === undefined) continue;
      const key = tsToPeriodKey(point.ts, tz, period);
      map.set(key, (map.get(key) || 0) + Number(point.data));
    }
  }
  return { map, unit };
}

/**
 * Build report rows for an explicit, ordered list of period keys. Each row
 * optionally carries the same period one year earlier (year-over-year).
 * @param {Map<string, number>} map periodKey -> total
 * @param {object} opts
 * @param {string[]} opts.currentKeys ordered period keys to emit (oldest -> newest)
 * @param {boolean} opts.compare include prior-year comparison fields
 * @param {string} opts.period 'hour' | 'day' | 'month' | 'year' (for labelling)
 * @param {boolean} [opts.alignWeekdays=true] weekday-align the day/hour comparison
 * @returns {Array<object>}
 */
export function buildRows(map, { currentKeys, compare, period, alignWeekdays = true }) {
  return currentKeys.map((key) => {
    const row = {
      key,
      timestamp: periodLabel(key, period),
      value: map.has(key) ? map.get(key) : null,
    };
    if (compare) {
      const prev = comparisonKey(key, period, alignWeekdays);
      row.comparisonKey = prev;
      row.comparisonTimestamp = periodLabel(prev, period);
      row.previousValue = map.has(prev) ? map.get(prev) : null;
    }
    return row;
  });
}
