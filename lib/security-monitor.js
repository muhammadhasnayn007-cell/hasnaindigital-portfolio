// Privacy-Conscious Security Monitoring, PKT Alerts, TOTP 2FA & Recovery Codes
const crypto = require('crypto');
const { redactSecrets, createBoundedTtlCache } = require('./security');

const ALERT_COOLDOWN_MS = 15 * 60 * 1000;
const recentAlerts = createBoundedTtlCache(200, ALERT_COOLDOWN_MS);
const consumedRecoveryHashes = createBoundedTtlCache(200, 30 * 24 * 60 * 60 * 1000);
const securityEventLog = [];
const alertHistoryLog = [];
const MAX_IN_MEMORY_EVENTS = 100;

const RECOMMENDED_ACTIONS = {
  admin_login_bruteforce: 'Review recent login IPs in Admin Security Dashboard and verify 2FA is active.',
  suspicious_auth_activity: 'Verify admin session integrity, rotate password or 2FA secret if unrecognized.',
  contact_rate_abuse: 'Monitor source IP activity; rate-limiting is actively blocking excess requests.',
  ai_rate_abuse: 'Review AI usage caps and ensure daily quota protection remains within budget.',
  app_unhandled_error: 'Inspect Vercel production runtime logs for the latest deployment immediately.',
  email_delivery_failure: 'Check Resend/Gmail SMTP status and retry pending notifications if needed.',
  admin_account_event: 'Confirm this administrative sign-in, sign-out, or recovery-code action was authorized.'
};

function formatPktTimestamp(date = new Date()) {
  try {
    const formatted = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Karachi',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    }).format(date);
    return `${formatted.replace(/\b(am|pm)\b/i, (m) => m.toUpperCase())} PKT`;
  } catch {
    return `${date.toISOString()} PKT`;
  }
}

function base32ToBuffer(base32) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const cleaned = String(base32 || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const output = [];
  for (const ch of cleaned) {
    const idx = alphabet.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

function generateTotpCode(secretBase32, counter) {
  const key = base32ToBuffer(secretBase32);
  if (!key.length) return '';
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

function verifyTotpCode(secretBase32, code, nowMs = Date.now()) {
  const normalizedCode = String(code || '').replace(/[\s-]+/g, '').trim();
  if (!/^\d{6}$/.test(normalizedCode)) return false;
  const key = base32ToBuffer(secretBase32);
  if (!key.length) return false;
  const currentStep = Math.floor(nowMs / 1000 / 30);
  const candidateBuf = Buffer.from(normalizedCode, 'utf8');
  for (const offset of [-2, -1, 0, 1, 2]) {
    const expected = generateTotpCode(secretBase32, currentStep + offset);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (expectedBuf.length === candidateBuf.length && crypto.timingSafeEqual(expectedBuf, candidateBuf)) {
      return true;
    }
  }
  return false;
}

function hashRecoveryCode(code) {
  const normalized = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!normalized) return '';
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

function verifyAndConsumeRecoveryCode(code, configuredHashesCsv) {
  const candidateHash = hashRecoveryCode(code);
  if (!candidateHash || consumedRecoveryHashes.has(candidateHash)) return false;
  const hashes = String(configuredHashesCsv || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter((h) => /^[a-f0-9]{64}$/.test(h));
  const candidateBuf = Buffer.from(candidateHash, 'hex');
  for (const h of hashes) {
    const expectedBuf = Buffer.from(h, 'hex');
    if (expectedBuf.length === candidateBuf.length && crypto.timingSafeEqual(expectedBuf, candidateBuf)) {
      consumedRecoveryHashes.add(candidateHash);
      return true;
    }
  }
  return false;
}

const SLIDING_IDLE_SECONDS = 21 * 24 * 60 * 60;
const ADMIN_SESSION_COOKIE = 'hxsn_admin_session';

function getMfaSigningSecret() {
  return String(process.env.ADMIN_MFA_SECRET || process.env.RETRY_TOKEN_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || 'hxsn-local-mfa-dev').trim();
}

function createMfaProofToken(userId, expiresAtSec = Math.floor(Date.now() / 1000) + SLIDING_IDLE_SECONDS) {
  const payload = `${String(userId)}.${Number(expiresAtSec)}`;
  const sig = crypto.createHmac('sha256', getMfaSigningSecret()).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function verifyMfaProofToken(token, userId, nowSec = Math.floor(Date.now() / 1000)) {
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 3) return false;
  const [tokenUid, expStr, providedSig] = parts;
  if (!tokenUid || tokenUid !== String(userId)) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < nowSec) return false;
  if (!/^[a-f0-9]{64}$/i.test(providedSig)) return false;
  const expectedSig = crypto.createHmac('sha256', getMfaSigningSecret()).update(`${tokenUid}.${expStr}`).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(expectedSig, 'hex'), Buffer.from(providedSig, 'hex'));
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (!k) continue;
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

function signSessionPayload(payloadB64) {
  return crypto.createHmac('sha256', `session:${getMfaSigningSecret()}`).update(payloadB64).digest('hex');
}

function createAdminSessionCookieValue({ uid, rt, mfa = '', iat = Math.floor(Date.now() / 1000), exp } = {}) {
  const issuedAt = Number(iat) || Math.floor(Date.now() / 1000);
  const expiresAt = Number(exp) || issuedAt + SLIDING_IDLE_SECONDS;
  const payloadB64 = Buffer.from(JSON.stringify({
    uid: String(uid || ''),
    rt: String(rt || ''),
    mfa: String(mfa || ''),
    iat: issuedAt,
    exp: expiresAt
  }), 'utf8').toString('base64url');
  return `${payloadB64}.${signSessionPayload(payloadB64)}`;
}

function verifyAdminSessionCookieValue(rawValue, nowSec = Math.floor(Date.now() / 1000)) {
  const parts = String(rawValue || '').trim().split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, providedSig] = parts;
  if (!payloadB64 || !/^[a-f0-9]{64}$/i.test(providedSig)) return null;
  const expectedSig = signSessionPayload(payloadB64);
  if (!crypto.timingSafeEqual(Buffer.from(expectedSig, 'hex'), Buffer.from(providedSig, 'hex'))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed.uid !== 'string' || !parsed.uid || typeof parsed.rt !== 'string' || !parsed.rt) {
      return null;
    }
    const iat = Number(parsed.iat);
    const exp = Number(parsed.exp);
    if (!Number.isFinite(iat) || !Number.isFinite(exp)) return null;
    if (exp < nowSec || nowSec - iat > SLIDING_IDLE_SECONDS) return null;
    return {
      uid: parsed.uid,
      rt: parsed.rt,
      mfa: typeof parsed.mfa === 'string' ? parsed.mfa : '',
      iat,
      exp
    };
  } catch {
    return null;
  }
}

function buildAdminSessionCookieHeader(value, req, maxAgeSec = SLIDING_IDLE_SECONDS) {
  const isHttps = req?.headers?.['x-forwarded-proto'] === 'https' || process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
  const attrs = [
    `${ADMIN_SESSION_COOKIE}=${encodeURIComponent(value || '')}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSec))}`
  ];
  if (isHttps) attrs.push('Secure');
  return attrs.join('; ');
}

function sanitizeMetadata(metadata = {}) {
  const clean = {};
  for (const [k, v] of Object.entries(metadata || {})) {
    if (/pass|secret|token|key|auth|cookie|recovery/i.test(k)) continue;
    clean[k] = typeof v === 'string' ? redactSecrets(v).slice(0, 160) : v;
  }
  return clean;
}

async function recordSecurityEvent({ category, severity = 'medium', summary, metadata = {}, notifyOwner = false, recommendedAction }) {
  const cat = String(category || 'security_event');
  const pktTimestamp = formatPktTimestamp();
  const action = recommendedAction || RECOMMENDED_ACTIONS[cat] || 'Inspect production logs and admin security dashboard.';
  const entry = {
    timestamp: new Date().toISOString(),
    pktTimestamp,
    category: cat,
    severity,
    summary: redactSecrets(String(summary || '')).slice(0, 240),
    recommendedAction: action,
    metadata: sanitizeMetadata(metadata)
  };
  securityEventLog.push(entry);
  if (securityEventLog.length > MAX_IN_MEMORY_EVENTS) securityEventLog.shift();

  const logFn = severity === 'high' || severity === 'critical' ? console.error : console.warn;
  logFn(`[SECURITY:${entry.severity.toUpperCase()}] ${entry.category} (${pktTimestamp}): ${entry.summary}`, JSON.stringify(entry.metadata));

  if (!notifyOwner) return { recorded: true, alerted: false, entry };
  const dedupeKey = `${entry.category}:${entry.severity}`;
  if (recentAlerts.has(dedupeKey)) return { recorded: true, alerted: false, deduplicated: true, entry };
  recentAlerts.add(dedupeKey);

  const alertRecord = {
    timestamp: entry.timestamp,
    pktTimestamp,
    category: entry.category,
    severity: entry.severity,
    summary: entry.summary,
    recommendedAction: entry.recommendedAction,
    dispatched: false
  };
  alertHistoryLog.push(alertRecord);
  if (alertHistoryLog.length > 50) alertHistoryLog.shift();

  if (process.env.NODE_ENV !== 'production') {
    return { recorded: true, alerted: false, simulatedInNonProd: true, entry };
  }

  try {
    const mailer = require('./mailer');
    const contactEmail = String(process.env.CONTACT_EMAIL || '').trim();
    if (!contactEmail || typeof mailer.sendEmail !== 'function') {
      return { recorded: true, alerted: false, entry };
    }
    const safeSummary = entry.summary.replace(/[<>&]/g, '');
    const safeAction = entry.recommendedAction.replace(/[<>&]/g, '');
    await mailer.sendEmail({
      to: contactEmail,
      subject: `[Security Alert · ${entry.severity.toUpperCase()}] ${entry.category} | HXSN`,
      text: [
        `HXSN Digital Technologies — Security Alert`,
        `Time: ${pktTimestamp}`,
        `Category: ${entry.category}`,
        `Severity: ${entry.severity.toUpperCase()}`,
        `Summary: ${entry.summary}`,
        `Recommended Action: ${entry.recommendedAction}`,
        `Details: ${JSON.stringify(entry.metadata)}`
      ].join('\n'),
      html: `<div style="font-family:Arial,sans-serif;background:#111113;color:#fff;padding:20px;border:1px solid #29292E;border-radius:12px;">
        <h2 style="margin:0 0 12px;color:#FF3347;">Security Alert (${entry.severity.toUpperCase()})</h2>
        <p><strong>Time:</strong> ${pktTimestamp}</p>
        <p><strong>Category:</strong> ${entry.category}</p>
        <p><strong>Summary:</strong> ${safeSummary}</p>
        <p><strong>Recommended Action:</strong> ${safeAction}</p>
        <pre style="background:#18181B;padding:12px;border-radius:8px;color:#B4B4BD;">${JSON.stringify(entry.metadata, null, 2)}</pre>
      </div>`,
      timeoutMs: 6500
    });
    alertRecord.dispatched = true;
    return { recorded: true, alerted: true, entry };
  } catch (err) {
    console.warn('[SECURITY] Owner alert dispatch skipped:', redactSecrets(err.message || ''));
    return { recorded: true, alerted: false, entry };
  }
}

module.exports = {
  formatPktTimestamp,
  verifyTotpCode,
  generateTotpCode,
  hashRecoveryCode,
  verifyAndConsumeRecoveryCode,
  createMfaProofToken,
  verifyMfaProofToken,
  SLIDING_IDLE_SECONDS,
  ADMIN_SESSION_COOKIE,
  parseCookies,
  createAdminSessionCookieValue,
  verifyAdminSessionCookieValue,
  buildAdminSessionCookieHeader,
  recordSecurityEvent,
  getRecentSecurityEvents: () => [...securityEventLog],
  getAlertHistory: () => [...alertHistoryLog]
};
