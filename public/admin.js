/* HXSN Command Center — Functional Agency Management Client */
(() => {
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  const state = {
    token: sessionStorage.getItem('hxsn_admin_token') || '',
    mfaToken: sessionStorage.getItem('hxsn_admin_mfa') || '',
    view: 'dashboard',
    analyticsDays: 30,
    barSort: 'chrono',
    barMonths: 6,
    barPeriod: 'monthly',
    stackFilter: 'new',
    inquiries: [],
    clients: [],
    projects: [],
    schedules: [],
    settings: null,
    projectStatusFilter: '',
    analytics: null,
    analyticsFrom: '',
    analyticsTo: '',
    security: null,
    subscribers: [],
    enqPage: 1,
    enqPageSize: 10,
    enqSearch: '',
    enqStatus: '',
    includeTest: false,
    dashboardResetAt: null,
    historyData: null,
    selectedInquiry: null,
    hasUnsavedEdits: false,
    pollTimer: null,
    lastSessionSlideAt: 0,
    theme: localStorage.getItem('hxsn_cmd_theme') || 'dark'
  };

  if (state.theme === 'light') document.documentElement.setAttribute('data-theme', 'light');

  const VALID_DASHBOARD_VIEWS = new Set([
    'dashboard', 'analytics', 'enquiries', 'clients', 'projects', 'services',
    'newsletter', 'assistant', 'schedule', 'email', 'security',
    'history', 'activity', 'settings', 'profile'
  ]);

  function sanitizeDashboardNext(raw) {
    if (typeof raw !== 'string') return '/hxsn-dashboard';
    const trimmed = raw.trim();
    if (!trimmed || !trimmed.startsWith('/hxsn-dashboard')) return '/hxsn-dashboard';
    if (trimmed.startsWith('//') || trimmed.includes('\\') || /[\r\n]/.test(trimmed)) return '/hxsn-dashboard';
    const [pathname] = trimmed.split(/[?#]/);
    const clean = pathname.replace(/\/+$/, '');
    if (clean === '/hxsn-dashboard') return '/hxsn-dashboard';
    const seg = clean.startsWith('/hxsn-dashboard/') ? clean.slice('/hxsn-dashboard/'.length).split('/')[0].toLowerCase() : '';
    return VALID_DASHBOARD_VIEWS.has(seg) ? `/hxsn-dashboard/${seg}` : '/hxsn-dashboard';
  }

  function pathToView(pathname) {
    const clean = String(pathname || '').replace(/\/+$/, '').toLowerCase();
    if (clean === '/hxsn-dashboard' || clean === '/hxsn-login' || !clean.startsWith('/hxsn-dashboard/')) return 'dashboard';
    const seg = clean.slice('/hxsn-dashboard/'.length).split('/')[0];
    return VALID_DASHBOARD_VIEWS.has(seg) ? seg : 'dashboard';
  }

  function viewToPath(viewName) {
    const v = VALID_DASHBOARD_VIEWS.has(viewName) ? viewName : 'dashboard';
    return v === 'dashboard' ? '/hxsn-dashboard' : `/hxsn-dashboard/${v}`;
  }

  if (window.location.pathname.startsWith('/hxsn-dashboard')) {
    state.view = pathToView(window.location.pathname);
  }

  const escapeHtml = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[c]));

  const authHeaders = (extra = {}) => {
    const h = { Authorization: `Bearer ${state.token}`, ...extra };
    if (state.mfaToken) h['X-Admin-MFA'] = state.mfaToken;
    return h;
  };

  const toast = (msg) => {
    const rack = $('#toastRack');
    if (!rack) return;
    const item = document.createElement('div');
    item.className = 'toast-item';
    item.textContent = msg;
    rack.appendChild(item);
    setTimeout(() => item.remove(), 3400);
  };

  const formatPkt = (iso) => {
    if (!iso) return '—';
    try {
      return new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Karachi',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      }).format(new Date(iso)).replace(/\b(am|pm)\b/i, (m) => m.toUpperCase()) + ' PKT';
    } catch {
      return String(iso).slice(0, 16);
    }
  };

  const statusBadge = (status) => {
    const s = String(status || 'new').toLowerCase();
    if (['converted', 'completed', 'delivered', 'active'].includes(s)) return `<span class="mint-pill">${escapeHtml(s)}</span>`;
    if (['failed', 'bounced', 'complained', 'archived'].includes(s)) return `<span class="danger-pill">${escapeHtml(s)}</span>`;
    return `<span class="amber-pill">${escapeHtml(s)}</span>`;
  };

  const initials = (name) =>
    String(name || 'CL')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0] || '')
      .join('')
      .toUpperCase() || 'CL';

  const normalizeWaUrl = (phone) => {
    const digits = String(phone || '').replace(/[^\d]/g, '');
    return digits.length >= 7 ? `https://wa.me/${digits}` : '';
  };

  /* ==================== CLOCK & THEME ==================== */
  function startClock() {
    const el = $('#liveClock');
    if (!el) return;
    const tick = () => {
      el.textContent = formatPkt(new Date().toISOString());
    };
    tick();
    setInterval(tick, 1000);
  }

  /* ==================== AUTH & LOGIN ==================== */
  let sessionRefreshPromise = null;

  async function restoreAdminSession() {
    if (sessionRefreshPromise) return sessionRefreshPromise;
    sessionRefreshPromise = (async () => {
      try {
        const res = await fetch('/api/admin-auth', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'session' })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success || !data.accessToken) return false;
        state.token = data.accessToken;
        state.mfaToken = data.mfaToken || '';
        state.lastSessionSlideAt = Date.now();
        sessionStorage.setItem('hxsn_admin_token', state.token);
        if (state.mfaToken) sessionStorage.setItem('hxsn_admin_mfa', state.mfaToken);
        else sessionStorage.removeItem('hxsn_admin_mfa');
        return true;
      } catch {
        return false;
      } finally {
        sessionRefreshPromise = null;
      }
    })();
    return sessionRefreshPromise;
  }

  function showWorkspace() {
    if (window.location.pathname === '/hxsn-login' || window.location.pathname === '/admin.html' || window.location.pathname === '/admin') {
      const nextParam = new URLSearchParams(window.location.search).get('next');
      const targetPath = sanitizeDashboardNext(nextParam);
      state.view = pathToView(targetPath);
      if (window.location.pathname !== targetPath) {
        window.history.replaceState({ view: state.view }, '', targetPath);
      }
    } else if (window.location.pathname.startsWith('/hxsn-dashboard')) {
      state.view = pathToView(window.location.pathname);
    }
    $('#loginStage').hidden = true;
    $('#cmdShell').hidden = false;
    if (!state.lastSessionSlideAt) state.lastSessionSlideAt = Date.now();
    loadAllData();
    if (!state.pollTimer) {
      state.pollTimer = setInterval(async () => {
        if (state.token && document.visibilityState === 'visible') {
          if (Date.now() - state.lastSessionSlideAt > 15 * 60 * 1000) {
            await restoreAdminSession();
          }
          loadAllData();
        }
      }, 30000);
    }
  }

  function showLogin(msg = '') {
    sessionStorage.removeItem('hxsn_admin_token');
    sessionStorage.removeItem('hxsn_admin_mfa');
    state.token = '';
    state.mfaToken = '';
    state.lastSessionSlideAt = 0;
    if (state.pollTimer) { clearInterval(state.pollTimer); state.pollTimer = null; }
    if (window.location.pathname.startsWith('/hxsn-dashboard')) {
      const safeNext = sanitizeDashboardNext(window.location.pathname);
      const target = safeNext !== '/hxsn-dashboard' ? `/hxsn-login?next=${encodeURIComponent(safeNext)}` : '/hxsn-login';
      window.history.replaceState({}, '', target);
    } else if (window.location.pathname !== '/hxsn-login') {
      window.history.replaceState({}, '', '/hxsn-login');
    }
    $('#cmdShell').hidden = true;
    $('#loginStage').hidden = false;
    if (msg) $('#loginFeedback').textContent = msg;
  }

  async function apiJson(url, opts = {}) {
    const { _retriedSession, ...fetchOpts } = opts;
    const res = await fetch(url, {
      cache: 'no-store',
      ...fetchOpts,
      credentials: 'same-origin',
      headers: authHeaders(fetchOpts.headers || {})
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      if (!_retriedSession) {
        const restored = await restoreAdminSession();
        if (restored) {
          return apiJson(url, { ...fetchOpts, _retriedSession: true });
        }
      }
      showLogin(data.error || 'Session expired. Please sign in again.');
      throw new Error(data.error || 'Unauthorized');
    }
    return { res, data };
  }

  /* ==================== DATA LOADING ==================== */
  let activeRefreshPromise = null;

  async function loadAllData({ manual = false, preserveScroll = false } = {}) {
    if (activeRefreshPromise) return activeRefreshPromise;
    const btn = $('#refreshAllBtn');
    btn?.classList.add('is-spinning');
    const savedScrollY = preserveScroll ? window.scrollY : null;
    activeRefreshPromise = (async () => {
      try {
        const results = await Promise.allSettled([
          loadAnalytics(state.analyticsDays),
          loadInquiries(),
          loadClients(),
          loadProjects(),
          loadSchedules(),
          loadSettings(),
          loadSecurity(),
          loadSubscribers()
        ]);
        syncProfileChrome();
        renderCurrentView();
        renderNotifications();
        if (savedScrollY !== null) {
          requestAnimationFrame(() => window.scrollTo(0, savedScrollY));
        }
        const failed = results.filter((r) => r.status === 'rejected');
        if (manual) {
          toast(failed.length ? 'Refreshed with some warnings.' : 'Dashboard data refreshed.');
        }
      } catch (err) {
        toast(err.message || 'Could not refresh some dashboard data.');
      } finally {
        btn?.classList.remove('is-spinning');
        activeRefreshPromise = null;
      }
    })();
    return activeRefreshPromise;
  }

  async function loadAnalytics(days = 30, from = state.analyticsFrom, to = state.analyticsTo) {
    state.analyticsDays = days;
    state.analyticsFrom = from || '';
    state.analyticsTo = to || '';
    const qs = new URLSearchParams({ days: String(days) });
    if (state.analyticsFrom && state.analyticsTo) {
      qs.set('from', state.analyticsFrom);
      qs.set('to', state.analyticsTo);
    }
    const { res, data } = await apiJson(`/api/admin-analytics?${qs.toString()}`);
    if (res.ok && data.success) {
      state.analytics = data;
      if (data.dashboardResetAt !== undefined) state.dashboardResetAt = data.dashboardResetAt;
    }
  }

  async function loadInquiries() {
    const qs = state.includeTest ? '?includeTest=1' : '';
    const { res, data } = await apiJson(`/api/admin-inquiries${qs}`);
    if (res.ok && data.success) state.inquiries = data.inquiries || [];
  }

  async function loadClients() {
    try {
      const { res, data } = await apiJson('/api/admin-clients');
      if (res.ok && data.success) state.clients = data.clients || [];
    } catch {}
  }

  async function loadProjects() {
    try {
      const { res, data } = await apiJson('/api/admin-projects');
      if (res.ok && data.success) state.projects = data.projects || [];
    } catch {}
  }

  async function loadSchedules() {
    try {
      const { res, data } = await apiJson('/api/admin-schedules');
      if (res.ok && data.success) state.schedules = data.schedules || [];
    } catch {}
  }

  async function loadSettings() {
    try {
      const { res, data } = await apiJson('/api/admin-settings');
      if (res.ok && data.success) {
        state.settings = data.settings || null;
        state.dashboardResetAt = data.dashboardResetAt || null;
      }
    } catch {}
  }

  function syncProfileChrome() {
    const s = state.settings;
    if (!s) return;
    const nameEl = $('.tb-prof-name');
    const roleEl = $('.tb-prof-role');
    const avEl = $('.tb-avatar');
    if (nameEl) nameEl.textContent = s.display_name || 'Muhammad Hasnain';
    if (roleEl) roleEl.textContent = s.brand_name || 'HXSN Digital Technologies';
    if (avEl && s.avatar_url) avEl.src = s.avatar_url;
  }

  async function loadSecurity() {
    const { res, data } = await apiJson('/api/admin-security');
    if (res.ok && data.success) state.security = data;
  }

  async function loadSubscribers(status = 'active') {
    const { res, data } = await apiJson(`/api/admin-newsletter?status=${encodeURIComponent(status)}`);
    if (res.ok && data.success) state.subscribers = data.subscribers || [];
  }

  /* ==================== INTERACTIVE AREA CHART ==================== */
  function getAnalyticsAxisLabels(days) {
    const now = new Date();
    const d = Number(days) || 30;
    if (d <= 1) return ['00:00', '04:00', '08:00', '12:00', '16:00', '20:00'];
    if (d <= 7) {
      return Array.from({ length: 6 }, (_, i) => {
        const dt = new Date(now.getTime() - (5 - i) * 86400000);
        return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
      });
    }
    if (d <= 30) {
      return Array.from({ length: 6 }, (_, i) => {
        const dt = new Date(now.getTime() - (5 - i) * 5 * 86400000);
        return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
      });
    }
    const monthsSpan = d >= 365 ? 12 : d >= 180 ? 6 : 3;
    const step = monthsSpan === 12 ? 2 : 1;
    const labels = [];
    for (let i = 5; i >= 0; i -= 1) {
      const dt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i * step, 1));
      labels.push(dt.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }));
    }
    return labels;
  }

  function renderAreaChart(container, series, monthsEl) {
    if (!container) return;
    const labels = getAnalyticsAxisLabels(state.analyticsDays);
    if (monthsEl) {
      monthsEl.innerHTML = labels.map((m) => `<span>${escapeHtml(m)}</span>`).join('');
    }
    if (!series || !series.length) {
      const hasAnalyticsObj = Boolean(state.analytics && state.analytics.connected !== false);
      container.innerHTML = `
        <div class="hx-empty">
          <i aria-hidden="true">
            <svg viewBox="0 0 24 24"><path d="M4 20V10h4v10z M10 20V4h4v16z M16 20V7h4v13z"/></svg>
          </i>
          ${hasAnalyticsObj ? 'No visitor data yet' : 'Analytics not connected'}
          <small>${hasAnalyticsObj ? 'Analytics events will appear here automatically.' : 'Visitor data is unavailable.'}</small>
        </div>`;
      return;
    }

    const w = 680;
    const h = 210;
    const padL = 12;
    const padR = 44;
    const padT = 22;
    const padB = 18;
    const innerW = w - padL - padR;
    const innerH = h - padT - padB;
    const maxVal = Math.max(1, ...series.map((d) => d.views || d.events || 0));

    const pts = series.map((d, idx) => {
      const val = d.views || d.events || 0;
      const engaged = d.engaged || 0;
      const visitors = d.uniqueVisitors || 0;
      const x = series.length === 1 ? padL + innerW / 2 : padL + (idx / (series.length - 1)) * innerW;
      const y = padT + innerH - (val / maxVal) * innerH;
      const yEngaged = padT + innerH - (engaged / maxVal) * innerH;
      return { x, y, yEngaged, val, engaged, visitors, label: String(d.key || d.date || ''), events: d.events, conversions: d.conversions };
    });

    const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    const engagedPath = pts.some((p) => p.engaged > 0)
      ? pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.yEngaged.toFixed(1)}`).join(' ')
      : '';
    const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${(padT + innerH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padT + innerH).toFixed(1)} Z`;

    const yTicks = [0, 0.33, 0.66, 1].map((t) => {
      const y = padT + innerH - t * innerH;
      const lbl = Math.round(t * maxVal);
      return `<text x="${w - padR + 8}" y="${(y + 4).toFixed(1)}" fill="#aebad0" font-size="11">${lbl}</text>`;
    }).join('');

    const activeIdx = pts.length - 1;
    const activePt = pts[activeIdx];

    if (monthsEl && pts.length > 1) {
      const step = Math.max(1, Math.ceil(pts.length / 6));
      const xPts = pts.filter((_, i) => i % step === 0 || i === pts.length - 1);
      monthsEl.innerHTML = xPts.map((p) => `<span>${escapeHtml(p.label.slice(5) || p.label)}</span>`).join('');
    }

    container.innerHTML = `
      <svg class="chart-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Website Analytics Area Chart">
        <defs>
          <linearGradient id="hxsnAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#5183d3" stop-opacity="0.48"/>
            <stop offset="75%" stop-color="#1D4ED8" stop-opacity="0.14"/>
            <stop offset="100%" stop-color="#07090e" stop-opacity="0"/>
          </linearGradient>
        </defs>
        ${yTicks}
        <path class="hx-area-fade" d="${areaPath}" fill="url(#hxsnAreaGrad)"/>
        <path class="hx-line-draw" pathLength="100" d="${linePath}" fill="none" stroke="#5183d3" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>
        ${engagedPath ? `<path class="hx-line-draw" pathLength="100" d="${engagedPath}" fill="none" stroke="#68eda8" stroke-width="2" stroke-dasharray="4 4" stroke-linejoin="round" stroke-linecap="round"/>` : ''}
        <line x1="${padL}" y1="${padT + innerH + 6}" x2="${w - padR}" y2="${padT + innerH + 6}" stroke="rgba(104,237,168,0.22)" stroke-width="3" stroke-linecap="round"/>
        <line x1="${padL}" y1="${padT + innerH + 6}" x2="${activePt.x.toFixed(1)}" y2="${padT + innerH + 6}" stroke="#68eda8" stroke-width="3" stroke-linecap="round"/>
        <circle id="chartGlow" class="hx-glow-pulse" cx="${activePt.x.toFixed(1)}" cy="${activePt.y.toFixed(1)}" r="10" fill="rgba(102,159,255,0.34)"/>
        <circle id="chartDot" cx="${activePt.x.toFixed(1)}" cy="${activePt.y.toFixed(1)}" r="4.5" fill="#ffffff" stroke="#5183d3" stroke-width="2"/>
        ${pts.map((p, idx) => `<circle class="chart-hit" data-idx="${idx}" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="14" fill="transparent" style="cursor:pointer"/>`).join('')}
      </svg>
      <div id="chartTooltip" class="chart-tooltip" style="left:${Math.min(68, Math.max(18, (activePt.x / w) * 100))}%;top:${Math.max(22, (activePt.y / h) * 100)}%">
        <small>${escapeHtml(activePt.label)}</small>
        ${activePt.val} views · ${activePt.visitors} visitors · ${activePt.events} events
      </div>`;

    container.querySelectorAll('.chart-hit').forEach((hit) => {
      hit.addEventListener('mouseenter', () => {
        const p = pts[Number(hit.dataset.idx)];
        const glow = container.querySelector('#chartGlow');
        const dot = container.querySelector('#chartDot');
        const tip = container.querySelector('#chartTooltip');
        if (glow) { glow.setAttribute('cx', p.x.toFixed(1)); glow.setAttribute('cy', p.y.toFixed(1)); }
        if (dot) { dot.setAttribute('cx', p.x.toFixed(1)); dot.setAttribute('cy', p.y.toFixed(1)); }
        if (tip) {
          tip.style.left = `${Math.min(68, Math.max(18, (p.x / w) * 100))}%`;
          tip.style.top = `${Math.max(22, (p.y / h) * 100)}%`;
          tip.innerHTML = `<small>${escapeHtml(p.label)}</small>${p.val} views · ${p.visitors} visitors · ${p.events} events`;
        }
      });
    });
  }

  /* ==================== MONTHLY / DAILY ENQUIRIES BAR CHART ==================== */
  function getEnquiryBuckets() {
    const map = new Map();
    const now = new Date();
    if (state.barPeriod === 'daily') {
      for (let i = 5; i >= 0; i -= 1) {
        const d = new Date(now.getTime() - i * 86400000);
        const key = d.toISOString().slice(0, 10);
        const label = d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
        map.set(key, { key, label, count: 0 });
      }
      for (const inq of state.inquiries) {
        const d = new Date(inq.created_at);
        if (Number.isNaN(d.getTime())) continue;
        const key = d.toISOString().slice(0, 10);
        if (map.has(key)) map.get(key).count += 1;
      }
      return [...map.values()];
    }

    const monthsCount = state.barPeriod === 'yearly' ? 12 : 6;
    for (let i = monthsCount - 1; i >= 0; i -= 1) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
      map.set(key, { key, label, count: 0 });
    }
    for (const inq of state.inquiries) {
      const d = new Date(inq.created_at);
      if (Number.isNaN(d.getTime())) continue;
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      if (map.has(key)) map.get(key).count += 1;
    }
    let arr = [...map.values()].sort((a, b) => a.key.localeCompare(b.key)).slice(-monthsCount);
    if (state.barSort === 'desc') arr = [...arr].sort((a, b) => b.count - a.count);
    return arr;
  }

  function renderBarChart(container) {
    if (!container) return;
    const buckets = getEnquiryBuckets();
    const totalBarCount = buckets.reduce((sum, b) => sum + b.count, 0);
    if (totalBarCount === 0) {
      container.innerHTML =
        buckets.map((b) => `<div class="hx-col"><div class="hx-bar"></div><small>${escapeHtml(b.label)}</small></div>`).join('') +
        `<div class="hx-empty">
          <i aria-hidden="true">
            <svg viewBox="0 0 24 24"><path d="M4 20V10h4v10z M10 20V4h4v16z M16 20V7h4v13z"/></svg>
          </i>
          No enquiries this period
          <small></small>
        </div>`;
      return;
    }
    const maxCount = Math.max(1, ...buckets.map((b) => b.count));
    container.innerHTML = buckets
      .map((b) => {
        const isPeak = b.count === maxCount;
        const pct = Math.max(12, Math.round((b.count / maxCount) * 82));
        return `<div class="hx-col" title="${escapeHtml(b.key)}: ${b.count} enquiries">
          <div class="hx-bar ${isPeak ? 'best' : ''}" style="height:${pct}%">
            <span>${b.count}</span>
          </div>
          <small>${escapeHtml(b.label)}</small>
        </div>`;
      })
      .join('');
  }

  /* ==================== DASHBOARD OVERVIEW (HXSN-ANIMATED) ==================== */
  function buildPosterWavePaths() {
    return (
      '<defs><linearGradient id="hxPosterGrad" x2=".85" y2=".6">' +
      '<stop stop-color="#85b1f9"/><stop offset=".21" stop-color="#133265"/>' +
      '<stop offset=".6" stop-color="#071333"/><stop offset=".95" stop-color="#255999"/>' +
      '</linearGradient></defs>' +
      Array.from({ length: 52 }, (_, j) =>
        `<path transform="translate(${j * 2} ${j * 2})" d="M-110 293Q-53 125 82 152C232 178 154 -15 339 10L345 310Z" fill="url(#hxPosterGrad)" stroke="#78acf444" stroke-width=".9"/>`
      ).join('')
    );
  }

  function renderDashboardView() {
    const a = (state.analytics && state.analytics.visitorsCard) || state.analytics || { pageViews: 0, totalEvents: 0, conversionRate: 0, growthPct: null, series: [], contactStarts: 0, uniqueVisitors: 0, engagementRate: 0 };
    const totalInq = state.inquiries.length;
    const completedCount = state.projects.filter((p) => p.status === 'completed').length;
    const inReviewCount = state.projects.filter((p) => p.status === 'in_review').length;
    const activeProjectsCount = state.projects.filter((p) => ['pending', 'in_progress', 'on_hold'].includes(p.status)).length;

    const owner = state.settings || {
      display_name: 'Muhammad Hasnain',
      brand_name: 'HXSN Digital Technologies',
      title: 'Digital Marketer & Web Developer',
      availability_status: 'available'
    };
    const availLabels = {
      available: 'Available',
      limited: 'Limited',
      booked: 'Booked',
      unavailable: 'Unavailable'
    };
    const availPillText = availLabels[owner.availability_status] || 'Available';
    const hasGrowth = a.growthPct !== null && a.growthPct !== undefined && Number(a.pageViews || 0) > 0;
    const growthLabel = hasGrowth ? `${a.growthPct >= 0 ? '↑' : '↓'} ${Math.abs(a.growthPct)}%` : '';
    const periodLabel = state.barPeriod === 'daily' ? 'Daily' : state.barPeriod === 'yearly' ? 'Yearly' : 'Monthly';

    const chipSvg = '<svg class="hx-chip" viewBox="0 0 52 40" aria-hidden="true"><path d="M0 10H13L19 16V24L13 30H0M52 10H39L33 16V24L39 30H52M0 20H19M33 20H52M13 0V10M39 0V10M13 40V30M39 40V30M19 16H33M19 24H33" stroke="#607288" fill="none"/></svg>';

    const deckCards = [
      { key: 'completed', label: 'Completed projects', shortLabel: 'Completed', count: completedCount, badge: 'Done' },
      { key: 'in_review', label: 'In review', shortLabel: 'In review', count: inReviewCount, badge: 'Review' },
      { key: 'active', label: 'Active projects', shortLabel: 'Active projects', count: activeProjectsCount, badge: availPillText }
    ];

    const viewRoot = $('#viewContainer');
    viewRoot.innerHTML = `
      <div class="dash-grid">
        <section class="hx-sec hx-chart">
          <div class="hx-row">
            <div>
              <h2>Website visitors</h2>
              <div class="hx-num">${Number(a.pageViews || 0).toLocaleString()}${growthLabel ? `<span class="hx-up">${escapeHtml(growthLabel)}</span>` : ''}</div>
              ${state.dashboardResetAt ? `<button type="button" id="dashHistoryJump" class="hx-mut" style="background:none;border:0;padding:2px 0 0;cursor:pointer;">Fresh since ${escapeHtml(formatPkt(state.dashboardResetAt))} · View History ›</button>` : ''}
            </div>
            <div class="hx-range" id="analyticsFilters">
              ${[
                { d: 365, l: '1 year' },
                { d: 180, l: '6 months' },
                { d: 90, l: '3 months' },
                { d: 30, l: '1 month' },
                { d: 7, l: '7 days' },
                { d: 1, l: 'Today' }
              ]
                .map((f) => `<button type="button" class="${state.analyticsDays === f.d ? 'sel' : ''}" data-days="${f.d}">${f.l}</button>`)
                .join('')}
            </div>
          </div>
          <div id="areaChartBox" class="hx-plot"></div>
          <div class="hx-months" id="hxMonths"></div>
          <div class="hx-legend">
            <b></b>Visitors <b class="is-ret"></b>Engaged Sessions
            <div class="grow"></div>
            <span class="hx-mut">Unique: ${Number(a.uniqueVisitors || 0).toLocaleString()} · Engaged: ${a.engagementRate || 0}% · Events: ${Number(a.totalEvents || 0).toLocaleString()} · Conv: ${a.conversionRate || 0}%</span>
          </div>
        </section>

        <section class="hx-sec hx-right">
          <div class="hx-row">
            <h2>Client projects</h2>
            <button type="button" id="rpViewAllBtn" class="hx-pill">View all ›</button>
          </div>
          <div class="hx-stack" id="hxDeckStack" aria-label="Project status card stack">
            ${deckCards
              .map(
                (c, idx) => `<button type="button" class="hx-deck" data-pos="${idx}" data-project-filter="${c.key}" aria-pressed="${idx === 2}">
                  <div class="strip"><span>${escapeHtml(c.shortLabel)}</span><span>${c.count}</span></div>
                  <div class="face">
                    <div class="hx-row"><strong>HXSN</strong><img src="/images/hxn-admin-logo-128.png" alt="HXSN Digital Technologies"></div>
                    ${chipSvg}
                    <div class="hx-row">
                      <div>${escapeHtml(c.label)}<div class="hx-num">${c.count}</div></div>
                      <span class="hx-up">${escapeHtml(c.badge)}</span>
                    </div>
                  </div>
                </button>`
              )
              .join('')}
          </div>
          <div class="hx-actions">
            <button type="button" id="rpViewDetailBtn" class="hx-act-sched">⤷  Schedule</button>
            <button type="button" id="rpInboxBtn" class="hx-act-inbox">›  Inbox</button>
          </div>
          <div class="hx-row" style="margin-top:18px">
            <h2>Recent enquiries</h2>
            <button type="button" id="rpMsgAllBtn" class="hx-mut" style="background:none;border:0;cursor:pointer;padding:4px 6px;">View all</button>
          </div>
          <div id="hxRecentList">
            ${
              state.inquiries.length
                ? state.inquiries
                    .slice(0, 3)
                    .map(
                      (m) => `<button type="button" class="hx-recent-btn" data-open-id="${escapeHtml(m.id)}" data-ctx-type="inquiry" data-ctx-id="${escapeHtml(m.id)}" data-ctx-label="${escapeHtml(`${m.full_name} (${m.reference_id || 'Enquiry'})`)}">
                        <div class="hx-avatar">${escapeHtml(initials(m.full_name))}</div>
                        <div class="grow">
                          <div class="hx-recent-name">${escapeHtml(m.full_name)}</div>
                          <small>${escapeHtml(m.project_type)} · ${escapeHtml(formatPkt(m.created_at).split(',')[0])}</small>
                        </div>
                        <div style="text-align:right">
                          <div style="font-size:13px;font-weight:600">${escapeHtml(m.budget || 'TBD')}</div>
                          <span class="hx-state">${escapeHtml(m.status || 'new')}</span>
                        </div>
                      </button>`
                    )
                    .join('')
                : `<div class="hx-empty">
                    <i aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M2 5h20v14H2z M2 6l10 8L22 6"/></svg></i>
                    No enquiries yet
                    <small>Your inbox is clear.</small>
                  </div>`
            }
          </div>
        </section>

        <section class="hx-sec hx-poster">
          <div class="hx-poster-brand">
            <img src="/images/hxn-admin-logo-128.png" alt="HXSN Digital Technologies">
            <span>HXSN DIGITAL TECH</span>
          </div>
          <h2>${escapeHtml(owner.brand_name || 'HXSN Digital Technologies')}</h2>
          <p>${escapeHtml(owner.display_name || 'Muhammad Hasnain')}<br>${escapeHtml(owner.title || 'Digital Marketer & Web Developer')}</p>
          <svg class="hx-art" viewBox="0 0 300 260" preserveAspectRatio="none" aria-hidden="true">${buildPosterWavePaths()}</svg>
          <div class="grow"></div>
          <a class="hx-poster-btn" href="https://hasnaindigital-portfolio.vercel.app/" target="_blank" rel="noopener noreferrer">View profile ›</a>
        </section>

        <section class="hx-sec hx-bars">
          <div class="hx-row">
            <h2>Project enquiries</h2>
            <button type="button" id="barRangeBtn" class="hx-pill">${periodLabel} ⌄</button>
          </div>
          <div class="hx-num" id="hxBarCount">${totalInq}</div>
          <div id="barChartBox" class="hx-columns"></div>
        </section>
      </div>`;

    renderAreaChart($('#areaChartBox'), a.series, $('#hxMonths'));
    renderBarChart($('#barChartBox'));

    $$('#analyticsFilters button').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await loadAnalytics(Number(btn.dataset.days));
        renderDashboardView();
      });
    });

    $('#barRangeBtn')?.addEventListener('click', () => {
      const order = ['monthly', 'daily', 'yearly'];
      const idx = order.indexOf(state.barPeriod || 'monthly');
      state.barPeriod = order[(idx + 1) % order.length];
      renderDashboardView();
    });

    // Interactive 3-card deck switching animation (matches HXSN-Animated.html promote())
    const stack = $('#hxDeckStack');
    if (stack) {
      const deck = Array.from(stack.children);
      const promote = (card) => {
        if (!card) return;
        if (card === deck[2]) card = deck[0];
        const i = deck.indexOf(card);
        if (i < 0) return;
        deck.splice(i, 1);
        deck.push(card);
        deck.forEach((el, j) => {
          el.dataset.pos = String(j);
          el.setAttribute('aria-pressed', String(j === 2));
        });
        if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches && typeof card.animate === 'function') {
          card.getAnimations().filter((anim) => !anim.transitionProperty).forEach((anim) => anim.cancel());
          card.animate(
            [{ transform: 'translateY(0)' }, { transform: 'translateY(-10px) scale(1.018)', offset: 0.38 }, { transform: 'translateY(0)' }],
            { duration: 490, easing: 'ease-out' }
          );
        }
      };
      stack.addEventListener('click', (e) => {
        const card = e.target.closest('.hx-deck');
        if (card) promote(card);
      });
      stack.addEventListener('keydown', (e) => {
        if (['ArrowRight', 'ArrowLeft'].includes(e.key)) {
          e.preventDefault();
          const next = deck[e.key === 'ArrowRight' ? 1 : 0];
          promote(next);
          next?.focus({ preventScroll: true });
        }
      });
    }

    $('#rpViewDetailBtn')?.addEventListener('click', () => switchView('schedule'));
    $('#dashHistoryJump')?.addEventListener('click', () => switchView('history'));
    $('#rpInboxBtn')?.addEventListener('click', () => switchView('enquiries'));
    $('#rpViewAllBtn')?.addEventListener('click', () => { state.projectStatusFilter = ''; switchView('projects'); });
    $('#rpMsgAllBtn')?.addEventListener('click', () => switchView('enquiries'));
    $$('[data-open-id]').forEach((el) => el.addEventListener('click', () => openInquiryDrawer(el.dataset.openId)));
  }

  /* ==================== ENQUIRY MANAGEMENT VIEW ==================== */
  function renderEnquiriesView() {
    const q = state.enqSearch.toLowerCase();
    const filtered = state.inquiries.filter((i) => {
      if (state.enqStatus && i.status !== state.enqStatus) return false;
      if (!q) return true;
      return [i.full_name, i.email, i.reference_id, i.project_type, i.project_title, i.description]
        .some((v) => String(v || '').toLowerCase().includes(q));
    });
    const totalPages = Math.max(1, Math.ceil(filtered.length / state.enqPageSize));
    if (state.enqPage > totalPages) state.enqPage = totalPages;
    const start = (state.enqPage - 1) * state.enqPageSize;
    const pageRows = filtered.slice(start, start + state.enqPageSize);

    $('#viewContainer').innerHTML = `
      <section class="card-glass view-panel">
        <div class="toolbar-row">
          <div>
            <h2 style="margin:0;font-size:20px;">Project Enquiries</h2>
            <small style="color:var(--text-secondary)">${filtered.length} matching records</small>
          </div>
          <div class="toolbar-group">
            <input id="enqSearchInput" class="toolbar-input" type="search" value="${escapeHtml(state.enqSearch)}" placeholder="Search client, email, reference, service…">
            <select id="enqStatusFilter" class="toolbar-select">
              <option value="">All Statuses</option>
              ${['new', 'viewed', 'contacted', 'in_discussion', 'qualified', 'converted', 'closed', 'archived', 'spam'].map((s) => `<option value="${s}" ${state.enqStatus === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
            <button type="button" id="enqIncludeTestBtn" class="btn-sm ${state.includeTest ? 'is-orange' : ''}">${state.includeTest ? 'Showing Test Data' : 'Include Test Data'}</button>
          </div>
        </div>
        <div class="data-table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Client</th><th>Service &amp; Budget</th><th>Timeline</th><th>Submitted (PKT)</th><th>Status</th><th>Actions</th></tr>
            </thead>
            <tbody>
              ${
                pageRows.length
                  ? pageRows
                      .map(
                        (i) => `<tr data-ctx-type="inquiry" data-ctx-id="${escapeHtml(i.id)}" data-ctx-label="${escapeHtml(`${i.full_name} (${i.reference_id || 'Enquiry'})`)}">
                          <td><strong>${escapeHtml(i.full_name)}</strong><br><small style="color:var(--text-secondary)">${escapeHtml(i.email)} · ${escapeHtml(i.reference_id || '')}</small></td>
                          <td>${escapeHtml(i.project_type || 'General')}<br><small style="color:var(--mint)">${escapeHtml(i.budget || 'Budget TBD')}</small></td>
                          <td>${escapeHtml(i.timeline || 'Flexible')}</td>
                          <td><small>${escapeHtml(formatPkt(i.created_at))}</small></td>
                          <td>${statusBadge(i.status)}</td>
                          <td style="white-space:nowrap;">
                            <button type="button" class="btn-sm is-orange" data-drawer="${escapeHtml(i.id)}">View Details</button>
                            <a class="btn-sm" href="mailto:${encodeURIComponent(i.email)}?subject=${encodeURIComponent(`Re: ${i.project_title || 'Enquiry'} (${i.reference_id || ''})`)}">Email</a>
                          </td>
                        </tr>`
                      )
                      .join('')
                  : '<tr><td colspan="6"><div class="empty-box">No project enquiries match your filters.</div></td></tr>'
              }
            </tbody>
          </table>
        </div>
        <div class="pager">
          <span>Page ${state.enqPage} of ${totalPages}</span>
          <div style="display:flex;gap:8px;">
            <button type="button" id="enqPrev" class="btn-sm" ${state.enqPage <= 1 ? 'disabled' : ''}>Previous</button>
            <button type="button" id="enqNext" class="btn-sm" ${state.enqPage >= totalPages ? 'disabled' : ''}>Next</button>
          </div>
        </div>
      </section>`;

    $('#enqSearchInput')?.addEventListener('input', (e) => {
      state.enqSearch = e.target.value;
      state.enqPage = 1;
      renderEnquiriesView();
    });
    $('#enqStatusFilter')?.addEventListener('change', (e) => {
      state.enqStatus = e.target.value;
      state.enqPage = 1;
      renderEnquiriesView();
    });
    $('#enqIncludeTestBtn')?.addEventListener('click', async () => {
      state.includeTest = !state.includeTest;
      state.enqPage = 1;
      await loadInquiries();
      renderEnquiriesView();
    });
    $('#enqPrev')?.addEventListener('click', () => { state.enqPage -= 1; renderEnquiriesView(); });
    $('#enqNext')?.addEventListener('click', () => { state.enqPage += 1; renderEnquiriesView(); });
    $$('[data-drawer]').forEach((b) => b.addEventListener('click', () => openInquiryDrawer(b.dataset.drawer)));
  }

  /* ==================== CLIENTS VIEW (CONFIRMED CLIENTS) ==================== */
  function renderClientsView() {
    const clients = state.clients || [];
    $('#viewContainer').innerHTML = `
      <div class="view-panel">
        <section class="card-glass">
          <div class="toolbar-row">
            <div><h2 style="margin:0;font-size:20px;">Confirmed Clients</h2><small style="color:var(--text-secondary)">${clients.length} confirmed client records in Supabase</small></div>
            <button type="button" id="toggleAddClientBtn" class="btn-sm is-orange">+ Add Client</button>
          </div>
          <form id="addClientForm" class="cmd-grid-2" style="margin:12px 0;" hidden>
            <input class="toolbar-input" name="full_name" required placeholder="Full Name">
            <input class="toolbar-input" name="email" type="email" required placeholder="Email Address">
            <input class="toolbar-input" name="phone" placeholder="Phone / WhatsApp">
            <input class="toolbar-input" name="company" placeholder="Company">
            <input class="toolbar-input" name="country" placeholder="Country">
            <input class="toolbar-input" name="service" placeholder="Primary Service (e.g. Web Development)">
            <button type="submit" class="btn-sm is-orange" style="grid-column:1/-1;padding:10px 14px;">Save Confirmed Client</button>
          </form>
          <div class="data-table-wrap">
            <table class="data-table">
              <thead><tr><th>Client</th><th>Company &amp; Country</th><th>Services</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                ${
                  clients.length
                    ? clients.map((c) => {
                        const wa = normalizeWaUrl(c.phone);
                        return `<tr>
                          <td><strong>${escapeHtml(c.full_name)}</strong><br><small style="color:var(--text-secondary)">${escapeHtml(c.client_code)} · ${escapeHtml(c.email)}</small></td>
                          <td>${escapeHtml(c.company || '—')}<br><small style="color:var(--text-muted)">${escapeHtml(c.country || '—')}</small></td>
                          <td>${escapeHtml((c.associated_services || []).join(', ') || 'General')}</td>
                          <td>${statusBadge(c.status)}</td>
                          <td style="white-space:nowrap;">
                            <a class="btn-sm is-orange" href="mailto:${encodeURIComponent(c.email)}">Email</a>
                            ${wa ? `<a class="btn-sm" href="${wa}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ''}
                            <button type="button" class="btn-sm" data-archive-client="${escapeHtml(c.id)}" data-next-status="${c.status === 'archived' ? 'active' : 'archived'}">${c.status === 'archived' ? 'Restore' : 'Archive'}</button>
                          </td>
                        </tr>`;
                      }).join('')
                    : '<tr><td colspan="5"><div class="empty-box">No confirmed clients yet. Add a client manually or convert a genuine enquiry.</div></td></tr>'
                }
              </tbody>
            </table>
          </div>
        </section>
      </div>`;

    $('#toggleAddClientBtn')?.addEventListener('click', () => {
      const f = $('#addClientForm');
      if (f) f.hidden = !f.hidden;
    });
    $('#addClientForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target));
      const { res, data } = await apiJson('/api/admin-clients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (!res.ok) { toast(data.error || 'Could not add client.'); return; }
      toast(`Client ${data.client.client_code} saved.`);
      await loadClients();
      renderClientsView();
    });
    $$('[data-archive-client]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const { res } = await apiJson('/api/admin-clients', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: btn.dataset.archiveClient, status: btn.dataset.nextStatus })
        });
        if (res.ok) { toast('Client status updated.'); await loadClients(); renderClientsView(); }
      })
    );
  }

  /* ==================== PROJECTS MANAGEMENT VIEW ==================== */
  function renderProjectsView() {
    const projects = (state.projects || []).filter((p) => !state.projectStatusFilter || p.status === state.projectStatusFilter);
    const todayIso = new Date().toISOString().slice(0, 10);
    $('#viewContainer').innerHTML = `
      <div class="view-panel">
        <section class="card-glass">
          <div class="toolbar-row">
            <div><h2 style="margin:0;font-size:20px;">Projects</h2><small style="color:var(--text-secondary)">${projects.length} project records</small></div>
            <div class="toolbar-group">
              <select id="projFilterSel" class="toolbar-select">
                <option value="">All Statuses</option>
                ${['pending', 'in_progress', 'in_review', 'on_hold', 'completed', 'cancelled', 'archived'].map((s) => `<option value="${s}" ${state.projectStatusFilter === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
              <button type="button" id="toggleAddProjBtn" class="btn-sm is-orange">+ New Project</button>
            </div>
          </div>
          <form id="addProjForm" class="cmd-grid-2" style="margin:12px 0;" hidden>
            <input class="toolbar-input" name="name" required placeholder="Project Name">
            <select class="toolbar-select" name="client_id">
              <option value="">No Client Linked</option>
              ${(state.clients || []).map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.full_name)} (${escapeHtml(c.client_code)})</option>`).join('')}
            </select>
            <input class="toolbar-input" name="service_category" placeholder="Service Category (e.g. Web Development)" value="Web Development">
            <input class="toolbar-input" name="agreed_budget" type="number" step="0.01" placeholder="Agreed Budget (USD)">
            <input class="toolbar-input" name="deadline" type="date" aria-label="Deadline">
            <select class="toolbar-select" name="priority">
              ${['low', 'medium', 'high', 'urgent'].map((pr) => `<option value="${pr}" ${pr === 'medium' ? 'selected' : ''}>Priority: ${pr}</option>`).join('')}
            </select>
            <button type="submit" class="btn-sm is-orange" style="grid-column:1/-1;padding:10px 14px;">Create Project</button>
          </form>
          <div class="data-table-wrap">
            <table class="data-table">
              <thead><tr><th>Project</th><th>Client</th><th>Deadline</th><th>Progress</th><th>Status</th></tr></thead>
              <tbody>
                ${
                  projects.length
                    ? projects.map((p) => {
                        const overdue = p.deadline && p.deadline < todayIso && !['completed', 'cancelled', 'archived'].includes(p.status);
                        return `<tr>
                          <td><strong>${escapeHtml(p.name)}</strong><br><small style="color:var(--text-secondary)">${escapeHtml(p.project_code)} · ${escapeHtml(p.service_category)}</small></td>
                          <td>${escapeHtml(p.clients?.full_name || 'Unassigned')}</td>
                          <td>${escapeHtml(p.deadline || '—')} ${overdue ? '<span class="danger-pill">Overdue</span>' : ''}</td>
                          <td>${Number(p.progress || 0)}%</td>
                          <td>
                            <select class="toolbar-select" data-proj-status="${escapeHtml(p.id)}">
                              ${['pending', 'in_progress', 'in_review', 'on_hold', 'completed', 'cancelled', 'archived'].map((s) => `<option value="${s}" ${s === p.status ? 'selected' : ''}>${s}</option>`).join('')}
                            </select>
                          </td>
                        </tr>`;
                      }).join('')
                    : '<tr><td colspan="5"><div class="empty-box">No projects yet. Create a project or convert an enquiry.</div></td></tr>'
                }
              </tbody>
            </table>
          </div>
        </section>
      </div>`;

    $('#projFilterSel')?.addEventListener('change', (e) => { state.projectStatusFilter = e.target.value; renderProjectsView(); });
    $('#toggleAddProjBtn')?.addEventListener('click', () => { const f = $('#addProjForm'); if (f) f.hidden = !f.hidden; });
    $('#addProjForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target));
      const { res, data } = await apiJson('/api/admin-projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (!res.ok) { toast(data.error || 'Could not create project.'); return; }
      toast(`Project ${data.project.project_code} created.`);
      await loadProjects();
      renderProjectsView();
    });
    $$('[data-proj-status]').forEach((sel) =>
      sel.addEventListener('change', async () => {
        const { res } = await apiJson('/api/admin-projects', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: sel.dataset.projStatus, status: sel.value })
        });
        if (res.ok) { toast('Project status updated.'); await loadProjects(); renderProjectsView(); }
      })
    );
  }

  /* ==================== SERVICES PERFORMANCE VIEW ==================== */
  function renderServicesView() {
    const services = ['Web Development', 'SEO Services', 'Digital Marketing', 'UI/UX Design', 'Python Automation', 'AI Assistant'];
    const rows = services.map((svc) => {
      const inqCount = state.inquiries.filter((i) => String(i.project_type || '').toLowerCase().includes(svc.split(' ')[0].toLowerCase())).length;
      const projCount = state.projects.filter((p) => String(p.service_category || '').toLowerCase().includes(svc.split(' ')[0].toLowerCase())).length;
      return { svc, inqCount, projCount };
    });
    $('#viewContainer').innerHTML = `
      <section class="card-glass view-panel">
        <h2 style="margin:0 0 14px;font-size:20px;">Services Performance</h2>
        <div class="kpi-strip">
          ${rows.map((r) => `<div class="kpi-box"><small>${escapeHtml(r.svc)}</small><strong>${r.inqCount} Enquiries</strong><small>${r.projCount} Active Projects</small></div>`).join('')}
        </div>
      </section>`;
  }

  /* ==================== CALENDAR / SCHEDULE VIEW ==================== */
  function renderScheduleView() {
    const items = state.schedules || [];
    $('#viewContainer').innerHTML = `
      <section class="card-glass view-panel">
        <div class="toolbar-row">
          <div><h2 style="margin:0;font-size:20px;">Calendar &amp; Schedule</h2><small style="color:var(--text-secondary)">${items.length} scheduled items</small></div>
          <button type="button" id="toggleAddSchedBtn" class="btn-sm is-orange">+ Schedule Meeting</button>
        </div>
        <form id="addSchedForm" class="cmd-grid-2" style="margin:12px 0;" hidden>
          <input class="toolbar-input" name="title" required placeholder="Meeting / Follow-up Title">
          <select class="toolbar-select" name="event_type">
            <option value="meeting">Meeting</option>
            <option value="follow_up">Follow-up</option>
            <option value="deadline">Deadline</option>
            <option value="reminder">Reminder</option>
          </select>
          <input class="toolbar-input" name="scheduled_at" type="datetime-local" required>
          <input class="toolbar-input" name="notes" placeholder="Notes">
          <button type="submit" class="btn-sm is-orange" style="grid-column:1/-1;padding:10px 14px;">Save Schedule Item</button>
        </form>
        <div class="msg-list">
          ${
            items.length
              ? items.map((s) => `<div class="msg-row" style="cursor:default;">
                  <div><div class="msg-name">${escapeHtml(s.title)}</div><div class="msg-sub">${escapeHtml(s.event_type)} · ${escapeHtml(formatPkt(s.scheduled_at))}</div></div>
                  <div style="display:flex;gap:8px;align-items:center;">${statusBadge(s.status)}
                    ${s.status === 'scheduled' ? `<button type="button" class="btn-sm" data-done-sched="${escapeHtml(s.id)}">Done</button>` : ''}
                  </div>
                </div>`).join('')
              : '<div class="empty-box">No meetings scheduled.</div>'
          }
        </div>
      </section>`;
    $('#toggleAddSchedBtn')?.addEventListener('click', () => { const f = $('#addSchedForm'); if (f) f.hidden = !f.hidden; });
    $('#addSchedForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target));
      const { res, data } = await apiJson('/api/admin-schedules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (!res.ok) { toast(data.error || 'Could not save schedule.'); return; }
      toast('Meeting scheduled.');
      await loadSchedules();
      renderScheduleView();
    });
    $$('[data-done-sched]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const { res } = await apiJson('/api/admin-schedules', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: btn.dataset.doneSched, status: 'completed' })
        });
        if (res.ok) { toast('Marked completed.'); await loadSchedules(); renderScheduleView(); }
      })
    );
  }

  /* ==================== WEBSITE ANALYTICS FULL VIEW ==================== */
  function renderAnalyticsFullView() {
    const a = state.analytics || {
      pageViews: 0,
      uniqueVisitors: 0,
      engagedSessions: 0,
      engagementRate: 0,
      avgEventsPerSession: 0,
      assistantInteractions: 0,
      totalEvents: 0,
      contactStarts: 0,
      contactSuccesses: 0,
      conversionRate: 0,
      topPaths: [],
      topReferrers: [],
      topServices: [],
      devices: {},
      series: []
    };
    const renderMeterList = (items, labelKey, countKey = 'count', emptyText = 'No measurements recorded yet.') => {
      if (!items || !items.length) return `<div class="empty-box">${escapeHtml(emptyText)}</div>`;
      const maxC = Math.max(1, ...items.map((x) => Number(x[countKey] || 0)));
      const totalC = Math.max(1, items.reduce((sum, x) => sum + Number(x[countKey] || 0), 0));
      return items
        .map((item) => {
          const val = Number(item[countKey] || 0);
          const pct = Math.round((val / maxC) * 100);
          const share = ((val / totalC) * 100).toFixed(1);
          return `
            <div class="meter-row">
              <div class="meter-head">
                <strong>${escapeHtml(item[labelKey])}</strong>
                <span>${val.toLocaleString()} <small>(${share}%)</small></span>
              </div>
              <div class="meter-track"><div class="meter-fill" style="width:${pct}%"></div></div>
            </div>`;
        })
        .join('');
    };
    const deviceItems = Object.entries(a.devices || {})
      .sort((x, y) => y[1] - x[1])
      .map(([device, count]) => ({ device: device.charAt(0).toUpperCase() + device.slice(1), count }));

    $('#viewContainer').innerHTML = `
      <div class="view-panel">
        <div class="kpi-strip">
          <div class="kpi-box"><small>Page Views (${state.analyticsDays}d)</small><strong>${Number(a.pageViews || 0).toLocaleString()}</strong></div>
          <div class="kpi-box"><small>Unique Visitors</small><strong>${Number(a.uniqueVisitors || 0).toLocaleString()}</strong></div>
          <div class="kpi-box"><small>Engaged Sessions</small><strong style="color:var(--mint)">${Number(a.engagedSessions || 0).toLocaleString()} <small style="font-size:12px;color:var(--text-secondary)">(${a.engagementRate || 0}%)</small></strong></div>
          <div class="kpi-box"><small>Avg Events / Session</small><strong>${a.avgEventsPerSession || 0}</strong></div>
          <div class="kpi-box"><small>Total Events</small><strong>${Number(a.totalEvents || 0).toLocaleString()}</strong></div>
          <div class="kpi-box"><small>Inquiry Starts / Sent</small><strong>${a.contactStarts || 0} / ${a.contactSuccesses || 0}</strong></div>
          <div class="kpi-box"><small>Conversion Rate</small><strong style="color:var(--mint)">${a.conversionRate || 0}%</strong></div>
          <div class="kpi-box"><small>JARVIS AI Chats</small><strong>${Number(a.assistantInteractions || 0).toLocaleString()}</strong></div>
        </div>
        <section class="card-glass card-analytics">
          <div class="card-head">
            <h2 style="margin:0;font-size:18px;">Traffic &amp; Event Trend (Measured)</h2>
            <div class="filter-pills" id="fullAnalyticsFilters">
              ${[365, 180, 90, 30, 7, 1].map((d) => `<button type="button" class="filter-pill ${state.analyticsDays === d && !state.analyticsFrom ? 'is-active' : ''}" data-days="${d}">${d === 365 ? '1Y' : d === 1 ? 'Today' : `${d}D`}</button>`).join('')}
            </div>
          </div>
          <form id="customRangeForm" class="toolbar-group" style="margin-bottom:12px;">
            <input class="toolbar-input" type="date" name="from" value="${escapeHtml(state.analyticsFrom)}" aria-label="From date">
            <input class="toolbar-input" type="date" name="to" value="${escapeHtml(state.analyticsTo)}" aria-label="To date">
            <button type="submit" class="btn-sm is-orange">Apply Range</button>
          </form>
          <div id="fullAreaBox" class="chart-box"></div>
        </section>
        <div class="analytics-breakdown-grid">
          <section class="card-glass">
            <h3 style="margin:0 0 12px;font-size:16px;">Top Tracked Pages</h3>
            ${renderMeterList(a.topPaths, 'path', 'count', 'No page path breakdown recorded yet.')}
          </section>
          <section class="card-glass">
            <h3 style="margin:0 0 12px;font-size:16px;">Traffic Sources (Referrers)</h3>
            ${renderMeterList(a.topReferrers, 'source', 'count', 'No referrer data recorded yet.')}
          </section>
          <section class="card-glass">
            <h3 style="margin:0 0 12px;font-size:16px;">Device Breakdown</h3>
            ${renderMeterList(deviceItems, 'device', 'count', 'No device measurements recorded yet.')}
          </section>
          <section class="card-glass">
            <h3 style="margin:0 0 12px;font-size:16px;">Top Interested Services</h3>
            ${renderMeterList(a.topServices, 'service', 'count', 'No service interactions recorded yet.')}
          </section>
        </div>
      </div>`;
    renderAreaChart($('#fullAreaBox'), a.series);
    $$('#fullAnalyticsFilters button').forEach((btn) =>
      btn.addEventListener('click', async () => {
        await loadAnalytics(Number(btn.dataset.days), '', '');
        renderAnalyticsFullView();
      })
    );
    $('#customRangeForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      await loadAnalytics(state.analyticsDays, fd.get('from'), fd.get('to'));
      renderAnalyticsFullView();
    });
  }

  /* ==================== EMAIL CENTER VIEW ==================== */
  function renderEmailCenterView() {
    const s = state.security || {};
    const e = s.emailDeliveryHealth || {};
    const p = s.emailProviders || {};
    const recent = s.recentDeliveries || [];
    const attempted = (e.delivered || 0) + (e.accepted || 0) + (e.failed || 0) + (e.bounced || 0) + (e.complained || 0);
    const okCount = (e.delivered || 0) + (e.accepted || 0);
    const rate = attempted ? ((okCount / attempted) * 100).toFixed(1) : '0.0';

    $('#viewContainer').innerHTML = `
      <div class="view-panel">
        <div class="kpi-strip">
          <div class="kpi-box"><small>Total Emails</small><strong>${e.total || 0}</strong></div>
          <div class="kpi-box"><small>Pending / Sending</small><strong>${(e.pending || 0) + (e.sending || 0)}</strong></div>
          <div class="kpi-box"><small>Accepted</small><strong style="color:var(--accent-amber)">${e.accepted || 0}</strong></div>
          <div class="kpi-box"><small>Delivered</small><strong style="color:var(--mint)">${e.delivered || 0}</strong></div>
          <div class="kpi-box"><small>Failed / Bounced</small><strong style="color:var(--danger)">${(e.failed || 0) + (e.bounced || 0)}</strong></div>
          <div class="kpi-box"><small>Complained / Skipped</small><strong>${e.complained || 0} / ${e.skipped || 0}</strong></div>
          <div class="kpi-box"><small>Backup Failover Used</small><strong>${e.backupFailoverUsed || 0}</strong></div>
          <div class="kpi-box"><small>Success Rate</small><strong style="color:var(--mint)">${rate}%</strong></div>
        </div>
        <section class="card-glass">
          <h2 style="margin:0 0 14px;font-size:18px;">Provider &amp; Webhook Status (Credentials Hidden)</h2>
          <div class="kpi-strip">
            <div class="kpi-box"><small>Resend API</small><strong>${p.resendConfigured ? '<span class="mint-pill">Configured</span>' : '<span class="danger-pill">Missing</span>'}</strong></div>
            <div class="kpi-box"><small>Gmail SMTP Fallback</small><strong>${p.smtpConfigured ? '<span class="mint-pill">Active</span>' : '<span class="amber-pill">Inactive</span>'}</strong></div>
            <div class="kpi-box"><small>Resend Webhook</small><strong>${p.webhookConfigured ? '<span class="mint-pill">Verified</span>' : '<span class="amber-pill">Not Configured</span>'}</strong></div>
          </div>
        </section>
        <section class="card-glass">
          <h2 style="margin:0 0 12px;font-size:18px;">Recent Delivery Records</h2>
          <div class="msg-list">
            ${
              recent.length
                ? recent.map((d) => `<div class="msg-row" style="cursor:default;">
                    <div><div class="msg-name">${escapeHtml(d.deliveryType || 'email')}</div><div class="msg-sub">${escapeHtml(formatPkt(d.updatedAt || d.deliveredAt))}</div></div>
                    <div style="display:flex;gap:8px;align-items:center;">
                      ${statusBadge(d.status)}
                      ${d.status === 'failed' && d.inquiryId ? `<button type="button" class="btn-sm is-orange" data-retry-email="${escapeHtml(d.inquiryId)}">Retry</button>` : ''}
                    </div>
                  </div>`).join('')
                : '<div class="empty-box">No email delivery logs yet.</div>'
            }
          </div>
        </section>
      </div>`;
    $$('[data-retry-email]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        const { res, data } = await apiJson('/api/admin-email-retry', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ inquiryId: btn.dataset.retryEmail })
        });
        toast(res.ok && data.emailSent ? 'Email retry delivered.' : (data.error || 'Email retry queued.'));
        await loadSecurity();
        renderEmailCenterView();
      })
    );
  }

  /* ==================== AI ASSISTANT VIEW ==================== */
  function renderAiAssistantView() {
    $('#viewContainer').innerHTML = `
      <section class="card-glass view-panel">
        <div>
          <h2 style="margin:0;font-size:20px;">Owner Client History Assistant</h2>
          <small style="color:var(--text-secondary)">Query your encrypted Supabase enquiry records securely</small>
        </div>
        <form id="cmdAiForm" class="toolbar-group">
          <input id="cmdAiInput" class="toolbar-input" style="max-width:none;" type="text" value="Give me all client history" placeholder="Ask about recent leads, budgets, or services…">
          <button type="submit" class="btn-sm is-orange" style="padding:11px 18px;">Ask Assistant</button>
        </form>
        <div id="cmdAiReply" style="font-size:13.5px;color:var(--mint);"></div>
        <div id="cmdAiResults" class="msg-list"></div>
      </section>`;

    $('#cmdAiForm')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const q = $('#cmdAiInput').value.trim();
      if (!q) return;
      $('#cmdAiReply').textContent = 'Retrieving secure client history…';
      const { res, data } = await apiJson('/api/admin-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: q })
      });
      if (!res.ok) {
        $('#cmdAiReply').textContent = data.error || 'Unable to query assistant.';
        return;
      }
      $('#cmdAiReply').textContent = data.reply || 'Done.';
      $('#cmdAiResults').innerHTML = (data.clientHistory || [])
        .map(
          (i) => `<div class="msg-row" data-open-id="${escapeHtml(i.id)}">
            <div class="msg-left">
              <div class="msg-avatar">${escapeHtml(initials(i.full_name))}</div>
              <div><div class="msg-name">${escapeHtml(i.full_name)} · ${escapeHtml(i.project_title || '')}</div><div class="msg-sub">${escapeHtml(i.email)} · ${escapeHtml(i.description || '').slice(0, 120)}</div></div>
            </div>
            <div class="msg-right"><span class="msg-budget">${escapeHtml(i.budget || 'TBD')}</span>${statusBadge(i.status)}</div>
          </div>`
        )
        .join('') || '<div class="empty-box">No matching records returned.</div>';
      $$('#cmdAiResults [data-open-id]').forEach((el) => el.addEventListener('click', () => openInquiryDrawer(el.dataset.openId)));
    });
  }

  /* ==================== NEWSLETTER VIEW ==================== */
  function renderNewsletterView() {
    $('#viewContainer').innerHTML = `
      <section class="card-glass view-panel">
        <div class="toolbar-row">
          <div><h2 style="margin:0;font-size:20px;">Newsletter Subscribers</h2><small style="color:var(--text-secondary)">${state.subscribers.length} subscribers in current view</small></div>
          <select id="nlStatusSel" class="toolbar-select">
            <option value="active">Active</option>
            <option value="pending">Pending Confirmation</option>
            <option value="unsubscribed">Unsubscribed</option>
          </select>
        </div>
        <div class="data-table-wrap">
          <table class="data-table">
            <thead><tr><th>Email</th><th>Source</th><th>Status</th><th>Consent</th><th>Confirmed</th></tr></thead>
            <tbody>
              ${
                state.subscribers.length
                  ? state.subscribers
                      .map((s) => `<tr><td><strong>${escapeHtml(s.email)}</strong></td><td>${escapeHtml(s.source || 'portfolio_footer')}</td><td>${statusBadge(s.status)}</td><td><small>${escapeHtml(formatPkt(s.consent_at || s.created_at))}</small></td><td><small>${s.confirmed_at ? escapeHtml(formatPkt(s.confirmed_at)) : 'Pending'}</small></td></tr>`)
                      .join('')
                  : '<tr><td colspan="5"><div class="empty-box">No subscribers in this status.</div></td></tr>'
              }
            </tbody>
          </table>
        </div>
      </section>`;
    $('#nlStatusSel')?.addEventListener('change', async (e) => {
      await loadSubscribers(e.target.value);
      renderNewsletterView();
    });
  }

  /* ==================== SECURITY CENTER VIEW ==================== */
  function renderSecurityView() {
    const s = state.security || {};
    const twoFa = s.twoFactor || {};
    const auth = s.authStats || {};
    const rl = s.rateLimitStats || {};
    const events = s.securityEvents || [];
    const alerts = s.alertHistory || [];
    const lastBackup = s.lastBackup || {};

    $('#viewContainer').innerHTML = `
      <div class="view-panel">
        <div class="kpi-strip">
          <div class="kpi-box"><small>2FA Enforcement</small><strong>${twoFa.enabled ? '<span class="mint-pill">ACTIVE</span>' : '<span class="amber-pill">OPTIONAL</span>'}</strong></div>
          <div class="kpi-box"><small>Recovery Codes</small><strong>${twoFa.recoveryCodesConfigured ? '<span class="mint-pill">Configured</span>' : '<span class="amber-pill">Not Set</span>'}</strong></div>
          <div class="kpi-box"><small>Failed Logins (5m)</small><strong style="color:${auth.failedLoginCount ? 'var(--danger)' : 'var(--mint)'}">${auth.failedLoginCount || 0}</strong></div>
          <div class="kpi-box"><small>Active Sessions</small><strong>${auth.activeSessionCount || 0}</strong></div>
          <div class="kpi-box"><small>Last Backup</small><strong style="font-size:14px;">${lastBackup.lastBackupAt ? escapeHtml(formatPkt(lastBackup.lastBackupAt)) : escapeHtml(lastBackup.status || 'Not run')}</strong></div>
        </div>
        <section class="card-glass">
          <h2 style="margin:0 0 12px;font-size:18px;">Active Rate-Limit Protections</h2>
          <div class="kpi-strip">
            <div class="kpi-box"><small>Contact Form</small><strong>${rl.contactPerMinute || 5} / min</strong></div>
            <div class="kpi-box"><small>AI Per User</small><strong>${rl.chatDailyPerUser || 150} / day</strong></div>
            <div class="kpi-box"><small>AI Global Cap</small><strong>${rl.aiDailyGlobalMax || 2000} / day</strong></div>
            <div class="kpi-box"><small>Outbound Email Cap</small><strong>${rl.outboundEmailsPerHour || 100} / hr</strong></div>
          </div>
        </section>
        <section class="card-glass">
          <h2 style="margin:0 0 12px;font-size:18px;">Security Event &amp; Alert History (${alerts.length} alerts)</h2>
          <div class="msg-list">
            ${
              events.length
                ? events
                    .map(
                      (ev) => `<div class="msg-row" style="cursor:default;">
                        <div>
                          <div class="msg-name">${escapeHtml(ev.category)} · ${escapeHtml(ev.pktTimestamp || ev.timestamp)}</div>
                          <div class="msg-sub">${escapeHtml(ev.summary)} — Action: ${escapeHtml(ev.recommendedAction || '')}</div>
                        </div>
                        ${statusBadge(ev.severity === 'high' || ev.severity === 'critical' ? 'failed' : ev.severity === 'medium' ? 'pending' : 'active')}
                      </div>`
                    )
                    .join('')
                : '<div class="empty-box">No suspicious security events recorded on this instance.</div>'
            }
          </div>
        </section>
      </div>`;
  }

  /* ==================== ACTIVITY LOGS & SETTINGS ==================== */
  function renderActivityView() {
    const events = state.security?.securityEvents || [];
    const deliveries = state.security?.recentDeliveries || [];
    $('#viewContainer').innerHTML = `
      <div class="view-panel">
        <section class="card-glass">
          <h2 style="margin:0 0 12px;font-size:18px;">Recent Email Delivery Events</h2>
          <div class="msg-list">
            ${
              deliveries.length
                ? deliveries
                    .map((d) => `<div class="msg-row" style="cursor:default;"><div><div class="msg-name">${escapeHtml(d.deliveryType)}</div><div class="msg-sub">${escapeHtml(formatPkt(d.updatedAt || d.deliveredAt))}</div></div>${statusBadge(d.status)}</div>`)
                    .join('')
                : '<div class="empty-box">No delivery logs loaded.</div>'
            }
          </div>
        </section>
        <section class="card-glass">
          <h2 style="margin:0 0 12px;font-size:18px;">Admin &amp; Security Audit Trail</h2>
          <div class="msg-list">
            ${
              events.length
                ? events.map((ev) => `<div class="msg-row" style="cursor:default;"><div><div class="msg-name">${escapeHtml(ev.category)}</div><div class="msg-sub">${escapeHtml(ev.summary)} · ${escapeHtml(ev.pktTimestamp || '')}</div></div>${statusBadge(ev.severity)}</div>`).join('')
                : '<div class="empty-box">No audit events recorded in this serverless instance yet.</div>'
            }
          </div>
        </section>
      </div>`;
  }

  function renderSettingsView() {
    const s = state.settings || {};
    $('#viewContainer').innerHTML = `
      <div class="view-panel">
        <section class="card-glass">
          <h2 style="margin:0 0 14px;font-size:20px;">Owner Profile &amp; Portfolio Availability</h2>
          <form id="ownerSettingsForm" class="cmd-grid-2">
            <input class="toolbar-input" name="display_name" value="${escapeHtml(s.display_name || 'Muhammad Hasnain')}" placeholder="Display Name">
            <input class="toolbar-input" name="title" value="${escapeHtml(s.title || 'Digital Marketer & Web Developer')}" placeholder="Professional Title">
            <input class="toolbar-input" name="contact_email" type="email" value="${escapeHtml(s.contact_email || 'muhammadhasnayn007@gmail.com')}" placeholder="Business Email">
            <select class="toolbar-select" name="availability_status">
              ${[
                { k: 'available', l: 'Available for Projects' },
                { k: 'limited', l: 'Limited Availability' },
                { k: 'booked', l: 'Currently Booked' },
                { k: 'unavailable', l: 'Unavailable' }
              ].map((o) => `<option value="${o.k}" ${o.k === (s.availability_status || 'available') ? 'selected' : ''}>${o.l}</option>`).join('')}
            </select>
            <textarea class="toolbar-input" name="bio" style="grid-column:1/-1;min-height:80px;" placeholder="Owner bio">${escapeHtml(s.bio || '')}</textarea>
            <button type="submit" class="btn-sm is-orange" style="grid-column:1/-1;padding:11px 16px;">Save Profile &amp; Sync Availability</button>
          </form>
        </section>
        <section class="card-glass">
          <h2 style="margin:0 0 12px;font-size:18px;">System &amp; Security Controls</h2>
          <div class="kpi-strip">
            <div class="kpi-box"><small>Display Theme</small><strong>${state.theme === 'light' ? 'Light Slate' : 'Midnight Cobalt'}</strong><br><button type="button" id="settingsThemeBtn" class="btn-sm is-orange">Toggle Theme</button></div>
            <div class="kpi-box"><small>Password Recovery</small><strong>Supabase Auth</strong><br><a href="/reset-password.html" class="btn-sm">Reset Page</a></div>
            <div class="kpi-box"><small>2FA Protection</small><strong>${state.security?.twoFactor?.enabled ? 'Active' : 'Optional'}</strong><br><small style="margin-top:6px;">Managed via Vercel Sensitive Env</small></div>
          </div>
        </section>
      </div>`;
    $('#settingsThemeBtn')?.addEventListener('click', toggleTheme);
    $('#ownerSettingsForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target));
      const { res, data } = await apiJson('/api/admin-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (!res.ok) { toast(data.error || 'Could not update settings.'); return; }
      state.settings = data.settings;
      syncProfileChrome();
      toast('Owner profile and availability saved.');
    });
  }

  async function renderHistoryView() {
    const root = $('#viewContainer');
    if (!state.dashboardResetAt) {
      root.innerHTML = `
        <section class="card-glass view-panel">
          <div class="toolbar-row">
            <div>
              <h2 style="margin:0;font-size:20px;">Pre-Reset History</h2>
              <small style="color:var(--text-secondary)">No Start Fresh reset has been triggered yet. All records are currently shown on your main dashboard.</small>
            </div>
            <button type="button" id="histTriggerFreshBtn" class="btn-sm is-orange">Start Fresh</button>
          </div>
          <div class="empty-box">When you use <strong>Start Fresh</strong>, all previous enquiries, projects, clients, and analytics will be preserved here.</div>
        </section>`;
      $('#histTriggerFreshBtn')?.addEventListener('click', () => { const m = $('#startFreshModal'); if (m) m.hidden = false; });
      return;
    }

    root.innerHTML = `<section class="card-glass view-panel"><h2 style="margin:0;font-size:20px;">Loading History…</h2></section>`;
    try {
      const [inqRes, projRes, cliRes, anaRes] = await Promise.all([
        apiJson('/api/admin-inquiries?history=1&includeTest=1'),
        apiJson('/api/admin-projects?history=1'),
        apiJson('/api/admin-clients?history=1'),
        apiJson(`/api/admin-analytics?days=${state.analyticsDays}&history=1`)
      ]);
      const histInq = inqRes.data?.inquiries || [];
      const histProj = projRes.data?.projects || [];
      const histClients = cliRes.data?.clients || [];
      const histAna = anaRes.data || {};
      const openInq = histInq.filter((i) => !['closed', 'archived', 'spam', 'converted'].includes(i.status)).length;
      const activeProj = histProj.filter((p) => ['pending', 'in_progress', 'in_review', 'on_hold'].includes(p.status)).length;

      root.innerHTML = `
        <div class="view-panel">
          <section class="card-glass">
            <div class="toolbar-row">
              <div>
                <h2 style="margin:0;font-size:20px;">Pre-Reset History</h2>
                <small style="color:var(--text-secondary)">Preserved records created before ${escapeHtml(formatPkt(state.dashboardResetAt))}</small>
              </div>
              <button type="button" id="histBackDashBtn" class="btn-sm">Back to Fresh Dashboard</button>
            </div>
          </section>
          <div class="kpi-strip">
            <div class="kpi-box"><small>Historical Page Views</small><strong>${Number(histAna.pageViews || 0).toLocaleString()}</strong></div>
            <div class="kpi-box"><small>Pre-Reset Enquiries</small><strong>${histInq.length}</strong></div>
            <div class="kpi-box"><small>Open Enquiries</small><strong style="color:var(--accent-amber)">${openInq}</strong></div>
            <div class="kpi-box"><small>Pre-Reset Projects</small><strong>${histProj.length}</strong></div>
            <div class="kpi-box"><small>Active Projects</small><strong style="color:var(--mint)">${activeProj}</strong></div>
            <div class="kpi-box"><small>Pre-Reset Clients</small><strong>${histClients.length}</strong></div>
          </div>
          <section class="card-glass">
            <h3 style="margin:0 0 12px;font-size:17px;">Pre-Reset Enquiries (${histInq.length})</h3>
            <div class="data-table-wrap">
              <table class="data-table">
                <thead><tr><th>Client</th><th>Service &amp; Budget</th><th>Submitted (PKT)</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  ${
                    histInq.length
                      ? histInq.map((i) => `<tr data-ctx-type="inquiry" data-ctx-id="${escapeHtml(i.id)}" data-ctx-label="${escapeHtml(`${i.full_name} (${i.reference_id || 'Enquiry'})`)}">
                          <td><strong>${escapeHtml(i.full_name)}</strong><br><small style="color:var(--text-secondary)">${escapeHtml(i.email)} · ${escapeHtml(i.reference_id || '')}</small></td>
                          <td>${escapeHtml(i.project_type || 'General')}<br><small style="color:var(--mint)">${escapeHtml(i.budget || 'TBD')}</small></td>
                          <td><small>${escapeHtml(formatPkt(i.created_at))}</small></td>
                          <td>${statusBadge(i.status)}</td>
                          <td><button type="button" class="btn-sm" data-hist-drawer="${escapeHtml(i.id)}">View</button></td>
                        </tr>`).join('')
                      : '<tr><td colspan="5"><div class="empty-box">No pre-reset enquiries recorded.</div></td></tr>'
                  }
                </tbody>
              </table>
            </div>
          </section>
          <section class="card-glass">
            <h3 style="margin:0 0 12px;font-size:17px;">Pre-Reset Client Projects (${histProj.length})</h3>
            <div class="data-table-wrap">
              <table class="data-table">
                <thead><tr><th>Project</th><th>Client</th><th>Budget</th><th>Status</th></tr></thead>
                <tbody>
                  ${
                    histProj.length
                      ? histProj.map((p) => `<tr>
                          <td><strong>${escapeHtml(p.name)}</strong><br><small style="color:var(--text-secondary)">${escapeHtml(p.project_code || '')} · ${escapeHtml(p.service_category || '')}</small></td>
                          <td>${escapeHtml(p.clients?.full_name || 'Unassigned')}</td>
                          <td>${p.agreed_budget ? `$${Number(p.agreed_budget).toLocaleString()}` : 'TBD'}</td>
                          <td>${statusBadge(p.status)}</td>
                        </tr>`).join('')
                      : '<tr><td colspan="4"><div class="empty-box">No pre-reset projects recorded.</div></td></tr>'
                  }
                </tbody>
              </table>
            </div>
          </section>
        </div>`;
      $('#histBackDashBtn')?.addEventListener('click', () => switchView('dashboard'));
      $$('[data-hist-drawer]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = histInq.find((x) => x.id === btn.dataset.histDrawer);
          if (!item) return;
          if (!state.inquiries.some((x) => x.id === item.id)) state.inquiries.push(item);
          openInquiryDrawer(item.id);
        });
      });
    } catch (err) {
      root.innerHTML = `<section class="card-glass view-panel"><div class="empty-box">Could not load historical records: ${escapeHtml(err.message || 'Error')}</div></section>`;
    }
  }

  function animateVisibleNumbers() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    $$('#viewContainer .hx-num, #viewContainer .kpi-box strong').forEach((el) => {
      if (el.children.length > 0) return;
      const raw = el.textContent.trim();
      if (!/^\d[\d,]*$/.test(raw)) return;
      const target = Number(raw.replace(/,/g, ''));
      if (!Number.isFinite(target) || target <= 0) return;
      const start = performance.now();
      const duration = 420;
      const step = (now) => {
        const t = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        el.textContent = Math.round(target * eased).toLocaleString();
        if (t < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }

  let _revealObserver = null;
  function enhanceViewMotion() {
    const root = $('#viewContainer');
    if (!root) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const canTilt = window.matchMedia('(pointer: fine) and (prefers-reduced-motion: no-preference)').matches;

    if (_revealObserver) {
      _revealObserver.disconnect();
      _revealObserver = null;
    }

    // Wrap tables in .table-wrap for clean horizontal scrolling with styled scrollbar
    $$('#viewContainer table').forEach((tbl) => {
      if (!tbl.parentElement?.classList.contains('table-wrap')) {
        const wrap = document.createElement('div');
        wrap.className = 'table-wrap';
        tbl.parentNode.insertBefore(wrap, tbl);
        wrap.appendChild(tbl);
      }
    });

    // Subtle scroll-triggered fade-in/slide-up across all sections (once per element)
    const cards = $$('#viewContainer .card-glass, #viewContainer .hx-sec, #viewContainer .hx-right, #viewContainer .kpi-box');
    if (reduceMotion || typeof IntersectionObserver === 'undefined') {
      cards.forEach((el) => el.classList.add('is-revealed'));
    } else {
      const obsRoot = window.innerWidth > 768 ? root : null;
      _revealObserver = new IntersectionObserver((entries, obs) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-revealed');
            obs.unobserve(entry.target);
          }
        });
      }, { root: obsRoot, threshold: 0.04, rootMargin: '0px 0px 40px 0px' });

      cards.forEach((el, idx) => {
        el.style.setProperty('--stagger-idx', String(Math.min(idx, 6)));
        el.classList.add('saas-reveal');
        _revealObserver.observe(el);
      });
    }

    // Lightweight pointer-only 3D tilt & sheen on KPI/summary cards (not tables/forms/charts)
    if (canTilt) {
      const tiltTargets = $$('#viewContainer .hx-stat, #viewContainer .kpi-box, #viewContainer .hx-poster');
      tiltTargets.forEach((card) => {
        if (card.dataset.tiltBound === '1') return;
        card.dataset.tiltBound = '1';
        card.classList.add('tilt-card');
        card.addEventListener('pointermove', (ev) => {
          const rect = card.getBoundingClientRect();
          if (!rect.width || !rect.height) return;
          const px = (ev.clientX - rect.left) / rect.width;
          const py = (ev.clientY - rect.top) / rect.height;
          const rx = ((0.5 - py) * 5.2).toFixed(2);
          const ry = ((px - 0.5) * 5.2).toFixed(2);
          card.style.setProperty('--tilt-rx', `${rx}deg`);
          card.style.setProperty('--tilt-ry', `${ry}deg`);
          card.style.setProperty('--glow-x', `${(px * 100).toFixed(1)}%`);
          card.style.setProperty('--glow-y', `${(py * 100).toFixed(1)}%`);
          card.style.setProperty('--glow-o', '1');
        }, { passive: true });
        card.addEventListener('pointerleave', () => {
          card.style.setProperty('--tilt-rx', '0deg');
          card.style.setProperty('--tilt-ry', '0deg');
          card.style.setProperty('--glow-o', '0');
        }, { passive: true });
      });
    }
  }

  function renderCurrentView() {
    const activeNav = state.view === 'profile' ? 'settings' : state.view;
    $$('.sb-item[data-view]').forEach((b) => b.classList.toggle('is-active', b.dataset.view === activeNav));
    const map = {
      dashboard: renderDashboardView,
      enquiries: renderEnquiriesView,
      clients: renderClientsView,
      projects: renderProjectsView,
      services: renderServicesView,
      analytics: renderAnalyticsFullView,
      email: renderEmailCenterView,
      assistant: renderAiAssistantView,
      newsletter: renderNewsletterView,
      schedule: renderScheduleView,
      security: renderSecurityView,
      history: renderHistoryView,
      activity: renderActivityView,
      settings: renderSettingsView,
      profile: renderSettingsView
    };
    const root = $('#viewContainer');
    if (root && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      root.classList.remove('view-stage-enter');
      void root.offsetWidth;
      root.classList.add('view-stage-enter');
    }
    (map[state.view] || renderDashboardView)();
    enhanceViewMotion();
    animateVisibleNumbers();
  }

  function switchView(viewName, { pushHistory = true } = {}) {
    const nextView = VALID_DASHBOARD_VIEWS.has(viewName) ? viewName : 'dashboard';
    state.view = nextView;
    if (pushHistory) {
      const targetPath = viewToPath(nextView);
      if (window.location.pathname !== targetPath) {
        window.history.pushState({ view: nextView }, '', targetPath);
      }
    }
    const sb = $('#cmdSidebar');
    if (sb) {
      sb.classList.remove('is-mobile-open');
      $('#mobileMenuBtn')?.setAttribute('aria-expanded', 'false');
    }
    const root = $('#viewContainer');
    if (root) {
      const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
      if (window.innerWidth > 768) {
        root.scrollTo({ top: 0, behavior });
      } else {
        window.scrollTo({ top: 0, behavior });
      }
    }
    renderCurrentView();
  }

  /* ==================== SLIDE-OVER INQUIRY DRAWER ==================== */
  function openInquiryDrawer(id, { focusEdit = false } = {}) {
    const item = state.inquiries.find((i) => i.id === id);
    if (!item) return;
    state.selectedInquiry = item;
    const waUrl = normalizeWaUrl(item.phone);
    $('#drawerBody').innerHTML = `
      <div class="drawer-head">
        <div>
          <span class="amber-pill">${escapeHtml(item.reference_id || 'ENQUIRY')}</span>
          <h3 style="margin:8px 0 2px;font-size:20px;">${escapeHtml(item.full_name)}</h3>
          <small style="color:var(--text-secondary)">${escapeHtml(item.email)} · ${escapeHtml(formatPkt(item.created_at))}</small>
        </div>
        <button type="button" id="closeDrawerBtn" class="btn-sm">Close</button>
      </div>
      <div class="drawer-kv">
        <div><small>Service</small><strong>${escapeHtml(item.project_type || 'General')}</strong></div>
        <div><small>Budget</small><strong>${escapeHtml(item.budget || 'Not specified')}</strong></div>
        <div><small>Timeline</small><strong>${escapeHtml(item.timeline || 'Flexible')}</strong></div>
        <div><small>Preferred Contact</small><strong>${escapeHtml(item.preferred_contact_method || 'Email')}</strong></div>
        <div><small>Company</small><strong>${escapeHtml(item.company || '—')}</strong></div>
        <div><small>Phone / WhatsApp</small><strong>${escapeHtml(item.phone || '—')}</strong></div>
      </div>
      <div>
        <small style="color:var(--text-muted);text-transform:uppercase;font-size:11px;">Project Brief</small>
        <div class="drawer-desc" style="margin-top:6px;">${escapeHtml(item.description || 'No description provided.')}</div>
      </div>
      ${item.ai_summary?.summary ? `<div class="drawer-desc" style="border-color:var(--border-warm)"><strong style="color:var(--accent-amber)">AI Summary:</strong>\n${escapeHtml(item.ai_summary.summary)}</div>` : ''}
      <div class="toolbar-group">
        <select id="drawerStatusSel" class="toolbar-select" style="flex:1;">
          ${['new', 'viewed', 'contacted', 'in_discussion', 'qualified', 'converted', 'closed', 'archived', 'spam'].map((s) => `<option value="${s}" ${s === item.status ? 'selected' : ''}>${s}</option>`).join('')}
        </select>
        <button type="button" id="drawerReadBtn" class="btn-sm">${item.is_read ? 'Mark Unread' : 'Mark Read'}</button>
        <button type="button" id="drawerAiBtn" class="btn-sm">AI Summary</button>
        ${item.attachment_path ? `<button type="button" id="drawerAttachBtn" class="btn-sm">Download File</button>` : ''}
      </div>
      <div class="toolbar-group">
        <button type="button" id="drawerConvertClientBtn" class="btn-sm">Convert to Client</button>
        <button type="button" id="drawerConvertProjBtn" class="btn-sm">Convert to Project</button>
        <button type="button" id="drawerTestBtn" class="btn-sm">${item.is_test ? 'Unmark Test' : 'Mark Test Data'}</button>
      </div>
      <div class="rp-actions">
        <a class="rp-btn-orange" href="mailto:${encodeURIComponent(item.email)}?subject=${encodeURIComponent(`Re: ${item.project_title || 'Your Enquiry'} (${item.reference_id || ''})`)}">Reply by Email</a>
        ${waUrl ? `<a class="rp-btn-dark" style="text-align:center;text-decoration:none;" href="${waUrl}" target="_blank" rel="noopener noreferrer">Contact on WhatsApp</a>` : `<button type="button" id="drawerArchiveBtn" class="rp-btn-dark">Archive</button>`}
      </div>`;

    $('#inquiryDrawer').hidden = false;
    $('#closeDrawerBtn')?.addEventListener('click', () => { state.hasUnsavedEdits = false; $('#inquiryDrawer').hidden = true; });
    if (focusEdit) {
      requestAnimationFrame(() => $('#drawerStatusSel')?.focus());
    }
    $('#drawerReadBtn')?.addEventListener('click', async () => {
      const { res } = await apiJson('/api/admin-inquiries', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, is_read: !item.is_read })
      });
      if (res.ok) { toast('Read status updated.'); await loadInquiries(); openInquiryDrawer(item.id); }
    });
    $('#drawerConvertClientBtn')?.addEventListener('click', async () => {
      const { res, data } = await apiJson('/api/admin-clients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          full_name: item.full_name,
          email: item.email,
          phone: item.phone,
          company: item.company,
          service: item.project_type,
          source_inquiry_id: item.id
        })
      });
      if (!res.ok) { toast(data.error || 'Could not convert to client.'); return; }
      toast(`Converted to client ${data.client.client_code}.`);
      await Promise.all([loadClients(), loadInquiries()]);
      renderCurrentView();
    });
    $('#drawerConvertProjBtn')?.addEventListener('click', async () => {
      const { res, data } = await apiJson('/api/admin-projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: item.project_title || `${item.project_type} — ${item.full_name}`,
          service_category: item.project_type,
          description: item.description,
          source_inquiry_id: item.id
        })
      });
      if (!res.ok) { toast(data.error || 'Could not convert to project.'); return; }
      toast(`Created project ${data.project.project_code}.`);
      await Promise.all([loadProjects(), loadInquiries()]);
      renderCurrentView();
    });
    $('#drawerTestBtn')?.addEventListener('click', async () => {
      const { res } = await apiJson('/api/admin-inquiries', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, is_test: !item.is_test })
      });
      if (res.ok) { toast('Test-data flag updated.'); $('#inquiryDrawer').hidden = true; await loadInquiries(); renderCurrentView(); }
    });
    $('#drawerStatusSel')?.addEventListener('change', async (e) => {
      const { res } = await apiJson('/api/admin-inquiries', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, status: e.target.value })
      });
      if (res.ok) {
        toast('Status updated.');
        await loadInquiries();
        renderCurrentView();
      }
    });
    $('#drawerAiBtn')?.addEventListener('click', async () => {
      toast('Generating AI summary…');
      const { res } = await apiJson('/api/admin-process-inquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, inquiry: item })
      });
      if (res.ok) {
        toast('AI summary saved.');
        await loadInquiries();
        openInquiryDrawer(item.id);
      }
    });
    $('#drawerArchiveBtn')?.addEventListener('click', async () => {
      const { res } = await apiJson('/api/admin-inquiries', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, status: 'archived' })
      });
      if (res.ok) {
        toast('Enquiry archived.');
        $('#inquiryDrawer').hidden = true;
        await loadInquiries();
        renderCurrentView();
      }
    });
    $('#drawerAttachBtn')?.addEventListener('click', async () => {
      const r = await fetch(`/api/admin-attachment?inquiryId=${encodeURIComponent(item.id)}`, { headers: authHeaders() });
      if (!r.ok) { toast('Attachment download failed.'); return; }
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `attachment-${item.reference_id || item.id}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    });
  }

  /* ==================== NOTIFICATIONS, THEME & EVENTS ==================== */
  function renderNotifications() {
    const alerts = state.security?.alertHistory || [];
    const newInqs = state.inquiries.filter((i) => i.status === 'new').slice(0, 4);
    const totalUnread = alerts.length + newInqs.length;
    const badge = $('#notifBadge');
    if (badge) {
      badge.hidden = totalUnread === 0;
      badge.textContent = String(totalUnread);
    }
    const body = $('#notifList');
    if (!body) return;
    const items = [
      ...alerts.map((a) => `<div class="tb-dd-item"><strong>Security: ${escapeHtml(a.category)}</strong><small>${escapeHtml(a.summary)}</small></div>`),
      ...newInqs.map((i) => `<div class="tb-dd-item"><strong>New Enquiry: ${escapeHtml(i.full_name)}</strong><small>${escapeHtml(i.project_type)} · ${escapeHtml(i.budget || 'TBD')}</small></div>`)
    ];
    body.innerHTML = items.length ? items.join('') : '<div class="empty-box" style="padding:14px;">All caught up.</div>';
  }

  function toggleTheme() {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('hxsn_cmd_theme', state.theme);
    if (state.theme === 'light') document.documentElement.setAttribute('data-theme', 'light');
    else document.documentElement.removeAttribute('data-theme');
    if (state.view === 'settings') renderSettingsView();
  }

  async function handleLogout() {
    if (state.token) {
      try {
        await fetch('/api/admin-auth', {
          method: 'POST',
          credentials: 'same-origin',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ action: 'logout' })
        });
      } catch {}
    }
    showLogin('Signed out securely.');
  }

  function bindGlobalEvents() {
    startClock();
    window.addEventListener('popstate', () => {
      if (state.token && window.location.pathname.startsWith('/hxsn-dashboard')) {
        switchView(pathToView(window.location.pathname), { pushHistory: false });
      }
    });

    let pendingMfaCreds = null;

    const LOCK_ICON_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
    const EYE_ICON_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';

    const togglePasswordField = (inputSel, btnSel) => {
      const inp = $(inputSel);
      const btn = $(btnSel);
      if (!inp || !btn) return;
      const isPw = inp.type === 'password';
      inp.type = isPw ? 'text' : 'password';
      btn.setAttribute('aria-pressed', String(isPw));
      btn.innerHTML = isPw ? EYE_ICON_SVG : LOCK_ICON_SVG;
    };

    $('#pwToggleBtn')?.addEventListener('click', () => togglePasswordField('#loginPassword', '#pwToggleBtn'));
    $('#signupPwToggleBtn')?.addEventListener('click', () => togglePasswordField('#signupPassword', '#signupPwToggleBtn'));

    const setAuthMode = (mode) => {
      const loginF = $('#loginForm');
      const mfaF = $('#mfaForm');
      const forgotF = $('#forgotForm');
      const signupF = $('#signupForm');
      const heading = $('#authHeading');
      const topBtn = $('#topAuthSwitchBtn');
      if (loginF) loginF.hidden = mode !== 'login';
      if (mfaF) mfaF.hidden = mode !== 'mfa';
      if (forgotF) forgotF.hidden = mode !== 'forgot';
      if (signupF) signupF.hidden = mode !== 'signup';
      ['#loginFeedback', '#mfaFeedback', '#forgotFeedback', '#signupFeedback'].forEach((sel) => {
        const el = $(sel);
        if (el) { el.className = 'form-feedback'; el.textContent = ''; }
      });
      if (heading) {
        heading.textContent =
          mode === 'signup' ? 'Sign up'
            : mode === 'forgot' ? 'Reset password'
              : mode === 'mfa' ? 'Two-Factor Verification'
                : 'Log in';
      }
      if (topBtn) {
        topBtn.textContent = mode === 'signup' ? 'LOG IN' : 'SIGN UP';
      }
    };

    $('#topAuthSwitchBtn')?.addEventListener('click', () => {
      const isSignup = !$('#signupForm')?.hidden;
      pendingMfaCreds = null;
      setAuthMode(isSignup ? 'login' : 'signup');
    });
    $('#signupBackBtn')?.addEventListener('click', () => { pendingMfaCreds = null; setAuthMode('login'); });
    $('#mfaBackBtn')?.addEventListener('click', () => { pendingMfaCreds = null; setAuthMode('login'); });
    $('#forgotToggleBtn')?.addEventListener('click', () => { pendingMfaCreds = null; setAuthMode('forgot'); });
    $('#forgotCancelBtn')?.addEventListener('click', () => { pendingMfaCreds = null; setAuthMode('login'); });

    const authFetch = async (payload, timeoutMs = 15000) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch('/api/admin-auth', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: controller.signal
        });
        const data = await res.json().catch(() => ({}));
        return { res, data };
      } finally {
        clearTimeout(timer);
      }
    };

    $('#signupForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fb = $('#signupFeedback');
      const btn = $('#signupSubmitBtn');
      if (btn.disabled) return;
      const origText = btn.textContent;
      fb.className = 'form-feedback';
      fb.textContent = 'Submitting registration…';
      btn.disabled = true;
      btn.textContent = 'CREATING…';
      try {
        const raw = Object.fromEntries(new FormData(e.target));
        const { res, data } = await authFetch({ action: 'signup', ...raw }, 15000);
        if (!res.ok || !data.success) {
          if (data.accountExists) {
            fb.innerHTML = `${escapeHtml(data.error || 'Account already exists.')} <button type="button" id="fbGoLoginBtn" class="login-text-link" style="display:inline;margin-left:6px;">Go to Log in ›</button>`;
            $('#fbGoLoginBtn')?.addEventListener('click', () => {
              const em = String(raw.email || '').trim();
              setAuthMode('login');
              if ($('#loginEmail') && em) $('#loginEmail').value = em;
            });
          } else {
            fb.textContent = data.error || 'Unable to register account.';
          }
          return;
        }
        const registeredEmail = String(raw.email || '').trim();
        e.target.reset();
        const sp = $('#signupPassword');
        if (sp) sp.type = 'password';
        setAuthMode('login');
        if ($('#loginEmail') && registeredEmail) $('#loginEmail').value = registeredEmail;
        const loginFb = $('#loginFeedback');
        if (loginFb) {
          loginFb.className = 'form-feedback is-ok';
          loginFb.textContent = data.message || 'Account created successfully.';
        }
      } catch (err) {
        fb.textContent = err?.name === 'AbortError'
          ? 'Request timed out after 15 seconds. Please try again.'
          : 'Network error. Please check your connection and try again.';
      } finally {
        btn.disabled = false;
        btn.textContent = origText;
      }
    });
    $('#forgotForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fb = $('#forgotFeedback');
      const btn = e.target.querySelector('button[type="submit"]');
      if (btn?.disabled) return;
      fb.className = 'form-feedback';
      fb.textContent = 'Sending recovery request…';
      if (btn) btn.disabled = true;
      try {
        const email = new FormData(e.target).get('email');
        const { res, data } = await authFetch({ action: 'forgot-password', email }, 15000);
        if (res.ok) fb.classList.add('is-ok');
        fb.textContent = data.message || data.error || 'If that email is registered, a recovery link has been sent.';
      } catch (err) {
        fb.textContent = err?.name === 'AbortError'
          ? 'Request timed out after 15 seconds. Please try again.'
          : 'Network error. Please try again.';
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    const completeAdminLogin = (data) => {
      pendingMfaCreds = null;
      state.token = data.accessToken;
      state.mfaToken = data.mfaToken || '';
      state.lastSessionSlideAt = Date.now();
      sessionStorage.setItem('hxsn_admin_token', state.token);
      if (state.mfaToken) sessionStorage.setItem('hxsn_admin_mfa', state.mfaToken);
      else sessionStorage.removeItem('hxsn_admin_mfa');
      showWorkspace();
    };

    $('#loginForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fb = $('#loginFeedback');
      const btn = $('#loginSubmitBtn');
      if (btn.disabled) return;
      fb.className = 'form-feedback';
      fb.textContent = '';
      btn.disabled = true;
      btn.textContent = 'VERIFYING…';
      try {
        const rawForm = Object.fromEntries(new FormData(e.target));
        const { res, data } = await authFetch({ email: rawForm.email, password: rawForm.password }, 15000);
        if (data.requires2FA) {
          pendingMfaCreds = { email: String(rawForm.email || ''), password: String(rawForm.password || '') };
          setAuthMode('mfa');
          const mfaFb = $('#mfaFeedback');
          if (mfaFb) {
            mfaFb.className = 'form-feedback is-ok';
            mfaFb.textContent = data.message || 'Enter your 6-digit 2FA or recovery code.';
          }
          $('#loginMfaInput')?.focus();
          return;
        }
        if (!res.ok || !data.success) {
          fb.textContent = data.error || 'Sign-in failed.';
          return;
        }
        completeAdminLogin(data);
      } catch (err) {
        fb.textContent = err?.name === 'AbortError'
          ? 'Request timed out after 15 seconds. Please try again.'
          : 'Network error. Please try again.';
      } finally {
        btn.disabled = false;
        btn.textContent = 'SIGN IN';
      }
    });

    $('#mfaForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!pendingMfaCreds) {
        setAuthMode('login');
        return;
      }
      const fb = $('#mfaFeedback');
      const btn = $('#mfaSubmitBtn');
      if (btn.disabled) return;
      fb.className = 'form-feedback';
      fb.textContent = '';
      btn.disabled = true;
      btn.textContent = 'VERIFYING…';
      try {
        const mfaVal = String(new FormData(e.target).get('mfaInput') || '').trim();
        const compactDigits = mfaVal.replace(/[\s-]+/g, '');
        const isTotp = /^\d{6}$/.test(compactDigits);
        const { res, data } = await authFetch({
          ...pendingMfaCreds,
          totpCode: isTotp ? compactDigits : '',
          recoveryCode: !isTotp && mfaVal ? mfaVal : ''
        }, 15000);
        if (!res.ok || !data.success) {
          fb.textContent = data.error || 'Invalid 2FA or recovery code.';
          return;
        }
        e.target.reset();
        completeAdminLogin(data);
      } catch (err) {
        fb.textContent = err?.name === 'AbortError'
          ? 'Request timed out after 15 seconds. Please try again.'
          : 'Network error. Please try again.';
      } finally {
        btn.disabled = false;
        btn.textContent = 'VERIFY & SIGN IN';
      }
    });

    $$('.sb-item[data-view]').forEach((b) => b.addEventListener('click', () => switchView(b.dataset.view)));
    $('#sbLogoutBtn')?.addEventListener('click', handleLogout);
    $('#ddLogoutBtn')?.addEventListener('click', handleLogout);
    $('#sbExpandBtn')?.addEventListener('click', () => {
      const expanded = $('#cmdSidebar').classList.toggle('is-expanded');
      $('#sbExpandBtn')?.setAttribute('aria-expanded', String(expanded));
    });
    $('#mobileMenuBtn')?.addEventListener('click', () => {
      const open = $('#cmdSidebar').classList.toggle('is-mobile-open');
      $('#mobileMenuBtn')?.setAttribute('aria-expanded', String(open));
    });
    $('#topCalBtn')?.addEventListener('click', () => switchView('schedule'));
    $('#refreshAllBtn')?.addEventListener('click', () => { loadAllData({ manual: true }); });
    $('#startFreshBtn')?.addEventListener('click', () => {
      const m = $('#startFreshModal');
      if (m) m.hidden = false;
    });
    $('#cancelStartFreshBtn')?.addEventListener('click', () => {
      const m = $('#startFreshModal');
      if (m) m.hidden = true;
    });
    $('#startFreshModal')?.addEventListener('click', (e) => {
      if (e.target.id === 'startFreshModal') e.target.hidden = true;
    });
    $('#confirmStartFreshBtn')?.addEventListener('click', async () => {
      const btn = $('#confirmStartFreshBtn');
      if (!btn || btn.disabled) return;
      btn.disabled = true;
      btn.textContent = 'RESETTING…';
      try {
        const { res, data } = await apiJson('/api/admin-settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'start-fresh' })
        });
        if (!res.ok || !data.success) {
          toast(data.error || 'Could not reset dashboard.');
          return;
        }
        state.dashboardResetAt = data.resetAt;
        const m = $('#startFreshModal');
        if (m) m.hidden = true;
        state.view = 'dashboard';
        await loadAllData();
        toast('Dashboard reset to zero. Previous records are preserved in History.');
      } catch (err) {
        toast(err.message || 'Could not reset dashboard.');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Confirm Start Fresh';
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (state.token && document.visibilityState === 'visible') {
        loadAllData();
      }
    });
    $('#themeToggleBtn')?.addEventListener('click', toggleTheme);

    $('#notifBtn')?.addEventListener('click', () => {
      $('#notifDropdown').hidden = !$('#notifDropdown').hidden;
      $('#profileDropdown').hidden = true;
    });
    $('#profileBtn')?.addEventListener('click', () => {
      $('#profileDropdown').hidden = !$('#profileDropdown').hidden;
      $('#notifDropdown').hidden = true;
    });
    $$('#profileDropdown [data-jump]').forEach((b) =>
      b.addEventListener('click', () => {
        $('#profileDropdown').hidden = true;
        switchView(b.dataset.jump);
      })
    );

    $('#globalSearchInput')?.addEventListener('input', (e) => {
      state.enqSearch = e.target.value;
      if (state.enqSearch.trim() && state.view !== 'enquiries') {
        state.view = 'enquiries';
      }
      renderCurrentView();
    });

    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        $('#globalSearchInput')?.focus();
      }
      if (e.key === 'Escape') {
        $('#inquiryDrawer').hidden = true;
        const sf = $('#startFreshModal');
        if (sf) sf.hidden = true;
        const cm = $('#ctxConfirmModal');
        if (cm) cm.hidden = true;
        const menu = $('#ctxMenu');
        if (menu) menu.hidden = true;
        $('#notifDropdown').hidden = true;
        $('#profileDropdown').hidden = true;
        $('#cmdSidebar')?.classList.remove('is-mobile-open');
      }
    });

    document.addEventListener('input', (e) => {
      if (e.target.closest('#viewContainer form, #drawerBody')) state.hasUnsavedEdits = true;
    });
    document.addEventListener('submit', () => {
      state.hasUnsavedEdits = false;
    });

    /* ==================== RIGHT-CLICK CONTEXT MENU ==================== */
    const ctxMenu = $('#ctxMenu');
    const ctxConfirmModal = $('#ctxConfirmModal');
    let ctxConfirmHandler = null;
    let ctxReturnFocus = null;

    const closeCtxMenu = ({ restoreFocus = false } = {}) => {
      if (!ctxMenu || ctxMenu.hidden) return;
      ctxMenu.hidden = true;
      ctxMenu.innerHTML = '';
      if (restoreFocus && ctxReturnFocus && typeof ctxReturnFocus.focus === 'function') {
        ctxReturnFocus.focus();
      }
      ctxReturnFocus = null;
    };

    const openCtxConfirm = ({ title, message, confirmText = 'Confirm', onConfirm }) => {
      if (!ctxConfirmModal) return;
      $('#ctxConfirmTitle').textContent = title;
      $('#ctxConfirmMessage').textContent = message;
      const okBtn = $('#ctxConfirmOkBtn');
      okBtn.textContent = confirmText;
      ctxConfirmHandler = onConfirm;
      ctxConfirmModal.hidden = false;
      okBtn.focus();
    };

    $('#ctxConfirmCancelBtn')?.addEventListener('click', () => {
      ctxConfirmModal.hidden = true;
      ctxConfirmHandler = null;
    });
    ctxConfirmModal?.addEventListener('click', (e) => {
      if (e.target.id === 'ctxConfirmModal') {
        ctxConfirmModal.hidden = true;
        ctxConfirmHandler = null;
      }
    });
    $('#ctxConfirmOkBtn')?.addEventListener('click', async () => {
      const okBtn = $('#ctxConfirmOkBtn');
      const fn = ctxConfirmHandler;
      if (!fn || okBtn.disabled) return;
      okBtn.disabled = true;
      try {
        await fn();
      } finally {
        okBtn.disabled = false;
        ctxConfirmModal.hidden = true;
        ctxConfirmHandler = null;
      }
    });

    const runCtxAction = async (action, record) => {
      closeCtxMenu();
      if (action === 'refresh') {
        await loadAllData({ manual: true, preserveScroll: true });
        return;
      }
      if (action === 'reload') {
        if (state.hasUnsavedEdits) {
          openCtxConfirm({
            title: 'Reload Page?',
            message: 'You have unsaved edits on this page. Reloading will discard them.',
            confirmText: 'Reload Page',
            onConfirm: () => { window.location.reload(); }
          });
          return;
        }
        window.location.reload();
        return;
      }
      if (!record?.id) return;
      if (action === 'view') {
        openInquiryDrawer(record.id);
        return;
      }
      if (action === 'edit') {
        openInquiryDrawer(record.id, { focusEdit: true });
        return;
      }
      if (action === 'delete') {
        openCtxConfirm({
          title: 'Delete Enquiry?',
          message: `Permanently delete enquiry for ${record.label || record.id}? This action cannot be undone.`,
          confirmText: 'Delete',
          onConfirm: async () => {
            try {
              const { res, data } = await apiJson('/api/admin-inquiries', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: record.id })
              });
              if (!res.ok || !data.success) {
                toast(data.error || 'Could not delete enquiry.');
                return;
              }
              state.inquiries = state.inquiries.filter((x) => x.id !== record.id);
              if (state.selectedInquiry?.id === record.id) {
                $('#inquiryDrawer').hidden = true;
                state.selectedInquiry = null;
              }
              renderCurrentView();
              renderNotifications();
              toast(`Deleted ${record.label || 'enquiry'}.`);
            } catch (err) {
              toast(err.message || 'Could not delete enquiry.');
            }
          }
        });
      }
    };

    document.addEventListener('contextmenu', (e) => {
      if ($('#cmdShell')?.hidden || !ctxMenu) return;
      if (e.target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')) {
        closeCtxMenu();
        return;
      }
      e.preventDefault();
      ctxReturnFocus = document.activeElement;
      const recEl = e.target.closest('[data-ctx-type="inquiry"]');
      const record = recEl
        ? { type: 'inquiry', id: recEl.dataset.ctxId, label: recEl.dataset.ctxLabel }
        : null;

      const items = [];
      if (record) {
        items.push(
          { action: 'view', label: 'View Details', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>' },
          { action: 'edit', label: 'Edit', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>' },
          { action: 'delete', label: 'Delete', danger: true, icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>' },
          { sep: true }
        );
      }
      items.push(
        { action: 'refresh', label: 'Refresh Data', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>' },
        { action: 'reload', label: 'Reload Page', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>' }
      );

      ctxMenu.innerHTML = items.map((it) => it.sep
        ? '<div class="ctx-sep" role="separator"></div>'
        : `<button type="button" class="ctx-item${it.danger ? ' is-danger' : ''}" role="menuitem" data-ctx-action="${it.action}">${it.icon}<span>${it.label}</span></button>`
      ).join('');
      ctxMenu.hidden = false;

      const rect = ctxMenu.getBoundingClientRect();
      const left = Math.max(8, Math.min(e.clientX, window.innerWidth - rect.width - 8));
      const top = Math.max(8, Math.min(e.clientY, window.innerHeight - rect.height - 8));
      ctxMenu.style.left = `${left}px`;
      ctxMenu.style.top = `${top}px`;

      const menuBtns = Array.from(ctxMenu.querySelectorAll('.ctx-item'));
      menuBtns.forEach((btn) => btn.addEventListener('click', () => runCtxAction(btn.dataset.ctxAction, record)));
      menuBtns[0]?.focus();
    });

    ctxMenu?.addEventListener('keydown', (e) => {
      const btns = Array.from(ctxMenu.querySelectorAll('.ctx-item'));
      if (!btns.length) return;
      const idx = btns.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        btns[(idx + 1) % btns.length].focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        btns[(idx - 1 + btns.length) % btns.length].focus();
      } else if (e.key === 'Home') {
        e.preventDefault();
        btns[0].focus();
      } else if (e.key === 'End') {
        e.preventDefault();
        btns[btns.length - 1].focus();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeCtxMenu({ restoreFocus: true });
      } else if (e.key === 'Tab') {
        closeCtxMenu();
      }
    });

    document.addEventListener('click', (e) => {
      if (ctxMenu && !ctxMenu.hidden && !ctxMenu.contains(e.target)) {
        closeCtxMenu();
      }
    });

    document.addEventListener('click', (e) => {
      const sb = $('#cmdSidebar');
      if (sb?.classList.contains('is-mobile-open') && !sb.contains(e.target) && !$('#mobileMenuBtn')?.contains(e.target)) {
        sb.classList.remove('is-mobile-open');
      }
    });

    $('#inquiryDrawer')?.addEventListener('click', (e) => {
      if (e.target.id === 'inquiryDrawer') $('#inquiryDrawer').hidden = true;
    });
  }

  bindGlobalEvents();
  (async () => {
    if (state.token) {
      showWorkspace();
      return;
    }
    const restored = await restoreAdminSession();
    if (restored) showWorkspace();
  })();
})();
