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
    stackFilter: 'new',
    inquiries: [],
    analytics: null,
    security: null,
    subscribers: [],
    enqPage: 1,
    enqPageSize: 10,
    enqSearch: '',
    enqStatus: '',
    selectedInquiry: null,
    theme: localStorage.getItem('hxsn_cmd_theme') || 'dark'
  };

  if (state.theme === 'light') document.documentElement.setAttribute('data-theme', 'light');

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
  function showWorkspace() {
    $('#loginStage').hidden = true;
    $('#cmdShell').hidden = false;
    loadAllData();
  }

  function showLogin(msg = '') {
    sessionStorage.removeItem('hxsn_admin_token');
    sessionStorage.removeItem('hxsn_admin_mfa');
    state.token = '';
    state.mfaToken = '';
    $('#cmdShell').hidden = true;
    $('#loginStage').hidden = false;
    if (msg) $('#loginFeedback').textContent = msg;
  }

  async function apiJson(url, opts = {}) {
    const res = await fetch(url, { ...opts, headers: authHeaders(opts.headers || {}) });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      showLogin(data.error || 'Session expired. Please sign in again.');
      throw new Error(data.error || 'Unauthorized');
    }
    return { res, data };
  }

  /* ==================== DATA LOADING ==================== */
  async function loadAllData() {
    try {
      await Promise.all([loadAnalytics(state.analyticsDays), loadInquiries(), loadSecurity(), loadSubscribers()]);
      renderCurrentView();
      renderNotifications();
    } catch (err) {
      toast(err.message || 'Could not refresh some dashboard data.');
    }
  }

  async function loadAnalytics(days = 30) {
    state.analyticsDays = days;
    const { res, data } = await apiJson(`/api/admin-analytics?days=${encodeURIComponent(days)}`);
    if (res.ok && data.success) state.analytics = data;
  }

  async function loadInquiries() {
    const { res, data } = await apiJson('/api/admin-inquiries');
    if (res.ok && data.success) state.inquiries = data.inquiries || [];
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
  function renderAreaChart(container, series) {
    if (!container) return;
    if (!series || !series.length) {
      const months = Array.from({ length: 6 }, (_, i) => {
        const d = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - (5 - i), 1));
        return d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
      });
      container.innerHTML = `
        <div class="chart-empty-state">
          <div class="empty-icon-badge" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M4 20V10M10 20V4M16 20v-7M22 20v-4"/></svg>
          </div>
          <strong>No visitor data yet</strong>
          <span>Analytics events will appear here automatically.</span>
          <div class="chart-empty-months">${months.map((m) => `<span>${m}</span>`).join('')}</div>
        </div>`;
      return;
    }

    const w = 680;
    const h = 210;
    const padL = 12;
    const padR = 44;
    const padT = 22;
    const padB = 26;
    const innerW = w - padL - padR;
    const innerH = h - padT - padB;
    const maxVal = Math.max(1, ...series.map((d) => d.views || d.events || 0));

    const pts = series.map((d, idx) => {
      const val = d.views || d.events || 0;
      const x = series.length === 1 ? padL + innerW / 2 : padL + (idx / (series.length - 1)) * innerW;
      const y = padT + innerH - (val / maxVal) * innerH;
      return { x, y, val, label: String(d.key || d.date || ''), events: d.events, conversions: d.conversions };
    });

    const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${(padT + innerH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padT + innerH).toFixed(1)} Z`;

    const yTicks = [0, 0.33, 0.66, 1].map((t) => {
      const y = padT + innerH - t * innerH;
      const lbl = Math.round(t * maxVal);
      return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${w - padR}" y2="${y.toFixed(1)}" stroke="rgba(255,255,255,0.06)" stroke-dasharray="4 4"/><text x="${w - padR + 8}" y="${(y + 4).toFixed(1)}" fill="#85766C" font-size="10.5">${lbl}</text>`;
    }).join('');

    const step = Math.max(1, Math.ceil(pts.length / 6));
    const xLabels = pts
      .filter((_, i) => i % step === 0 || i === pts.length - 1)
      .map((p) => `<text x="${p.x.toFixed(1)}" y="${h - 4}" text-anchor="middle" fill="#85766C" font-size="10.5">${escapeHtml(p.label.slice(5) || p.label)}</text>`)
      .join('');

    const activeIdx = pts.length - 1;
    const activePt = pts[activeIdx];

    container.innerHTML = `
      <svg class="chart-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Website Analytics Area Chart">
        <defs>
          <linearGradient id="hxsnAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#3B82F6" stop-opacity="0.45"/>
            <stop offset="75%" stop-color="#1D4ED8" stop-opacity="0.12"/>
            <stop offset="100%" stop-color="#07090F" stop-opacity="0"/>
          </linearGradient>
        </defs>
        ${yTicks}
        <path d="${areaPath}" fill="url(#hxsnAreaGrad)"/>
        <path d="${linePath}" fill="none" stroke="#3B82F6" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>
        <line x1="${padL}" y1="${padT + innerH + 6}" x2="${w - padR}" y2="${padT + innerH + 6}" stroke="rgba(52,211,153,0.22)" stroke-width="3" stroke-linecap="round"/>
        <line x1="${padL}" y1="${padT + innerH + 6}" x2="${activePt.x.toFixed(1)}" y2="${padT + innerH + 6}" stroke="#34D399" stroke-width="3" stroke-linecap="round"/>
        <circle id="chartGlow" cx="${activePt.x.toFixed(1)}" cy="${activePt.y.toFixed(1)}" r="10" fill="rgba(59,130,246,0.32)"/>
        <circle id="chartDot" cx="${activePt.x.toFixed(1)}" cy="${activePt.y.toFixed(1)}" r="4.5" fill="#F8FAFC" stroke="#2563EB" stroke-width="2"/>
        ${xLabels}
        ${pts.map((p, idx) => `<circle class="chart-hit" data-idx="${idx}" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="14" fill="transparent" style="cursor:pointer"/>`).join('')}
      </svg>
      <div id="chartTooltip" class="chart-tooltip" style="left:${Math.min(68, Math.max(18, (activePt.x / w) * 100))}%;top:${Math.max(22, (activePt.y / h) * 100)}%">
        <small>${escapeHtml(activePt.label)}</small>
        ${activePt.val} views · ${activePt.events} events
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
          tip.innerHTML = `<small>${escapeHtml(p.label)}</small>${p.val} views · ${p.events} events`;
        }
      });
    });
  }

  /* ==================== MONTHLY ENQUIRIES BAR CHART ==================== */
  function getMonthlyEnquiryBuckets() {
    const map = new Map();
    const now = new Date();
    for (let i = state.barMonths - 1; i >= 0; i -= 1) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
      map.set(key, { key, label, count: 0 });
    }
    for (const inq of state.inquiries) {
      const d = new Date(inq.created_at);
      if (Number.isNaN(d.getTime())) continue;
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
      const cur = map.get(key) || { key, label, count: 0 };
      cur.count += 1;
      map.set(key, cur);
    }
    let arr = [...map.values()].sort((a, b) => a.key.localeCompare(b.key)).slice(-state.barMonths);
    if (state.barSort === 'desc') arr = [...arr].sort((a, b) => b.count - a.count);
    return arr;
  }

  function renderBarChart(container) {
    if (!container) return;
    const buckets = getMonthlyEnquiryBuckets();
    const totalBarCount = buckets.reduce((sum, b) => sum + b.count, 0);
    if (totalBarCount === 0) {
      container.style.gridTemplateColumns = '1fr';
      container.innerHTML = `
        <div class="bar-empty-state">
          <div class="empty-icon-badge" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M4 20V10M10 20V4M16 20v-7M22 20v-4"/></svg>
          </div>
          <span>No enquiries this period</span>
          <div class="bar-empty-dashes" style="grid-template-columns:repeat(${buckets.length}, 1fr)">
            ${buckets.map((b) => `<div class="bar-dash-col"><i></i><span>${escapeHtml(b.label)}</span></div>`).join('')}
          </div>
        </div>`;
      return;
    }
    const maxCount = Math.max(1, ...buckets.map((b) => b.count));
    container.style.gridTemplateColumns = `repeat(${buckets.length}, 1fr)`;
    container.innerHTML = buckets
      .map((b) => {
        const isPeak = b.count === maxCount;
        const pct = Math.max(14, Math.round((b.count / maxCount) * 100));
        return `<div class="bar-col ${isPeak ? 'is-highlight' : ''}" title="${escapeHtml(b.key)}: ${b.count} enquiries">
          <div class="bar-track">
            <div class="bar-fill" style="height:${pct}%">
              <span class="bar-val">${b.count}</span>
            </div>
          </div>
          <span class="bar-lbl">${escapeHtml(b.label)}</span>
        </div>`;
      })
      .join('');
  }

  /* ==================== DASHBOARD OVERVIEW ==================== */
  function renderDashboardView() {
    const a = state.analytics || { pageViews: 0, totalEvents: 0, conversionRate: 0, growthPct: 0, series: [], contactStarts: 0 };
    const totalInq = state.inquiries.length;
    const newCount = state.inquiries.filter((i) => i.status === 'new').length;
    const activeCount = state.inquiries.filter((i) => ['contacted', 'qualified'].includes(i.status)).length;
    const followUpCount = state.inquiries.filter((i) => Boolean(i.follow_up_at) || i.status === 'contacted').length;

    const completedCount = state.inquiries.filter((i) => i.status === 'converted').length;
    const inReviewCount = state.inquiries.filter((i) => ['contacted', 'qualified'].includes(i.status)).length;
    const activeProjectsCount = newCount + inReviewCount;
    const svcCounts = new Map();
    for (const i of state.inquiries) {
      const s = i.project_type || 'General';
      svcCounts.set(s, (svcCounts.get(s) || 0) + 1);
    }
    const topSvc = [...svcCounts.entries()].sort((x, y) => y[1] - x[1])[0];

    const stackPool = state.inquiries.filter((i) => {
      if (state.stackFilter === 'new') return i.status === 'new';
      if (state.stackFilter === 'active') return ['contacted', 'qualified'].includes(i.status);
      return Boolean(i.follow_up_at) || i.status === 'contacted';
    });
    const featured = stackPool[0] || state.inquiries[0] || null;

    const latestActivity = state.inquiries[0]
      ? `Latest: ${state.inquiries[0].full_name} (${state.inquiries[0].project_type})`
      : 'No enquiries recorded yet';

    const viewRoot = $('#viewContainer');
    viewRoot.innerHTML = `
      <div class="dash-grid">
        <div class="dash-left-col">
          <!-- TOP LEFT: WEBSITE ANALYTICS -->
          <section class="card-glass card-analytics">
            <div class="card-head">
              <div>
                <h2 class="card-title">Website visitors</h2>
                <div class="hero-metric-row">
                  <span class="hero-metric">${Number(a.pageViews || 0).toLocaleString()}</span>
                  <span class="mint-pill">${a.growthPct >= 0 ? '↑' : '↓'} ${Math.abs(a.growthPct || 0)}%</span>
                </div>
              </div>
              <div class="filter-pills" id="analyticsFilters">
                ${[
                  { d: 365, l: '1 Year' },
                  { d: 180, l: '6 Months' },
                  { d: 90, l: '3 Months' },
                  { d: 30, l: '1 Month' },
                  { d: 7, l: '7 Days' }
                ]
                  .map((f) => `<button type="button" class="filter-pill ${state.analyticsDays === f.d ? 'is-active' : ''}" data-days="${f.d}">${f.l}</button>`)
                  .join('')}
              </div>
            </div>
            <div id="areaChartBox" class="chart-box"></div>
            <div class="chart-footer">
              <span>Total Events: <strong>${Number(a.totalEvents || 0).toLocaleString()}</strong> · Conversion Rate: <strong>${a.conversionRate || 0}%</strong></span>
              <div class="legend-dots">
                <span class="legend-dot"><i style="background:#3B82F6"></i>Visitors</span>
                <span class="legend-dot"><i style="background:#34D399"></i>Returning</span>
              </div>
            </div>
          </section>

          <!-- BOTTOM ROW: BRAND CARD + PROJECT ENQUIRIES BAR CHART -->
          <div class="dash-bottom-row">
            <section class="card-promo">
              <div class="promo-orb-1"></div>
              <div class="promo-orb-2"></div>
              <div class="promo-top">
                <div class="promo-monogram">
                  <img src="/images/brand-monogram-128.png" alt="HXSN">
                  <span>HXSN Digital Technologies</span>
                </div>
                <span class="promo-status">● Available</span>
              </div>
              <div class="promo-copy">
                <h3>HXSN Digital Technologies</h3>
                <p>Muhammad Hasnain<br>Digital Marketer &amp; Web Developer</p>
              </div>
              <div class="promo-stats">
                ${
                  totalInq > 0
                    ? `<strong>${totalInq}</strong> Total Enquiries · <strong>${newCount}</strong> New<br><span>${escapeHtml(latestActivity)}</span>`
                    : `<span>Ready for new client enquiries</span>`
                }
              </div>
              <a class="promo-cta" href="/" target="_blank" rel="noopener noreferrer">View profile ›</a>
            </section>

            <section class="card-glass">
              <div class="card-head">
                <div>
                  <h2 class="card-title">Project enquiries</h2>
                  <div class="hero-metric-row">
                    <span class="hero-metric" style="font-size:28px;">${totalInq}</span>
                    <span class="mint-pill">${newCount} new · ${activeCount} active</span>
                  </div>
                </div>
                <div class="filter-pills">
                  <button type="button" id="barSortBtn" class="filter-pill is-active">${state.barSort === 'chrono' ? 'Sort ↑↓' : 'Top ↓'}</button>
                  <button type="button" id="barRangeBtn" class="filter-pill">${state.barMonths === 6 ? 'Monthly ▾' : '12M ▾'}</button>
                </div>
              </div>
              <div id="barChartBox" class="bar-chart-wrap"></div>
              <div class="chart-footer">
                <span>Top Service: <strong>${topSvc ? `${escapeHtml(topSvc[0])} (${topSvc[1]})` : 'No data yet'}</strong></span>
                <span>Live Supabase Sync</span>
              </div>
            </section>
          </div>
        </div>

        <!-- RIGHT SIDE COBALT CLIENT PROJECTS PANEL -->
        <aside class="right-panel">
          <div class="rp-head">
            <h2>Client projects</h2>
            <button type="button" id="rpViewAllBtn" class="rp-pill-btn">View all ›</button>
          </div>

          <div class="card-stack">
            <div class="stack-layer-2"><span>Completed</span><span>${completedCount}</span></div>
            <div class="stack-layer-1"><span>In review</span><span>${inReviewCount}</span></div>
            <div class="stack-front" id="rpStackCard" role="button" tabindex="0" title="Open latest enquiry">
              <div class="stack-card-brand">
                <span class="stack-hxsn-word">HXSN</span>
                <img src="/images/brand-monogram-128.png" alt="HX" style="width:24px;height:24px;border-radius:50%;">
              </div>
              <div class="stack-chip-row"><span class="stack-chip" aria-hidden="true"></span></div>
              <div class="stack-front-top">
                <div>
                  <p class="stack-client">Active projects</p>
                  <div class="stack-budget">${activeProjectsCount}</div>
                </div>
                <span class="stack-avail-pill">Available</span>
              </div>
              ${
                featured
                  ? `<div class="stack-meta"><span>${escapeHtml(featured.full_name)} · ${escapeHtml(featured.budget || 'TBD')}</span><span>${escapeHtml(featured.reference_id || '')}</span></div>`
                  : `<div class="stack-meta"><span>No active queue</span><span>Ready</span></div>`
              }
            </div>
          </div>

          <div class="rp-actions">
            <button type="button" id="rpViewDetailBtn" class="rp-btn-dark">Schedule</button>
            <button type="button" id="rpInboxBtn" class="rp-btn-orange">› Inbox</button>
          </div>

          <div class="msg-head">
            <span>Recent enquiries</span>
            <button type="button" id="rpMsgAllBtn">View all</button>
          </div>
          <div class="msg-list">
            ${
              state.inquiries.length
                ? state.inquiries
                    .slice(0, 4)
                    .map(
                      (m) => `<div class="msg-row" data-open-id="${escapeHtml(m.id)}">
                        <div class="msg-left">
                          <div class="msg-avatar">${escapeHtml(initials(m.full_name))}</div>
                          <div style="min-width:0">
                            <div class="msg-name">${escapeHtml(m.full_name)}</div>
                            <div class="msg-sub">${escapeHtml(m.project_type)} · ${escapeHtml(formatPkt(m.created_at).split(',')[0])}</div>
                          </div>
                        </div>
                        <div class="msg-right">
                          <span class="msg-budget">${escapeHtml(m.budget || 'TBD')}</span>
                          ${statusBadge(m.status)}
                        </div>
                      </div>`
                    )
                    .join('')
                : '<div class="empty-box">No enquiries yet.<br><small style="color:var(--text-muted)">Your inbox is clear.</small></div>'
            }
          </div>
        </aside>
      </div>`;

    renderAreaChart($('#areaChartBox'), a.series);
    renderBarChart($('#barChartBox'));

    $$('#analyticsFilters button').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await loadAnalytics(Number(btn.dataset.days));
        renderDashboardView();
      });
    });

    $('#barSortBtn')?.addEventListener('click', () => {
      state.barSort = state.barSort === 'chrono' ? 'desc' : 'chrono';
      renderDashboardView();
    });

    $('#barRangeBtn')?.addEventListener('click', () => {
      state.barMonths = state.barMonths === 6 ? 12 : 6;
      renderDashboardView();
    });

    $$('#stackTabs button').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.stackFilter = btn.dataset.stack;
        renderDashboardView();
      });
    });

    $('#rpViewDetailBtn')?.addEventListener('click', () => (featured ? openInquiryDrawer(featured.id) : toast('No enquiries to schedule yet.')));
    $('#rpStackCard')?.addEventListener('click', () => (featured ? openInquiryDrawer(featured.id) : switchView('enquiries')));
    $('#rpInboxBtn')?.addEventListener('click', () => switchView('enquiries'));
    $('#rpViewAllBtn')?.addEventListener('click', () => switchView('enquiries'));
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
              ${['new', 'contacted', 'qualified', 'converted', 'archived'].map((s) => `<option value="${s}" ${state.enqStatus === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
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
                        (i) => `<tr>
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
    $('#enqPrev')?.addEventListener('click', () => { state.enqPage -= 1; renderEnquiriesView(); });
    $('#enqNext')?.addEventListener('click', () => { state.enqPage += 1; renderEnquiriesView(); });
    $$('[data-drawer]').forEach((b) => b.addEventListener('click', () => openInquiryDrawer(b.dataset.drawer)));
  }

  /* ==================== CLIENTS VIEW ==================== */
  function renderClientsView() {
    const byEmail = new Map();
    const svcCounts = new Map();
    for (const i of state.inquiries) {
      const key = String(i.email || '').toLowerCase();
      if (!key) continue;
      const cur = byEmail.get(key) || {
        name: i.full_name,
        email: i.email,
        company: i.company || '—',
        phone: i.phone || '',
        count: 0,
        latestService: i.project_type || 'General',
        latestAt: i.created_at,
        latestId: i.id
      };
      cur.count += 1;
      byEmail.set(key, cur);
    }
    const clients = [...byEmail.values()];
    $('#viewContainer').innerHTML = `
      <section class="card-glass view-panel">
        <div class="toolbar-row">
          <div><h2 style="margin:0;font-size:20px;">Client Directory</h2><small style="color:var(--text-secondary)">${clients.length} unique contacts from Supabase enquiries</small></div>
        </div>
        <div class="data-table-wrap">
          <table class="data-table">
            <thead><tr><th>Client</th><th>Company</th><th>Enquiries</th><th>Latest Service</th><th>Contact</th></tr></thead>
            <tbody>
              ${
                clients.length
                  ? clients
                      .map((c) => {
                        const wa = normalizeWaUrl(c.phone);
                        return `<tr>
                          <td><strong>${escapeHtml(c.name)}</strong><br><small style="color:var(--text-secondary)">${escapeHtml(c.email)}</small></td>
                          <td>${escapeHtml(c.company)}</td>
                          <td><span class="mint-pill">${c.count}</span></td>
                          <td>${escapeHtml(c.latestService)}</td>
                          <td style="white-space:nowrap;">
                            <a class="btn-sm is-orange" href="mailto:${encodeURIComponent(c.email)}">Email</a>
                            ${wa ? `<a class="btn-sm" href="${wa}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ''}
                            <button type="button" class="btn-sm" data-drawer="${escapeHtml(c.latestId)}">Latest</button>
                          </td>
                        </tr>`;
                      })
                      .join('')
                  : '<tr><td colspan="5"><div class="empty-box">No client records available yet.</div></td></tr>'
              }
            </tbody>
          </table>
        </div>
      </section>`;
    $$('[data-drawer]').forEach((b) => b.addEventListener('click', () => openInquiryDrawer(b.dataset.drawer)));
  }

  /* ==================== WEBSITE ANALYTICS FULL VIEW ==================== */
  function renderAnalyticsFullView() {
    const a = state.analytics || { pageViews: 0, totalEvents: 0, contactStarts: 0, contactSuccesses: 0, conversionRate: 0, topPaths: [], devices: {}, series: [] };
    $('#viewContainer').innerHTML = `
      <div class="view-panel">
        <div class="kpi-strip">
          <div class="kpi-box"><small>Page Views (${state.analyticsDays}d)</small><strong>${a.pageViews || 0}</strong></div>
          <div class="kpi-box"><small>Total Events</small><strong>${a.totalEvents || 0}</strong></div>
          <div class="kpi-box"><small>Inquiry Starts</small><strong>${a.contactStarts || 0}</strong></div>
          <div class="kpi-box"><small>Conversion Rate</small><strong style="color:var(--mint)">${a.conversionRate || 0}%</strong></div>
        </div>
        <section class="card-glass card-analytics">
          <div class="card-head">
            <h2 style="margin:0;font-size:18px;">Traffic &amp; Event Trend</h2>
            <div class="filter-pills" id="fullAnalyticsFilters">
              ${[365, 180, 90, 30, 7].map((d) => `<button type="button" class="filter-pill ${state.analyticsDays === d ? 'is-active' : ''}" data-days="${d}">${d === 365 ? '1Y' : `${d}D`}</button>`).join('')}
            </div>
          </div>
          <div id="fullAreaBox" class="chart-box"></div>
        </section>
        <section class="card-glass">
          <h3 style="margin:0 0 12px;font-size:16px;">Top Tracked Paths</h3>
          ${
            (a.topPaths || []).length
              ? a.topPaths.map((p) => `<div class="tb-dd-item"><strong>${escapeHtml(p.path)}</strong><small style="color:var(--mint)">${p.count} events</small></div>`).join('')
              : '<div class="empty-box">No path breakdown recorded yet.</div>'
          }
        </section>
      </div>`;
    renderAreaChart($('#fullAreaBox'), a.series);
    $$('#fullAnalyticsFilters button').forEach((btn) =>
      btn.addEventListener('click', async () => {
        await loadAnalytics(Number(btn.dataset.days));
        renderAnalyticsFullView();
      })
    );
  }

  /* ==================== EMAIL CENTER VIEW ==================== */
  function renderEmailCenterView() {
    const s = state.security || {};
    const e = s.emailDeliveryHealth || {};
    const p = s.emailProviders || {};
    const attempted = (e.delivered || 0) + (e.accepted || 0) + (e.failed || 0) + (e.bounced || 0) + (e.complained || 0);
    const okCount = (e.delivered || 0) + (e.accepted || 0);
    const rate = attempted ? ((okCount / attempted) * 100).toFixed(1) : '0.0';

    $('#viewContainer').innerHTML = `
      <div class="view-panel">
        <div class="kpi-strip">
          <div class="kpi-box"><small>Total Emails</small><strong>${e.total || 0}</strong></div>
          <div class="kpi-box"><small>Delivered</small><strong style="color:var(--mint)">${e.delivered || 0}</strong></div>
          <div class="kpi-box"><small>Accepted</small><strong style="color:var(--accent-amber)">${e.accepted || 0}</strong></div>
          <div class="kpi-box"><small>Failed / Bounced</small><strong style="color:var(--danger)">${(e.failed || 0) + (e.bounced || 0)}</strong></div>
          <div class="kpi-box"><small>Complaints</small><strong>${e.complained || 0}</strong></div>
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
      </div>`;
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
    $('#viewContainer').innerHTML = `
      <section class="card-glass view-panel">
        <h2 style="margin:0;font-size:20px;">Command Center Settings</h2>
        <div class="kpi-strip">
          <div class="kpi-box"><small>Display Theme</small><strong>${state.theme === 'light' ? 'Warm Light' : 'Dark Espresso'}</strong><br><button type="button" id="settingsThemeBtn" class="btn-sm is-orange">Toggle Theme</button></div>
          <div class="kpi-box"><small>Password Recovery</small><strong>Supabase Auth</strong><br><a href="/reset-password.html" class="btn-sm">Reset Page</a></div>
          <div class="kpi-box"><small>2FA Protection</small><strong>${state.security?.twoFactor?.enabled ? 'Active' : 'Optional'}</strong><br><small style="margin-top:6px;">Managed via Vercel Sensitive Env</small></div>
        </div>
      </section>`;
    $('#settingsThemeBtn')?.addEventListener('click', toggleTheme);
  }

  function renderCurrentView() {
    $$('.sb-item[data-view]').forEach((b) => b.classList.toggle('is-active', b.dataset.view === state.view));
    const map = {
      dashboard: renderDashboardView,
      enquiries: renderEnquiriesView,
      clients: renderClientsView,
      analytics: renderAnalyticsFullView,
      email: renderEmailCenterView,
      assistant: renderAiAssistantView,
      newsletter: renderNewsletterView,
      security: renderSecurityView,
      activity: renderActivityView,
      settings: renderSettingsView
    };
    (map[state.view] || renderDashboardView)();
  }

  function switchView(viewName) {
    state.view = viewName;
    $('#cmdSidebar')?.classList.remove('is-mobile-open');
    renderCurrentView();
  }

  /* ==================== SLIDE-OVER INQUIRY DRAWER ==================== */
  function openInquiryDrawer(id) {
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
          ${['new', 'contacted', 'qualified', 'converted', 'archived'].map((s) => `<option value="${s}" ${s === item.status ? 'selected' : ''}>${s}</option>`).join('')}
        </select>
        <button type="button" id="drawerAiBtn" class="btn-sm">AI Summary</button>
        ${item.attachment_path ? `<button type="button" id="drawerAttachBtn" class="btn-sm">Download File</button>` : ''}
      </div>
      <div class="rp-actions">
        <a class="rp-btn-orange" href="mailto:${encodeURIComponent(item.email)}?subject=${encodeURIComponent(`Re: ${item.project_title || 'Your Enquiry'} (${item.reference_id || ''})`)}">Reply by Email</a>
        ${waUrl ? `<a class="rp-btn-dark" style="text-align:center;text-decoration:none;" href="${waUrl}" target="_blank" rel="noopener noreferrer">Contact on WhatsApp</a>` : `<button type="button" id="drawerArchiveBtn" class="rp-btn-dark">Archive</button>`}
      </div>`;

    $('#inquiryDrawer').hidden = false;
    $('#closeDrawerBtn')?.addEventListener('click', () => { $('#inquiryDrawer').hidden = true; });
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
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ action: 'logout' })
        });
      } catch {}
    }
    showLogin('Signed out securely.');
  }

  function bindGlobalEvents() {
    startClock();

    $('#pwToggleBtn')?.addEventListener('click', () => {
      const inp = $('#loginPassword');
      if (!inp) return;
      const isPw = inp.type === 'password';
      inp.type = isPw ? 'text' : 'password';
      $('#pwToggleBtn').setAttribute('aria-pressed', String(isPw));
    });

    $('#mfaToggleBtn')?.addEventListener('click', () => {
      const wrap = $('#mfaFieldWrap');
      if (!wrap) return;
      wrap.hidden = !wrap.hidden;
      $('#mfaToggleBtn')?.setAttribute('aria-expanded', String(!wrap.hidden));
      if (!wrap.hidden) $('#loginMfaInput')?.focus();
    });

    const setAuthMode = (mode) => {
      const loginF = $('#loginForm');
      const forgotF = $('#forgotForm');
      const signupF = $('#signupForm');
      const heading = $('#authHeading');
      const topBtn = $('#topAuthSwitchBtn');
      if (loginF) loginF.hidden = mode !== 'login';
      if (forgotF) forgotF.hidden = mode !== 'forgot';
      if (signupF) signupF.hidden = mode !== 'signup';
      ['#loginFeedback', '#forgotFeedback', '#signupFeedback'].forEach((sel) => {
        const el = $(sel);
        if (el) { el.className = 'form-feedback'; el.textContent = ''; }
      });
      if (heading) {
        heading.textContent = mode === 'signup' ? 'Sign up' : mode === 'forgot' ? 'Reset password' : 'Log in';
      }
      if (topBtn) {
        topBtn.textContent = mode === 'signup' ? 'LOG IN' : 'SIGN UP';
      }
    };

    $('#topAuthSwitchBtn')?.addEventListener('click', () => {
      const isSignup = !$('#signupForm')?.hidden;
      setAuthMode(isSignup ? 'login' : 'signup');
    });
    $('#signupBackBtn')?.addEventListener('click', () => setAuthMode('login'));
    $('#forgotToggleBtn')?.addEventListener('click', () => setAuthMode('forgot'));
    $('#forgotCancelBtn')?.addEventListener('click', () => setAuthMode('login'));

    $('#signupForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fb = $('#signupFeedback');
      const btn = $('#signupSubmitBtn');
      fb.className = 'form-feedback';
      fb.textContent = 'Submitting registration…';
      btn.disabled = true;
      try {
        const raw = Object.fromEntries(new FormData(e.target));
        const res = await fetch('/api/admin-auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'signup', ...raw })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          fb.textContent = data.error || 'Unable to register account.';
          return;
        }
        fb.classList.add('is-ok');
        fb.textContent = data.message || 'Verification email sent. Return to Log in after verifying.';
        e.target.reset();
        setTimeout(() => setAuthMode('login'), 2200);
      } catch {
        fb.textContent = 'Network error. Please try again.';
      } finally {
        btn.disabled = false;
      }
    });
    $('#forgotForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fb = $('#forgotFeedback');
      const btn = e.target.querySelector('button[type="submit"]');
      fb.className = 'form-feedback';
      fb.textContent = 'Sending recovery request…';
      if (btn) btn.disabled = true;
      try {
        const email = new FormData(e.target).get('email');
        const res = await fetch('/api/admin-auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'forgot-password', email })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok) fb.classList.add('is-ok');
        fb.textContent = data.message || data.error || 'If that email is registered, a recovery link has been sent.';
      } catch {
        fb.textContent = 'Network error. Please try again.';
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    $('#loginForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fb = $('#loginFeedback');
      const btn = $('#loginSubmitBtn');
      fb.textContent = '';
      btn.disabled = true;
      btn.textContent = 'VERIFYING…';
      try {
        const rawForm = Object.fromEntries(new FormData(e.target));
        const mfaVal = String(rawForm.mfaInput || '').trim();
        const payload = {
          email: rawForm.email,
          password: rawForm.password,
          totpCode: /^\d{6}$/.test(mfaVal) ? mfaVal : '',
          recoveryCode: mfaVal && !/^\d{6}$/.test(mfaVal) ? mfaVal : ''
        };
        const res = await fetch('/api/admin-auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (data.requires2FA && $('#mfaFieldWrap')) {
            $('#mfaFieldWrap').hidden = false;
            $('#loginMfaInput')?.focus();
          }
          fb.textContent = data.error || 'Sign-in failed.';
          return;
        }
        state.token = data.accessToken;
        state.mfaToken = data.mfaToken || '';
        sessionStorage.setItem('hxsn_admin_token', state.token);
        if (state.mfaToken) sessionStorage.setItem('hxsn_admin_mfa', state.mfaToken);
        else sessionStorage.removeItem('hxsn_admin_mfa');
        showWorkspace();
      } catch {
        fb.textContent = 'Network error. Please try again.';
      } finally {
        btn.disabled = false;
        btn.textContent = 'SIGN IN';
      }
    });

    $$('.sb-item[data-view]').forEach((b) => b.addEventListener('click', () => switchView(b.dataset.view)));
    $('#sbLogoutBtn')?.addEventListener('click', handleLogout);
    $('#ddLogoutBtn')?.addEventListener('click', handleLogout);
    $('#sbExpandBtn')?.addEventListener('click', () => $('#cmdSidebar').classList.toggle('is-expanded'));
    $('#mobileMenuBtn')?.addEventListener('click', () => $('#cmdSidebar').classList.toggle('is-mobile-open'));
    $('#refreshAllBtn')?.addEventListener('click', () => { toast('Refreshing Command Center…'); loadAllData(); });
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
        $('#notifDropdown').hidden = true;
        $('#profileDropdown').hidden = true;
        $('#cmdSidebar')?.classList.remove('is-mobile-open');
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
  if (state.token) showWorkspace();
})();
