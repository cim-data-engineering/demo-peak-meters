// Keycloak offline-token authentication.
//
// The PEAK API is protected by a Keycloak realm. We hold a long-lived "offline"
// refresh token in .env and exchange it for a short-lived access token using the
// standard OAuth2 refresh_token grant. The access token is cached in-process and
// reused until shortly before it expires.
import { config } from './config.js';

let cached = null; // { token: string, expiresAt: number (epoch ms) }

function truncate(text, max = 300) {
  if (!text) return '';
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/**
 * Return a valid bearer access token, exchanging the offline token if needed.
 * @param {{ force?: boolean }} [opts] force a fresh exchange, ignoring the cache.
 * @returns {Promise<string>}
 */
export async function getAccessToken({ force = false } = {}) {
  // Reuse the cached token while it has >30s of life left.
  if (!force && cached && cached.expiresAt > Date.now() + 30_000) {
    return cached.token;
  }

  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: config.clientId,
    refresh_token: config.offlineToken,
  });

  const res = await fetch(config.accessTokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    // Do not include the request body (it carries the offline token) in errors.
    throw new Error(
      `Token exchange failed: ${res.status} ${res.statusText}. ${truncate(text)}`,
    );
  }

  const json = await res.json();
  if (!json.access_token) {
    throw new Error('Token exchange succeeded but response had no access_token.');
  }

  cached = {
    token: json.access_token,
    expiresAt: Date.now() + Number(json.expires_in || 300) * 1000,
  };
  return cached.token;
}
