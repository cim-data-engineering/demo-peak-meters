// Thin HTTP client for the PEAK API: resolves the base URL, attaches the bearer
// token, serializes query params (repeating keys for arrays), and turns non-2xx
// responses into descriptive errors.
import { config } from './config.js';
import { getAccessToken } from './auth.js';

function ensureTrailingSlash(url) {
  return url.endsWith('/') ? url : `${url}/`;
}

function truncate(text, max = 500) {
  if (!text) return '';
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/**
 * Perform an authenticated GET against the PEAK API.
 * @param {string} path e.g. "/meterdata/history" or "/sites/786"
 * @param {Record<string, unknown>} [params] query params; array values repeat the key.
 * @returns {Promise<any>} parsed JSON body
 */
export async function apiGet(path, params = {}) {
  const url = new URL(
    path.replace(/^\//, ''),
    ensureTrailingSlash(config.apiBaseUrl),
  );

  // Build the query string by hand: encodeURIComponent encodes spaces as %20,
  // whereas URLSearchParams uses "+", which the API's Postgres-interval parser
  // (e.g. aggregate_period="1 month") rejects.
  const pairs = [];
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    const values = Array.isArray(value) ? value : [value];
    for (const item of values) {
      pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(item))}`);
    }
  }
  if (pairs.length) url.search = pairs.join('&');

  const token = await getAccessToken();
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(
      `GET ${url.pathname}${url.search} -> ${res.status} ${res.statusText}. ${truncate(text)}`,
    );
  }
  return res.json();
}
