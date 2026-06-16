// Render report rows as CSV matching the PEAK web export format.
//
// Gold header (compare mode):
//   Timestamp (<tz>),<label> <unit>,Comparison Timestamp (<tz>),<label> (Previous) <unit>
import { formatNumber } from './transform.js';

function csvCell(value) {
  const s = value === null || value === undefined ? '' : String(value);
  // Quote only when needed so plain values match the export byte-for-byte.
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * @param {Array<object>} rows from transform.buildRows
 * @param {object} opts
 * @param {string} opts.tz timezone label for the header, e.g. "Australia/Melbourne"
 * @param {string} [opts.unit] e.g. "kWh"
 * @param {string} [opts.valueLabel] e.g. "All Usage"
 * @param {boolean} [opts.compare] include comparison columns
 * @param {string} [opts.eol] line terminator (default "\n")
 * @returns {string}
 */
export function toCsv(rows, {
  tz,
  unit = 'kWh',
  valueLabel = 'All Usage',
  compare = true,
  eol = '\n',
} = {}) {
  const lines = [];

  if (compare) {
    lines.push(
      [
        `Timestamp (${tz})`,
        `${valueLabel} ${unit}`,
        `Comparison Timestamp (${tz})`,
        `${valueLabel} (Previous) ${unit}`,
      ].map(csvCell).join(','),
    );
    for (const r of rows) {
      lines.push(
        [
          r.timestamp,
          formatNumber(r.value),
          r.comparisonTimestamp,
          formatNumber(r.previousValue),
        ].map(csvCell).join(','),
      );
    }
  } else {
    lines.push([`Timestamp (${tz})`, `${valueLabel} ${unit}`].map(csvCell).join(','));
    for (const r of rows) {
      lines.push([r.timestamp, formatNumber(r.value)].map(csvCell).join(','));
    }
  }

  return lines.join(eol) + eol;
}
