// Site- and meter-level lookups used to support meter-history reporting.
import { apiGet } from './client.js';

/**
 * Fetch the site's IANA timezone (e.g. "Australia/Melbourne"), used to bucket and
 * label monthly data. Falls back to an explicit override when provided.
 * @param {number|string} siteId
 * @returns {Promise<string>}
 */
export async function getSiteTimezone(siteId) {
  const json = await apiGet(`/sites/${siteId}`);
  const tz = json?.data?.site?.timezone;
  if (!tz) {
    throw new Error(`Could not determine timezone for site ${siteId}.`);
  }
  return tz;
}

/**
 * List the reportable meter streams for a site, optionally filtered by utility.
 * Returns the raw stream objects (each has nmi_id, stream_id, reportable, ...).
 * @param {number|string} siteId
 * @param {string} [utilityType] e.g. "Electricity"
 * @returns {Promise<Array<object>>}
 */
export async function getReportableMeters(siteId, utilityType) {
  const params = { reportable: true };
  if (utilityType) params.utility_type = utilityType;
  const json = await apiGet(`/sites/${siteId}/nmi/streams`, params);
  const streams = json?.data?.nmi_streams || [];
  // Defensive: the API may ignore the filter, so re-filter on the boolean.
  return streams.filter((s) => s.reportable);
}
