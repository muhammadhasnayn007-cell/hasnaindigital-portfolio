const { getSupabaseAdmin } = require('../lib/supabase-server');
const { getClientIp, checkRateLimit } = require('../lib/security');
const { authenticate } = require('./admin-auth');
const { DEFAULT_VISITORS_RESET_AT, getDashboardResetAt } = require('../lib/dashboard-reset');

function summarizeAnalyticsEvents(eventsList, sinceMs, untilMs) {
  const spanDays = Math.max(1, Math.round((untilMs - sinceMs) / 86400000));
  const useMonthly = spanDays > 90;
  const byEvent = {};
  const bucketMap = new Map();
  const sessionEventCounts = new Map();
  const bucketSessions = new Map();
  const bucketSessionEventCounts = new Map();
  const midMs = sinceMs + (untilMs - sinceMs) / 2;
  let firstHalf = 0;
  let secondHalf = 0;

  for (const ev of eventsList) {
    byEvent[ev.event_name] = (byEvent[ev.event_name] || 0) + 1;
    if (ev.session_id) {
      sessionEventCounts.set(ev.session_id, (sessionEventCounts.get(ev.session_id) || 0) + 1);
    }
    const parsedDate = ev.created_at ? new Date(ev.created_at) : null;
    const hasValidDate = parsedDate && !Number.isNaN(parsedDate.getTime());
    if (!hasValidDate) continue;
    const ts = parsedDate.getTime();
    if (ts < midMs) firstHalf += 1;
    else secondHalf += 1;
    const key = useMonthly
      ? `${parsedDate.getUTCFullYear()}-${String(parsedDate.getUTCMonth() + 1).padStart(2, '0')}`
      : parsedDate.toISOString().slice(0, 10);
    const cur = bucketMap.get(key) || { key, views: 0, events: 0, conversions: 0, uniqueVisitors: 0, engaged: 0 };
    cur.events += 1;
    if (ev.event_name === 'page_view') cur.views += 1;
    if (ev.event_name === 'contact_success') cur.conversions += 1;
    bucketMap.set(key, cur);
    if (ev.session_id) {
      if (!bucketSessions.has(key)) bucketSessions.set(key, new Set());
      bucketSessions.get(key).add(ev.session_id);
      if (!bucketSessionEventCounts.has(key)) bucketSessionEventCounts.set(key, new Map());
      const bMap = bucketSessionEventCounts.get(key);
      bMap.set(ev.session_id, (bMap.get(ev.session_id) || 0) + 1);
    }
  }

  for (const [key, cur] of bucketMap.entries()) {
    const sSet = bucketSessions.get(key);
    cur.uniqueVisitors = sSet ? sSet.size : 0;
    const bMap = bucketSessionEventCounts.get(key);
    cur.engaged = bMap ? [...bMap.values()].filter((c) => c >= 2).length : 0;
  }

  const series = [...bucketMap.values()].sort((a, b) => a.key.localeCompare(b.key));
  const contactStarts = byEvent.contact_start || 0;
  const contactSuccesses = byEvent.contact_success || 0;
  const pageViews = byEvent.page_view || 0;
  const uniqueVisitors = sessionEventCounts.size;
  const engagedSessions = [...sessionEventCounts.values()].filter((c) => c >= 2).length;
  const engagementRate = uniqueVisitors ? Number(((engagedSessions / uniqueVisitors) * 100).toFixed(1)) : 0;
  const avgEventsPerSession = uniqueVisitors ? Number((eventsList.length / uniqueVisitors).toFixed(1)) : 0;
  const growthPct = firstHalf >= 2 && secondHalf >= 1 && series.length >= 2
    ? Number((((secondHalf - firstHalf) / firstHalf) * 100).toFixed(1))
    : null;

  return {
    totalEvents: eventsList.length,
    byEvent,
    pageViews,
    uniqueVisitors,
    engagedSessions,
    engagementRate,
    avgEventsPerSession,
    assistantInteractions: byEvent.assistant_interaction || 0,
    serviceEngagements: byEvent.service_engagement || 0,
    contactStarts,
    contactSuccesses,
    conversionRate: contactStarts ? Number((contactSuccesses / contactStarts * 100).toFixed(1)) : 0,
    growthPct,
    series
  };
}

module.exports = async function adminAnalytics(req, res) {
  if (typeof res.setHeader === 'function') res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ success:false, error:'Method not allowed.' });
  const limit = checkRateLimit(`${getClientIp(req)}:admin-analytics`, 60, 60_000);
  if (!limit.allowed) return res.status(429).json({ success:false, error:'Too many requests.' });
  try {
    const auth = await authenticate(req);
    if (!auth) return res.status(401).json({ success:false, error:'Administrator authentication required.' });
    const requestedDays = Number(req.query?.days || 30);
    const customFrom = typeof req.query?.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from) ? req.query.from : '';
    const customTo = typeof req.query?.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to) ? req.query.to : '';
    const periodDays = [1, 7, 30, 90, 180, 365].includes(requestedDays) ? requestedDays : 30;
    const nowMs = Date.now();
    let sinceMs = nowMs - periodDays * 86400000;
    let untilMs = nowMs;
    if (customFrom && customTo) {
      const fMs = Date.parse(`${customFrom}T00:00:00.000Z`);
      const tMs = Date.parse(`${customTo}T23:59:59.999Z`);
      if (!Number.isNaN(fMs) && !Number.isNaN(tMs) && fMs <= tMs) {
        sinceMs = fMs;
        untilMs = tMs;
      }
    }
    const since = new Date(sinceMs).toISOString();
    const until = new Date(untilMs).toISOString();
    let query = auth.admin
      .from('analytics_events')
      .select('event_name, path, device_category, session_id, referrer_host, metadata, created_at')
      .gte('created_at', since);
    if (customFrom && customTo && typeof query.lte === 'function') {
      query = query.lte('created_at', until);
    }
    const { data, error } = await query
      .order('created_at', { ascending: false })
      .limit(5000);
    if (error) throw error;
    const rawEvents = data || [];
    // Exclude internal rate-limit and dashboard-reset marker rows from visitor/page-view analytics
    const allEvents = rawEvents.filter((e) => !String(e.event_name || '').startsWith('rl_') && e.path !== '/api/admin-settings/dashboard-reset');
    const isHistory = req.query?.history === '1';
    const dashboardResetAt = await getDashboardResetAt(auth.admin);
    const dashboardResetMs = dashboardResetAt ? Date.parse(dashboardResetAt) : NaN;
    const hasDashboardReset = Number.isFinite(dashboardResetMs);

    const events = hasDashboardReset
      ? allEvents.filter((ev) => {
          const ts = ev.created_at ? Date.parse(ev.created_at) : NaN;
          if (!Number.isFinite(ts)) return false;
          return isHistory ? ts < dashboardResetMs : ts >= dashboardResetMs;
        })
      : allEvents;

    const effectiveSinceMs = hasDashboardReset && !isHistory ? Math.max(sinceMs, dashboardResetMs) : sinceMs;
    const fullSummary = summarizeAnalyticsEvents(events, effectiveSinceMs, untilMs);

    const envResetIso = String(process.env.ANALYTICS_VISITORS_RESET_AT || DEFAULT_VISITORS_RESET_AT).trim();
    const envResetMs = Date.parse(envResetIso);
    const fallbackResetMs = Number.isFinite(envResetMs) ? envResetMs : Date.parse(DEFAULT_VISITORS_RESET_AT);
    const activeCardResetMs = hasDashboardReset ? Math.max(fallbackResetMs, dashboardResetMs) : fallbackResetMs;
    const cardEvents = isHistory
      ? events
      : events.filter((ev) => {
          const ts = ev.created_at ? Date.parse(ev.created_at) : NaN;
          return Number.isFinite(ts) && ts >= activeCardResetMs;
        });
    const visitorsCard = {
      resetAt: new Date(activeCardResetMs).toISOString(),
      ...summarizeAnalyticsEvents(cardEvents, isHistory ? sinceMs : Math.max(sinceMs, activeCardResetMs), untilMs)
    };

    const pathCounts = new Map();
    const deviceCounts = new Map();
    const referrerCounts = new Map();
    const serviceCounts = new Map();
    for (const ev of events) {
      if (ev.path && ev.path !== '/api/rate-limit') {
        pathCounts.set(ev.path, (pathCounts.get(ev.path) || 0) + 1);
      }
      if (ev.device_category) {
        deviceCounts.set(ev.device_category, (deviceCounts.get(ev.device_category) || 0) + 1);
      }
      const ref = ev.referrer_host ? String(ev.referrer_host).toLowerCase() : 'Direct / None';
      referrerCounts.set(ref, (referrerCounts.get(ref) || 0) + 1);
      const svc = ev.metadata && typeof ev.metadata.service === 'string' ? ev.metadata.service.trim() : '';
      if (svc) {
        serviceCounts.set(svc, (serviceCounts.get(svc) || 0) + 1);
      }
    }
    const topPaths = [...pathCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([path, count]) => ({ path, count }));
    const topReferrers = [...referrerCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([source, count]) => ({ source, count }));
    const topServices = [...serviceCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([service, count]) => ({ service, count }));
    const devices = Object.fromEntries(deviceCounts.entries());

    return res.json({
      success: true,
      periodDays,
      dashboardResetAt,
      ...fullSummary,
      visitorsCard,
      topPaths,
      topReferrers,
      topServices,
      devices
    });
  } catch (error) { console.error('[v0] Admin analytics failed:', error.message); return res.status(503).json({success:false,error:'Analytics report unavailable.'}); }
};
