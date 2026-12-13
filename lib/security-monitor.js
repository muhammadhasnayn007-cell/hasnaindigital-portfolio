// Privacy-Conscious Security Monitoring & RFC 6238 TOTP Helper
const crypto = require('crypto');
const { redactSecrets, createBoundedTtlCache } = require('./security');

const ALERT_COOLDOWN_MS = 15 * 60 * 1000;
const recentAlerts = createBoundedTtlCache(200, ALERT_COOLDOWN_MS);
const securityEventLog = [];
const MAX_IN_MEMORY_EVENTS = 100;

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
  const normalizedCode = String(code || '').trim();
  if (!/^\d{6}$/.test(normalizedCode)) return false;
  const key = base32ToBuffer(secretBase32);
  if (!key.length) return false;
  const currentStep = Math.floor(nowMs / 1000 / 30);
  const candidateBuf = Buffer.from(normalizedCode, 'utf8');
  for (const offset of [-1, 0, 1]) {
    const expected = generateTotpCode(secretBase32, currentStep + offset);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (expectedBuf.length === candidateBuf.length && crypto.timingSafeEqual(expectedBuf, candidateBuf)) {
      return true;
    }
  }
  return false;
}

function sanitizeMetadata(metadata = {}) {
  const clean = {};
  for (const [k, v] of Object.entries(metadata || {})) {
    if (/pass|secret|token|key|auth|cookie/i.test(k)) continue;
    clean[k] = typeof v === 'string' ? redactSecrets(v).slice(0, 160) : v;
  }
  return clean;
}

async function recordSecurityEvent({ category, severity = 'medium', summary, metadata = {}, notifyOwner = false }) {
  const entry = {
    timestamp: new Date().toISOString(),
    category: String(category || 'security_event'),
    severity,
    summary: redactSecrets(String(summary || '')).slice(0, 240),
    metadata: sanitizeMetadata(metadata)
  };
  securityEventLog.push(entry);
  if (securityEventLog.length > MAX_IN_MEMORY_EVENTS) securityEventLog.shift();

  const logFn = severity === 'high' ? console.error : console.warn;
  logFn(`[SECURITY:${entry.severity.toUpperCase()}] ${entry.category}: ${entry.summary}`, JSON.stringify(entry.metadata));

  if (!notifyOwner || process.env.NODE_ENV !== 'production') return { recorded: true, alerted: false };
  const dedupeKey = `${entry.category}:${entry.severity}`;
  if (recentAlerts.has(dedupeKey)) return { recorded: true, alerted: false, deduplicated: true };
  recentAlerts.add(dedupeKey);

  try {
    const mailer = require('./mailer');
    const contactEmail = String(process.env.CONTACT_EMAIL || '').trim();
    if (!contactEmail || typeof mailer.sendEmail !== 'function') {
      return { recorded: true, alerted: false };
    }
    const safeSummary = entry.summary.replace(/[<>&]/g, '');
    await mailer.sendEmail({
      to: contactEmail,
      subject: `[Security Alert · ${entry.severity.toUpperCase()}] ${entry.category} | HXSN`,
      text: `Security Event: ${entry.category}\nSeverity: ${entry.severity}\nTime: ${entry.timestamp}\nSummary: ${entry.summary}\nMetadata: ${JSON.stringify(entry.metadata)}`,
      html: `<p><strong>Security Event:</strong> ${entry.category}</p><p><strong>Severity:</strong> ${entry.severity}</p><p><strong>Time:</strong> ${entry.timestamp}</p><p><strong>Summary:</strong> ${safeSummary}</p><pre>${JSON.stringify(entry.metadata, null, 2)}</pre>`,
      timeoutMs: 5000
    });
    return { recorded: true, alerted: true };
  } catch (err) {
    console.warn('[SECURITY] Owner alert dispatch skipped:', redactSecrets(err.message || ''));
    return { recorded: true, alerted: false };
  }
}

module.exports = {
  verifyTotpCode,
  generateTotpCode,
  recordSecurityEvent,
  getRecentSecurityEvents: () => [...securityEventLog]
};
