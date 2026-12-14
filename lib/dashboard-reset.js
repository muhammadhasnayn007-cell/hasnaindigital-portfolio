const RESET_SETTING_ID = 'dashboard_reset';
const RESET_EVENT_NAME = 'service_engagement';
const RESET_EVENT_PATH = '/api/admin-settings/dashboard-reset';
const DEFAULT_VISITORS_RESET_AT = '2026-12-14T10:36:39.000Z';
const DEFAULT_DASHBOARD_RESET_AT = '2026-12-14T10:36:39.000Z';

function parseValidIso(value) {
  if (!value || typeof value !== 'string') return null;
  const ms = Date.parse(value.trim());
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

async function getDashboardResetAt(supabaseAdmin) {
  const baseIso = parseValidIso(process.env.DASHBOARD_RESET_AT) || DEFAULT_DASHBOARD_RESET_AT;
  const baseMs = Date.parse(baseIso);
  if (!supabaseAdmin || typeof supabaseAdmin.from !== 'function') return baseIso;

  try {
    const { data, error } = await supabaseAdmin
      .from('owner_settings')
      .select('bio, updated_at')
      .eq('id', RESET_SETTING_ID)
      .maybeSingle();

    if (!error && data) {
      if (typeof data.bio === 'string' && data.bio.trim().startsWith('{')) {
        try {
          const parsed = JSON.parse(data.bio);
          const iso = parseValidIso(parsed?.resetAt);
          if (iso && Date.parse(iso) >= baseMs) return iso;
        } catch {}
      }
      const fallbackIso = parseValidIso(data.updated_at);
      if (fallbackIso && Date.parse(fallbackIso) >= baseMs) return fallbackIso;
    }
  } catch {}

  try {
    const { data: evRows, error: evErr } = await supabaseAdmin
      .from('analytics_events')
      .select('created_at')
      .eq('path', RESET_EVENT_PATH)
      .order('created_at', { ascending: false })
      .limit(1);

    if (!evErr && Array.isArray(evRows) && evRows[0]?.created_at) {
      const evIso = parseValidIso(evRows[0].created_at);
      if (evIso && Date.parse(evIso) >= baseMs) return evIso;
    }
  } catch {}

  return baseIso;
}

async function setDashboardResetAt(supabaseAdmin, adminEmail = '') {
  if (!supabaseAdmin || typeof supabaseAdmin.from !== 'function') {
    throw new Error('Supabase admin client is required.');
  }
  const resetAt = new Date().toISOString();
  const payload = {
    id: RESET_SETTING_ID,
    display_name: 'Dashboard Reset',
    bio: JSON.stringify({ resetAt, updatedBy: String(adminEmail || '').slice(0, 120) }),
    updated_at: resetAt
  };

  let persisted = false;
  try {
    const { error } = await supabaseAdmin
      .from('owner_settings')
      .upsert(payload, { onConflict: 'id' });
    if (!error) persisted = true;
  } catch {}

  if (!persisted) {
    const { error: evErr } = await supabaseAdmin.from('analytics_events').insert({
      event_name: RESET_EVENT_NAME,
      path: RESET_EVENT_PATH,
      device_category: 'unknown',
      metadata: { source: 'dashboard_reset' },
      created_at: resetAt
    });
    if (evErr) throw evErr;
  }

  return resetAt;
}

module.exports = {
  RESET_SETTING_ID,
  RESET_EVENT_NAME,
  RESET_EVENT_PATH,
  DEFAULT_VISITORS_RESET_AT,
  DEFAULT_DASHBOARD_RESET_AT,
  getDashboardResetAt,
  setDashboardResetAt
};
