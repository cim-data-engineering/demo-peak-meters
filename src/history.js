// High-level orchestration: given a site, fetch aggregated meter history and
// return structured year-over-year rows ready for CSV rendering.
import { apiGet } from './client.js';
import { getSiteTimezone } from './meters.js';
import {
  addMonths,
  currentMonthKey,
  monthStartLocalIso,
  toAggregateInterval,
  normalizePeriod,
  periodKeysInMonthRange,
  tsToPeriodKey,
  shiftDayKey,
  hourRange,
  comparisonKey,
} from './dates.js';
import { buildRows, seriesToPeriodMap } from './transform.js';

// The "usage" (consumption) data series for each utility. Electricity reports
// several series (net/export, active/reactive); the usage figure is the net
// active energy, `active_net` (kWh). Other utilities report a single usage
// series. (Only Electricity is verified against the PEAK web export.)
const USAGE_SERIES = {
  Electricity: 'active_net',
  Gas: 'active_net',
  Water: 'active_net',
};

function usageSeries(utilityType) {
  return USAGE_SERIES[utilityType] || 'active_net';
}

/**
 * Resolve the reporting window for a period. Hour uses a day-based window
 * ("last N days", optionally including today); day/month/year use a month-based
 * window ("last N complete months").
 *
 * Returns the ordered current-period keys plus a list of `queries` (each a
 * period-aligned local start/end). Hourly is split into a small current query
 * and a small comparison query — a single continuous span over the comparison
 * lookback would be ~370 days of hourly data and times the gateway out. All
 * keys/timestamps are in the site timezone `tz`.
 */
export function resolveWindow({ period, months, days, includeToday, compare, alignWeekdays, reference, tz }) {
  if (period === 'hour') {
    const todayKey = tsToPeriodKey(reference, tz, 'day');
    const endDay = includeToday ? todayKey : shiftDayKey(todayKey, -1);
    const startDay = shiftDayKey(endDay, -days);
    const currentKeys = hourRange(startDay, endDay);
    const queries = [
      { localStartTs: `${startDay}T00:00:00`, localEndTs: `${shiftDayKey(endDay, 1)}T00:00:00` },
    ];
    if (compare) {
      // Tight comparison window: the day span the comparison hour keys fall in.
      const compDays = currentKeys.map((k) => comparisonKey(k, 'hour', alignWeekdays).split('T')[0]);
      const compStart = compDays.reduce((a, b) => (a < b ? a : b));
      const compEnd = compDays.reduce((a, b) => (a > b ? a : b));
      queries.push({
        localStartTs: `${compStart}T00:00:00`,
        localEndTs: `${shiftDayKey(compEnd, 1)}T00:00:00`,
      });
    }
    return { currentKeys, queries };
  }

  // Month-based window: the `months` most recent complete months. A single
  // continuous query (with the 12-month comparison lookback folded into the
  // start) is small enough here — even daily over 24 months is ~730 points.
  const lastMonthKey = addMonths(currentMonthKey(reference, tz), -1);
  const firstMonthKey = addMonths(lastMonthKey, -(months - 1));
  const queryStartKey = addMonths(firstMonthKey, compare ? -12 : 0);
  const queryEndKey = addMonths(lastMonthKey, 1); // exclusive-ish upper bound
  const currentKeys = periodKeysInMonthRange(period, firstMonthKey, lastMonthKey);

  // The API rejects bounds not aligned to the aggregate period: month start
  // satisfies day & month; year needs Jan 1 (widen to whole calendar years).
  let localStartTs;
  let localEndTs;
  if (period === 'year') {
    localStartTs = `${Number(queryStartKey.slice(0, 4))}-01-01T00:00:00`;
    localEndTs = `${Number(lastMonthKey.slice(0, 4)) + 1}-01-01T00:00:00`;
  } else {
    localStartTs = monthStartLocalIso(queryStartKey);
    localEndTs = monthStartLocalIso(queryEndKey);
  }
  return { currentKeys, queries: [{ localStartTs, localEndTs }] };
}

/**
 * Fetch aggregated meter history for a site.
 *
 * Defaults reproduce the PEAK web "Electricity / reportable / monthly /
 * last 12 months / compare to previous year" export.
 *
 * @param {object} opts
 * @param {number|string} opts.siteId                 required
 * @param {string}  [opts.utilityType="Electricity"]  Gas | Water | Electricity
 * @param {string}  [opts.aggregatePeriod="month"]    day | month | year (bucket size)
 * @param {string}  [opts.aggregateEntity="site"]     stream | meter | site | all
 * @param {string}  [opts.meters="reportable"]        all | reportable
 * @param {number}  [opts.months=12]                  reporting window length, in months
 * @param {boolean} [opts.compare=true]               include prior-year columns
 * @param {string}  [opts.periodTimestamp="period-start"]
 * @param {string}  [opts.timezone]                   override site timezone
 * @param {Date|string|number} [opts.now]             override "now" (for tests)
 * @param {boolean} [opts.includeRaw=false]           include raw API json in result
 * @returns {Promise<{siteId, utilityType, timezone, unit, months, compare, rows, raw?}>}
 */
export async function getAggregatedMeterHistory({
  siteId,
  utilityType = 'Electricity',
  aggregatePeriod = 'month',
  aggregateEntity = 'site',
  meters = 'reportable',
  months = 12,
  days = 7,
  includeToday = true,
  compare = true,
  alignWeekdays = true,
  periodTimestamp = 'period-start',
  timezone,
  now,
  includeRaw = false,
} = {}) {
  if (siteId === undefined || siteId === null || siteId === '') {
    throw new Error('siteId is required');
  }

  const period = normalizePeriod(aggregatePeriod);
  const dataType = usageSeries(utilityType); // the usage series for this utility
  const tz = timezone || (await getSiteTimezone(siteId));
  const reference = now ? new Date(now) : new Date();

  const { currentKeys, queries } = resolveWindow({
    period,
    months,
    days,
    includeToday,
    compare,
    alignWeekdays,
    reference,
    tz,
  });

  const baseParams = {
    site_id: siteId,
    utility_type: utilityType,
    aggregate_period: toAggregateInterval(aggregatePeriod),
    aggregate_entity: aggregateEntity,
    meters,
    result_types: 'data',
    period_timestamp: periodTimestamp,
  };
  if (dataType) baseParams.data_type = dataType;

  // Fetch each query window and fold all series into one periodKey -> total map.
  // Windows don't overlap in keys, so the merge is a simple union.
  const map = new Map();
  let unit;
  const raw = [];
  for (const q of queries) {
    const json = await apiGet('/meterdata/history', {
      ...baseParams,
      local_start_ts: q.localStartTs,
      local_end_ts: q.localEndTs,
    });
    if (includeRaw) raw.push(json);
    const fetched = seriesToPeriodMap(json?.data?.meterdata_history, tz, dataType, period);
    if (!unit) unit = fetched.unit;
    for (const [k, v] of fetched.map) map.set(k, (map.get(k) || 0) + v);
  }

  const rows = buildRows(map, { currentKeys, compare, period, alignWeekdays });

  const result = {
    siteId: Number(siteId),
    utilityType,
    timezone: tz,
    unit: unit || 'kWh',
    period,
    months,
    compare,
    alignWeekdays,
    rows,
  };
  if (includeRaw) result.raw = raw;
  return result;
}
