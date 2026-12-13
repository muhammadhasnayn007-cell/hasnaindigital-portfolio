// Private Admin Security Dashboard Endpoint (Protected by Supabase Admin Auth + Optional 2FA MFA)
const fs = require('fs');
const path = require('path');
const { authenticate, getAdminAuthStats } = require('../../api/admin-auth');
const { getRecentSecurityEvents, getAlertHistory, formatPktTimestamp } = require('../security-monitor');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, error: 'Method not allowed.' });
  }

  try {
    const auth = await authenticate(req);
    if (!auth) {
      return res.status(401).json({ success: false, error: 'Administrator authentication required.' });
    }

    const authStats = typeof getAdminAuthStats === 'function' ? getAdminAuthStats() : {
      failedLoginCount: 0,
      activeSessions: [],
      twoFactorEnabled: false,
      recoveryCodesConfigured: false
    };

    // Email delivery health summary from notification_deliveries
    const deliveryHealth = { delivered: 0, accepted: 0, pending: 0, failed: 0, bounced: 0, complained: 0, skipped: 0 };
    try {
      const { data } = await auth.admin
        .from('notification_deliveries')
        .select('status')
        .order('updated_at', { ascending: false })
        .limit(200);
      for (const row of data || []) {
        const s = String(row.status || '').toLowerCase();
        if (Object.prototype.hasOwnProperty.call(deliveryHealth, s)) {
          deliveryHealth[s] += 1;
        }
      }
    } catch {}

    // Last successful backup status (non-secret metadata)
    let lastBackup = { status: 'Not yet recorded on this instance' };
    try {
      const statusPath = path.join(process.cwd(), '.backups', 'backup-status.json');
      if (fs.existsSync(statusPath)) {
        lastBackup = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
      }
    } catch {}

    return res.status(200).json({
      success: true,
      generatedAtPkt: formatPktTimestamp(),
      twoFactor: {
        enabled: authStats.twoFactorEnabled,
        recoveryCodesConfigured: authStats.recoveryCodesConfigured
      },
      authStats: {
        failedLoginCount: authStats.failedLoginCount,
        activeSessionCount: authStats.activeSessions.length,
        activeSessions: authStats.activeSessions.map((s) => ({
          email: s.email,
          signedInAt: s.signedInAt,
          expiresAt: s.expiresAt,
          twoFactorVerified: s.twoFactorVerified
        }))
      },
      rateLimitStats: {
        contactPerMinute: Number(process.env.RATE_LIMIT_CONTACT || 5),
        chatPerMinute: Number(process.env.RATE_LIMIT_CHAT || 25),
        chatDailyPerUser: Number(process.env.RATE_LIMIT_CHAT_DAILY || 150),
        aiDailyGlobalMax: Number(process.env.AI_DAILY_MAX_REQUESTS || 2000),
        outboundEmailsPerHour: Number(process.env.MAX_OUTBOUND_EMAILS_PER_HOUR || 100),
        adminLoginPer5Min: 8
      },
      emailDeliveryHealth: deliveryHealth,
      lastBackup,
      securityEvents: getRecentSecurityEvents().slice(-25).reverse(),
      alertHistory: getAlertHistory().slice(-25).reverse()
    });
  } catch (error) {
    console.error('[v0] Admin security summary failed:', error.message);
    return res.status(500).json({ success: false, error: 'Unable to load security overview.' });
  }
};
