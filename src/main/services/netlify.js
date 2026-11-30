'use strict';

// Netlify, nur lesend. Personal Access Token (nfp_…).
// Zeigt alle Sites mit dem Zustand des letzten Deploys, inklusive Netlifys eigener
// Fehlermeldung (z. B. «Skipped due to account credit usage exceeded»).
// Doku: https://open-api.netlify.com/

const { request, ServiceError } = require('./http');

const API = 'https://api.netlify.com/api/v1';
const MAX_SITES = 50;
const BUSY = new Set(['new', 'pending_review', 'enqueued', 'building', 'uploading', 'uploaded', 'preparing', 'prepared', 'processing']);

function headers(key) {
  return { Authorization: `Bearer ${key}` };
}

// Zustand eines Deploys in einfache Worte übersetzen.
function deployState(d) {
  if (!d) return { state: 'none', label: 'Noch kein Deploy' };
  if (d.state === 'error' || d.skipped) return { state: 'error', label: d.error_message ? String(d.error_message) : 'Deploy fehlgeschlagen' };
  if (d.state === 'ready') return { state: 'ok', label: 'Live' };
  if (BUSY.has(d.state)) return { state: 'busy', label: 'Läuft …' };
  return { state: 'unknown', label: d.state ? String(d.state) : 'Unbekannt' };
}

// Nur Links auf Netlify selbst zurückgeben (die dürfen im Dashboard geöffnet werden).
function netlifyLink(url) {
  try {
    const u = new URL(String(url));
    return u.protocol === 'https:' && u.hostname === 'app.netlify.com' ? u.toString() : null;
  } catch {
    return null;
  }
}

const netlify = {
  id: 'netlify',
  name: 'Netlify',
  keyId: 'netlify',
  dashboardUrl: 'https://app.netlify.com/',
  hosts: ['api.netlify.com'],

  async test({ fetch, getKey }) {
    const key = getKey('netlify');
    if (!key) throw new ServiceError('nokey', 'Kein Key eingetragen.');
    const user = await request(fetch, `${API}/user`, { headers: headers(key) });
    const who = (user && (user.full_name || user.slug)) || 'dein Konto';
    return `Verbindung ok. Angemeldet als ${who}.`;
  },

  async load({ fetch, getKey }) {
    const key = getKey('netlify');
    if (!key) throw new ServiceError('nokey', 'Kein Key eingetragen.');
    const raw = await request(fetch, `${API}/sites?per_page=${MAX_SITES}&sort_by=updated_at`, { headers: headers(key) });
    const list = Array.isArray(raw) ? raw : [];

    const sites = await Promise.all(
      list.map(async (s) => {
        let last = null;
        let err = null;
        try {
          const ds = await request(fetch, `${API}/sites/${encodeURIComponent(s.id)}/deploys?per_page=1`, { headers: headers(key) });
          last = Array.isArray(ds) ? ds[0] || null : null;
        } catch (e) {
          err = e.message;
        }
        const st = err ? { state: 'unknown', label: err } : deployState(last);
        return {
          name: String(s.name || s.id),
          domain: s.custom_domain ? String(s.custom_domain) : null,
          adminUrl: netlifyLink(s.admin_url),
          state: st.state,
          label: st.label,
          at: last ? last.published_at || last.created_at || null : null,
        };
      }),
    );

    const failing = sites.filter((x) => x.state === 'error').length;
    return { detail: { sites, failing, truncated: list.length >= MAX_SITES } };
  },
};

module.exports = { netlify, deployState };
