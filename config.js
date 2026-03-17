/**
 * config.js — Frontend configuration
 *
 * For local dev: API runs on localhost:3457
 * For production (Railway / Render): set AGENTS_PORTAL_API below or
 * point a reverse proxy so /api/** routes to your backend.
 */
window.AP_CONFIG = {
  // Change to your deployed backend URL before publishing to GitHub Pages:
  // e.g. 'https://agents-portal-api.up.railway.app'
  API_URL: window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
    ? 'http://localhost:3457'
    : '', // empty = same origin (if you proxy /api on your host)
};
