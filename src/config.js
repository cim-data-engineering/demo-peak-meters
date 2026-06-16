// Central configuration. Loads .env (via dotenv) and exposes validated settings.
// Secrets (offline token, client id) live in .env only — never hard-code or log them.
import 'dotenv/config';

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `Missing required environment variable ${name}. ` +
        `Add it to .env (see README). ` +
        `Required: ACCESS_TOKEN_URL, CLIENT_ID, OFFLINE_ACCESS_TOKEN.`,
    );
  }
  return value;
}

export const config = {
  // API base URL — override with API_BASE_URL for non-production environments.
  apiBaseUrl: process.env.API_BASE_URL || 'https://api.cimenviro.com',

  // Keycloak token endpoint + offline-token credentials (resolved lazily so that
  // importing this module never throws unless the value is actually needed).
  get accessTokenUrl() {
    return required('ACCESS_TOKEN_URL');
  },
  get clientId() {
    return required('CLIENT_ID');
  },
  get offlineToken() {
    return required('OFFLINE_ACCESS_TOKEN');
  },
};

// True when all credentials are present. Used by network-gated tests to skip
// cleanly in environments without a populated .env.
export function hasCredentials() {
  return Boolean(
    process.env.ACCESS_TOKEN_URL &&
      process.env.CLIENT_ID &&
      process.env.OFFLINE_ACCESS_TOKEN,
  );
}
