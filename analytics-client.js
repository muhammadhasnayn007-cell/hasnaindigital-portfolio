(() => {
  if (window.__hxsnAnalyticsInitialized) return;
  window.__hxsnAnalyticsInitialized = true;
  const consentCookie = 'hxsn_analytics_consent';
  const consentValue = () => document.cookie.split('; ').find((item) => item.startsWith(`${consentCookie}=`))?.split('=')[1] || null;
  const setConsent = (value) => {
    document.cookie = `${consentCookie}=${value}; Max-Age=31536000; Path=/; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`;
  };
  const privacySignal = () => navigator.doNotTrack === '1' || navigator.globalPrivacyControl === true;
  const getSessionId = () => {
    try {
      const key = 'hxsn_analytics_session';
      let value = sessionStorage.getItem(key);
      if (!value) { value = crypto.randomUUID().replace(/[^a-z0-9-]/gi, ''); sessionStorage.setItem(key, value); }
      return value;
    } catch { return null; }
  };

  window.hxsnTrack = (eventName, metadata = {}) => {
    const p = (location.pathname || '').toLowerCase();
    if (p.startsWith('/hxsn-login') || p.startsWith('/hxsn-dashboard') || p.startsWith('/admin') || p.startsWith('/reset-password')) return;
    if (consentValue() !== 'granted' || privacySignal()) return;
    const payload = { eventName, path: location.pathname, metadata, sessionId: getSessionId(), deviceCategory: innerWidth < 640 ? 'mobile' : innerWidth < 1024 ? 'tablet' : 'desktop', referrerHost: document.referrer ? new URL(document.referrer).hostname : null };
    const body = JSON.stringify(payload);
    if (navigator.sendBeacon) navigator.sendBeacon('/api/analytics', new Blob([body], { type: 'application/json' }));
    else fetch('/api/analytics', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
  };

  const closeConsent = () => document.querySelector('.privacy-consent-popup')?.remove();
  const renderConsent = () => {
    closeConsent();
    const banner = document.createElement('aside');
    banner.className = 'privacy-consent-popup';
    banner.setAttribute('role', 'dialog');
    banner.setAttribute('aria-modal', 'false');
    banner.setAttribute('aria-labelledby', 'privacy-consent-title');
    banner.innerHTML = '<div class="privacy-consent-copy"><strong id="privacy-consent-title">Privacy choice</strong><p>Allow anonymous analytics to help improve this site. No advertising trackers are used.</p></div><div class="privacy-consent-actions"><button class="privacy-consent-btn privacy-consent-btn-decline" type="button" data-consent="declined">Decline</button><button class="privacy-consent-btn privacy-consent-btn-allow" type="button" data-consent="granted">Allow analytics</button></div>';
    banner.querySelectorAll('[data-consent]').forEach((button) => button.addEventListener('click', () => { setConsent(button.dataset.consent); closeConsent(); if (button.dataset.consent === 'granted') window.hxsnTrack('page_view'); }));
    document.body.appendChild(banner);
    banner.querySelector('[data-consent="declined"]')?.focus();
  };

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && document.querySelector('.privacy-consent-popup')) {
      closeConsent();
      document.querySelector('[data-privacy-settings], .privacy-settings')?.focus();
    }
  });

  const addPrivacySettings = () => {
    document.querySelectorAll('[data-privacy-settings]').forEach((trigger) => {
      if (trigger.dataset.privacyBound === '1') return;
      trigger.dataset.privacyBound = '1';
      trigger.addEventListener('click', renderConsent);
    });
  };

  const init = () => {
    addPrivacySettings();
    if (!consentValue() && !privacySignal()) renderConsent();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
  if (consentValue() === 'granted') window.hxsnTrack('page_view');
})();
