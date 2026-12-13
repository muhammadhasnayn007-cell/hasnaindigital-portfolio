const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');
const { getSupabaseAdmin } = require('../lib/supabase-server');
const { getClientIp, checkRateLimit, createBoundedTtlCache, isValidEmail, isAllowedExternalUrl, escapeHtml, redactSecrets } = require('../lib/security');
const mailer = require('../lib/mailer');
const {
  verifyTotpCode,
  verifyAndConsumeRecoveryCode,
  createMfaProofToken,
  verifyMfaProofToken,
  SLIDING_IDLE_SECONDS,
  ADMIN_SESSION_COOKIE,
  parseCookies,
  createAdminSessionCookieValue,
  verifyAdminSessionCookieValue,
  buildAdminSessionCookieHeader,
  recordSecurityEvent
} = require('../lib/security-monitor');

const failedLoginTracker = new Map();
const revokedTokenCache = createBoundedTtlCache(500, 24 * 60 * 60 * 1000);
const activeAdminSessions = new Map();

function client() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error('Supabase authentication is not configured.');
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

function recordFailedLogin(ip, reason = 'Invalid credentials') {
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
      summary: `Repeated failed admin login attempts (${entry.count} in 5m): ${reason}.`,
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
  if (error || data.user?.app_metadata?.role !== 'admin') return null;

  const totpSecret = String(process.env.ADMIN_TOTP_SECRET || '').trim();
  if (totpSecret) {
    const mfaHeader = req.headers['x-admin-mfa'] || req.headers['X-Admin-MFA'] || '';
    if (!verifyMfaProofToken(mfaHeader, data.user.id)) {
      void recordSecurityEvent({
        category: 'suspicious_auth_activity',
        severity: 'high',
        summary: 'Admin API request rejected due to missing or invalid MFA proof.',
        metadata: { ip: getClientIp(req), userId: data.user.id },
        notifyOwner: true
      });
      return null;
    }
  }
  return { admin, user: data.user, token };
}

function getAdminAuthStats() {
  let totalFailed = 0;
  const now = Date.now();
  for (const [ip, entry] of failedLoginTracker.entries()) {
    if (now > entry.resetAt) failedLoginTracker.delete(ip);
    else totalFailed += entry.count;
  }
  for (const [uid, sess] of activeAdminSessions.entries()) {
    if (sess.expiresAt && sess.expiresAt * 1000 < now) activeAdminSessions.delete(uid);
  }
  return {
    failedLoginCount: totalFailed,
    activeSessions: [...activeAdminSessions.values()],
    twoFactorEnabled: Boolean(String(process.env.ADMIN_TOTP_SECRET || '').trim()),
    recoveryCodesConfigured: Boolean(String(process.env.ADMIN_RECOVERY_CODES_HASH || '').trim())
  };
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
        const { data } = await admin.auth.getUser(token).catch(() => ({ data: null }));
        if (data?.user?.id) activeAdminSessions.delete(data.user.id);
        await admin.auth.admin.signOut(token).catch(() => {});
      } catch {}
    }
    res.setHeader('Set-Cookie', buildAdminSessionCookieHeader('', req, 0));
    void recordSecurityEvent({
      category: 'admin_account_event',
      severity: 'low',
      summary: 'Administrator signed out and session token revoked.',
      metadata: { ip }
    });
    return res.status(200).json({ success: true, loggedOut: true });
  }

  if (req.body?.action === 'session') {
    const cookies = parseCookies(req.headers?.cookie || '');
    const sessionData = verifyAdminSessionCookieValue(cookies[ADMIN_SESSION_COOKIE]);
    if (!sessionData) {
      res.setHeader('Set-Cookie', buildAdminSessionCookieHeader('', req, 0));
      return res.status(401).json({ success: false, error: 'No active administrator session.' });
    }

    const totpSecret = String(process.env.ADMIN_TOTP_SECRET || '').trim();
    if (totpSecret && !verifyMfaProofToken(sessionData.mfa, sessionData.uid)) {
      res.setHeader('Set-Cookie', buildAdminSessionCookieHeader('', req, 0));
      return res.status(401).json({ success: false, error: 'MFA session expired. Please sign in again.' });
    }

    try {
      const authClient = client();
      const { data: refreshed, error: refreshError } = await authClient.auth.refreshSession({
        refresh_token: sessionData.rt
      });
      const user = refreshed?.user;
      const session = refreshed?.session;
      if (
        refreshError ||
        !session?.access_token ||
        user?.id !== sessionData.uid ||
        user?.app_metadata?.role !== 'admin' ||
        revokedTokenCache.has(session.access_token)
      ) {
        res.setHeader('Set-Cookie', buildAdminSessionCookieHeader('', req, 0));
        return res.status(401).json({ success: false, error: 'Administrator session expired. Please sign in again.' });
      }

      const nowSec = Math.floor(Date.now() / 1000);
      const slidingExpiresAt = nowSec + SLIDING_IDLE_SECONDS;
      const mfaToken = totpSecret ? createMfaProofToken(user.id, slidingExpiresAt) : null;
      const nextRefreshToken = session.refresh_token || sessionData.rt;
      const cookieVal = createAdminSessionCookieValue({
        uid: user.id,
        rt: nextRefreshToken,
        mfa: mfaToken || '',
        iat: nowSec,
        exp: slidingExpiresAt
      });
      res.setHeader('Set-Cookie', buildAdminSessionCookieHeader(cookieVal, req, SLIDING_IDLE_SECONDS));

      activeAdminSessions.set(user.id, {
        email: user.email,
        expiresAt: slidingExpiresAt,
        signedInAt: activeAdminSessions.get(user.id)?.signedInAt || new Date().toISOString(),
        lastActivityAt: new Date().toISOString(),
        twoFactorVerified: Boolean(totpSecret)
      });

      return res.status(200).json({
        success: true,
        accessToken: session.access_token,
        mfaToken,
        expiresAt: session.expires_at || nowSec + 3600,
        slidingExpiresAt,
        user: { email: user.email }
      });
    } catch (err) {
      console.error('[v0] Admin session refresh failed:', err.message);
      return res.status(500).json({ success: false, error: 'Administrator session service is temporarily unavailable.' });
    }
  }

  if (req.body?.action === 'forgot-password') {
    const forgotRate = checkRateLimit(`${ip}:admin-forgot`, 3, 900000);
    if (!forgotRate.allowed) {
      return res.status(429).json({
        success: false,
        error: 'Too many password recovery requests. Please wait 15 minutes before trying again.'
      });
    }
    const recoveryEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!recoveryEmail || !isValidEmail(recoveryEmail)) {
      return res.status(400).json({ success: false, error: 'Please provide a valid email address.' });
    }
    const rawSiteUrl = String(process.env.SITE_URL || 'https://hasnaindigital-portfolio.vercel.app').trim().replace(/\/$/, '');
    const safeSiteUrl = isAllowedExternalUrl(rawSiteUrl) ? rawSiteUrl : 'https://hasnaindigital-portfolio.vercel.app';
    const redirectTo = `${safeSiteUrl}/reset-password.html`;

    const authorizedOwnerEmail = String(
      process.env.ADMIN_OWNER_EMAIL || process.env.CONTACT_EMAIL || 'muhammadhasnayn007@gmail.com'
    ).trim().toLowerCase();

    try {
      if (recoveryEmail === authorizedOwnerEmail) {
        let actionLink = '';
        try {
          const adminClient = getSupabaseAdmin();
          const { data: linkData, error: linkErr } = await adminClient.auth.admin.generateLink({
            type: 'recovery',
            email: recoveryEmail,
            options: { redirectTo }
          });
          if (linkErr) throw linkErr;
          const hashedToken = linkData?.properties?.hashed_token || '';
          actionLink = hashedToken
            ? `${safeSiteUrl}/reset-password.html?token_hash=${encodeURIComponent(hashedToken)}&type=recovery`
            : (linkData?.properties?.action_link || '');
        } catch (genErr) {
          console.warn('[v0] Admin generateLink recovery fallback:', redactSecrets(genErr.message || ''));
        }

        if (actionLink) {
          const safeLink = escapeHtml(actionLink);
          await mailer.sendEmail({
            to: recoveryEmail,
            subject: 'Reset Your Admin Password | HXSN Digital Technologies',
            html: `
              <div style="background:#080808;color:#FFFFFF;font-family:Arial,sans-serif;padding:28px;border-radius:12px;max-width:600px;margin:0 auto;border:1px solid #29292E;">
                <h2 style="margin:0 0 12px;color:#FFFFFF;">Admin Password Recovery</h2>
                <p style="margin:0 0 18px;color:#B4B4BD;line-height:1.6;">A password reset was requested for your HXSN Command Center administrator account. Click the secure, single-use link below to set a new password:</p>
                <p style="margin:0 0 22px;">
                  <a href="${safeLink}" style="display:inline-block;background:#2563EB;color:#FFFFFF;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:700;">Reset Admin Password</a>
                </p>
                <p style="margin:0;color:#8E8E98;font-size:12px;">If you did not request this, you can safely ignore this email. Your existing password and 2FA remain unchanged.</p>
              </div>
            `,
            text: `Admin Password Recovery - HXSN Digital Technologies\n\nOpen this secure single-use link to reset your password:\n${actionLink}\n\nIf you did not request this, you can safely ignore this email.`,
            preferSmtp: true,
            timeoutMs: 8000
          });
        } else {
          const { error: resetErr } = await client().auth.resetPasswordForEmail(recoveryEmail, { redirectTo });
          if (resetErr) {
            console.warn('[v0] Password recovery dispatch warning:', redactSecrets(resetErr.message || ''));
          }
        }
      }
    } catch (err) {
      console.warn('[v0] Password recovery dispatch warning:', redactSecrets(err.message || ''));
    }
    void recordSecurityEvent({
      category: 'admin_account_event',
      severity: 'low',
      summary: 'Administrator password recovery link requested.',
      metadata: { ip }
    });
    return res.status(200).json({
      success: true,
      message: 'If that email is registered, a password recovery link has been sent. Please check your inbox.'
    });
  }

  if (req.body?.action === 'complete-recovery') {
    const resetRate = checkRateLimit(`${ip}:admin-reset`, 5, 900000);
    if (!resetRate.allowed) {
      return res.status(429).json({
        success: false,
        error: 'Too many password reset attempts. Please wait 15 minutes before trying again.'
      });
    }
    const recoveryAccessToken = typeof req.body?.accessToken === 'string' ? req.body.accessToken.trim() : '';
    const tokenHash = typeof req.body?.tokenHash === 'string' ? req.body.tokenHash.trim() : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (!recoveryAccessToken && !tokenHash) {
      return res.status(400).json({ success: false, error: 'Invalid or missing password recovery token.' });
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      return res.status(400).json({ success: false, error: 'New password must be between 8 and 128 characters.' });
    }

    try {
      const admin = require('../lib/supabase-server').getSupabaseAdmin();
      let recoveredUser = null;
      if (recoveryAccessToken) {
        const { data, error } = await admin.auth.getUser(recoveryAccessToken);
        if (!error && data?.user) recoveredUser = data.user;
      } else if (tokenHash) {
        const { data, error } = await client().auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' });
        if (!error && data?.user) recoveredUser = data.user;
      }

      if (!recoveredUser || recoveredUser.app_metadata?.role !== 'admin') {
        void recordSecurityEvent({
          category: 'suspicious_auth_activity',
          severity: 'medium',
          summary: 'Invalid, expired, or non-admin password recovery attempt rejected.',
          metadata: { ip }
        });
        return res.status(401).json({
          success: false,
          error: 'This password recovery link is invalid or has expired. Please request a new one.'
        });
      }

      const { error: updateErr } = await admin.auth.admin.updateUserById(recoveredUser.id, { password: newPassword });
      if (updateErr) {
        return res.status(400).json({ success: false, error: updateErr.message || 'Could not update password.' });
      }
      activeAdminSessions.delete(recoveredUser.id);
      void recordSecurityEvent({
        category: 'admin_account_event',
        severity: 'medium',
        summary: 'Administrator password updated via official recovery flow (2FA and admin privileges preserved).',
        metadata: { ip, userId: recoveredUser.id },
        notifyOwner: true
      });
      return res.status(200).json({
        success: true,
        message: 'Your administrator password has been updated. Please sign in with your new password and 2FA code.'
      });
    } catch (err) {
      console.error('[v0] Complete recovery failed:', err.message);
      return res.status(500).json({ success: false, error: 'Unable to complete password reset right now.' });
    }
  }

  if (req.body?.action === 'signup') {
    const signupRate = checkRateLimit(`${ip}:admin-signup`, 5, 900000);
    if (!signupRate.allowed) {
      return res.status(429).json({
        success: false,
        error: 'Too many registration attempts. Please wait 15 minutes before trying again.'
      });
    }

    const authorizedOwnerEmail = String(
      process.env.ADMIN_OWNER_EMAIL || process.env.CONTACT_EMAIL || 'muhammadhasnayn007@gmail.com'
    ).trim().toLowerCase();

    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
    const signupEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const signupPassword = typeof req.body?.password === 'string' ? req.body.password : '';
    if (fullName.length < 2 || fullName.length > 100) {
      return res.status(400).json({ success: false, error: 'Please provide your full name (2-100 characters).' });
    }
    if (!signupEmail || !isValidEmail(signupEmail)) {
      return res.status(400).json({ success: false, error: 'Please provide a valid email address.' });
    }
    if (signupEmail !== authorizedOwnerEmail) {
      void recordSecurityEvent({
        category: 'suspicious_auth_activity',
        severity: 'medium',
        summary: 'Unauthorized admin registration attempt blocked for non-owner email.',
        metadata: { ip }
      });
      return res.status(403).json({
        success: false,
        error: 'Registration is restricted to the authorized portfolio owner.'
      });
    }
    if (signupPassword.length < 8 || signupPassword.length > 128) {
      return res.status(400).json({ success: false, error: 'Password must be between 8 and 128 characters.' });
    }

    try {
      const adminClient = getSupabaseAdmin();
      if (adminClient?.auth?.admin?.listUsers) {
        const { data: usersPage, error: listErr } = await adminClient.auth.admin.listUsers({ page: 1, perPage: 1000 });
        if (listErr) throw listErr;
        const users = usersPage?.users || [];
        const existingAdmin = users.find(
          (u) => String(u.email || '').trim().toLowerCase() === authorizedOwnerEmail || u.app_metadata?.role === 'admin'
        );
        if (existingAdmin) {
          void recordSecurityEvent({
            category: 'admin_account_event',
            severity: 'low',
            summary: 'Duplicate admin registration blocked: authorized administrator account already exists.',
            metadata: { ip }
          });
          return res.status(409).json({
            success: false,
            accountExists: true,
            error: 'An administrator account for this email already exists. Please sign in or reset your password.'
          });
        }
      }
    } catch (listCheckErr) {
      console.error('[v0] Admin signup existence check failed:', listCheckErr.message);
      return res.status(503).json({
        success: false,
        error: 'Unable to verify administrator registration status. Please try again shortly.'
      });
    }

    const rawSiteUrl = String(process.env.SITE_URL || 'https://hasnaindigital-portfolio.vercel.app').trim().replace(/\/$/, '');
    const safeSiteUrl = isAllowedExternalUrl(rawSiteUrl) ? rawSiteUrl : 'https://hasnaindigital-portfolio.vercel.app';

    try {
      // Never auto-grant admin role on signup; user must verify email & be explicitly approved.
      const { error: signupErr } = await client().auth.signUp({
        email: signupEmail,
        password: signupPassword,
        options: {
          data: { full_name: fullName, role_status: 'pending_admin_approval' },
          emailRedirectTo: `${safeSiteUrl}/admin.html`
        }
      });
      if (signupErr) {
        return res.status(400).json({ success: false, error: signupErr.message || 'Unable to register account.' });
      }
      void recordSecurityEvent({
        category: 'admin_account_event',
        severity: 'medium',
        summary: 'New invited account registered (pending email verification and manual admin approval).',
        metadata: { ip },
        notifyOwner: true
      });
      return res.status(200).json({
        success: true,
        requiresEmailVerification: true,
        message: 'Account created successfully. Please check your email to verify ownership, then sign in.'
      });
    } catch (err) {
      console.error('[v0] Admin signup failed:', err.message);
      return res.status(500).json({ success: false, error: 'Registration service is temporarily unavailable.' });
    }
  }

  const rateCheck = checkRateLimit(`${ip}:admin-login`, 8, 300000);
  if (!rateCheck.allowed) {
    recordFailedLogin(ip, 'Rate limit exceeded');
    return res.status(429).json({ success: false, error: 'Too many sign-in attempts. Please wait before trying again.' });
  }

  const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const totpCode = typeof req.body?.totpCode === 'string' ? req.body.totpCode.trim() : '';
  const recoveryCode = typeof req.body?.recoveryCode === 'string' ? req.body.recoveryCode.trim() : '';
  if (!email || !password) return res.status(400).json({ success: false, error: 'Email and password are required.' });

  try {
    const authClient = client();
    const { data, error } = await authClient.auth.signInWithPassword({ email, password });
    if (error || !data.session || data.user?.app_metadata?.role !== 'admin') {
      recordFailedLogin(ip, 'Invalid email/password or non-admin role');
      return res.status(401).json({ success: false, error: 'Invalid administrator credentials.' });
    }

    const totpSecret = String(process.env.ADMIN_TOTP_SECRET || '').trim();
    const recoveryHashes = String(process.env.ADMIN_RECOVERY_CODES_HASH || '').trim();
    let usedRecoveryCode = false;
    if (totpSecret) {
      if (!totpCode && !recoveryCode) {
        return res.status(200).json({
          success: false,
          requires2FA: true,
          message: 'Enter your 6-digit 2FA or recovery code to complete sign-in.'
        });
      }
      const totpValid = totpCode ? verifyTotpCode(totpSecret, totpCode) : false;
      const recoveryValid = !totpValid && recoveryCode ? verifyAndConsumeRecoveryCode(recoveryCode, recoveryHashes) : false;
      if (!totpValid && !recoveryValid) {
        recordFailedLogin(ip, 'Invalid 2FA/recovery code');
        return res.status(401).json({
          success: false,
          requires2FA: true,
          error: 'Invalid 2FA or recovery code.'
        });
      }
      usedRecoveryCode = recoveryValid;
    }

    failedLoginTracker.delete(ip);
    const nowSec = Math.floor(Date.now() / 1000);
    const expiresAt = data.session.expires_at || nowSec + 3600;
    const slidingExpiresAt = nowSec + SLIDING_IDLE_SECONDS;
    const mfaToken = totpSecret ? createMfaProofToken(data.user.id, slidingExpiresAt) : null;
    if (data.session.refresh_token) {
      const cookieVal = createAdminSessionCookieValue({
        uid: data.user.id,
        rt: data.session.refresh_token,
        mfa: mfaToken || '',
        iat: nowSec,
        exp: slidingExpiresAt
      });
      res.setHeader('Set-Cookie', buildAdminSessionCookieHeader(cookieVal, req, SLIDING_IDLE_SECONDS));
    }
    activeAdminSessions.set(data.user.id, {
      email: data.user.email,
      expiresAt: slidingExpiresAt,
      signedInAt: new Date().toISOString(),
      lastActivityAt: new Date().toISOString(),
      twoFactorVerified: Boolean(totpSecret)
    });

    void recordSecurityEvent({
      category: 'admin_account_event',
      severity: usedRecoveryCode ? 'medium' : 'low',
      summary: usedRecoveryCode
        ? 'Administrator signed in using a single-use recovery code. Rotate recovery codes soon.'
        : 'Administrator signed in successfully.',
      metadata: { ip, twoFactor: Boolean(totpSecret), usedRecoveryCode },
      notifyOwner: usedRecoveryCode
    });

    return res.status(200).json({
      success: true,
      accessToken: data.session.access_token,
      mfaToken,
      expiresAt,
      slidingExpiresAt,
      usedRecoveryCode,
      user: { email: data.user.email }
    });
  } catch (error) {
    console.error('[v0] Admin auth failed:', error.message);
    return res.status(500).json({ success: false, error: 'Administrator authentication is temporarily unavailable.' });
  }
};

module.exports.authenticate = authenticate;
module.exports.getAdminAuthStats = getAdminAuthStats;
