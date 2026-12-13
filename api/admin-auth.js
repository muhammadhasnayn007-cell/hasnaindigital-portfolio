const { createClient } = require('@supabase/supabase-js');
const { getClientIp, checkRateLimit, createBoundedTtlCache } = require('../lib/security');
const { verifyTotpCode, recordSecurityEvent } = require('../lib/security-monitor');

const failedLoginTracker = new Map();
const revokedTokenCache = createBoundedTtlCache(500, 24 * 60 * 60 * 1000);

function client() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error('Supabase authentication is not configured.');
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

function recordFailedLogin(ip) {
  const now = Date.now();
  const entry = failedLoginTracker.get(ip) || { count: 0, resetAt: now + 300000 };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + 300000;
  }
  entry.count += 1;
  failedLoginTracker.set(ip, entry);
  if (entry.count >= 3) {
    void recordSecurityEvent({
      category: 'admin_login_bruteforce',
      severity: 'high',
      summary: `Repeated failed admin login attempts (${entry.count} in 5m).`,
      metadata: { ip, attempts: entry.count },
      notifyOwner: true
    });
  }
}

async function authenticate(req) {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!token || revokedTokenCache.has(token)) return null;
  const admin = require('../lib/supabase-server').getSupabaseAdmin();
  const { data, error } = await admin.auth.getUser(token);
  return error || data.user?.app_metadata?.role !== 'admin' ? null : { admin, user: data.user, token };
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Method not allowed.' });

  const ip = getClientIp(req);
  if (req.body?.action === 'logout') {
    const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
    if (token) {
      revokedTokenCache.add(token);
      try {
        const admin = require('../lib/supabase-server').getSupabaseAdmin();
        await admin.auth.admin.signOut(token).catch(() => {});
      } catch {}
    }
    void recordSecurityEvent({
      category: 'admin_account_event',
      severity: 'low',
      summary: 'Administrator signed out and session token revoked.',
      metadata: { ip }
    });
    return res.status(200).json({ success: true, loggedOut: true });
  }

  const rateCheck = checkRateLimit(`${ip}:admin-login`, 8, 300000);
  if (!rateCheck.allowed) {
    recordFailedLogin(ip);
    return res.status(429).json({ success: false, error: 'Too many sign-in attempts. Please wait before trying again.' });
  }

  const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const totpCode = typeof req.body?.totpCode === 'string' ? req.body.totpCode.trim() : '';
  if (!email || !password) return res.status(400).json({ success: false, error: 'Email and password are required.' });

  try {
    const totpSecret = String(process.env.ADMIN_TOTP_SECRET || '').trim();
    if (totpSecret && !verifyTotpCode(totpSecret, totpCode)) {
      recordFailedLogin(ip);
      return res.status(401).json({
        success: false,
        requires2FA: true,
        error: totpCode ? 'Invalid 2FA verification code.' : 'Two-factor authentication code is required.'
      });
    }

    const authClient = client();
    const { data, error } = await authClient.auth.signInWithPassword({ email, password });
    if (error || !data.session || data.user?.app_metadata?.role !== 'admin') {
      recordFailedLogin(ip);
      return res.status(401).json({ success: false, error: 'Invalid administrator credentials.' });
    }

    failedLoginTracker.delete(ip);
    void recordSecurityEvent({
      category: 'admin_account_event',
      severity: 'low',
      summary: 'Administrator signed in successfully.',
      metadata: { ip, twoFactor: Boolean(totpSecret) }
    });
    return res.status(200).json({
      success: true,
      accessToken: data.session.access_token,
      expiresAt: data.session.expires_at || null,
      user: { email: data.user.email }
    });
  } catch (error) {
    console.error('[v0] Admin auth failed:', error.message);
    return res.status(500).json({ success: false, error: 'Administrator authentication is temporarily unavailable.' });
  }
};

module.exports.authenticate = authenticate;
