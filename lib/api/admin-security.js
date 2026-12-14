// Private Admin Security Dashboard Endpoint (Protected by Supabase Admin Auth + Optional 2FA MFA)
const fs = require('fs');
const path = require('path');
const { authenticate, getAdminAuthStats } = require('../../api/admin-auth');
const { getRecentSecurityEvents, getAlertHistory, formatPktTimestamp } = require('../security-monitor');
const { getDashboardResetAt } = require('../dashboard-reset');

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
    const resetAt = await getDashboardResetAt(auth.admin);
    const resetMs = resetAt ? Date.parse(resetAt) : NaN;
    const isHistory = req.query?.history === '1';
    const deliveryHealth = { total: 0, delivered: 0, accepted: 0, pending: 0, failed: 0, bounced: 0, complained: 0, skipped: 0, backupFailoverUsed: 0 };
    let recentDeliveries = [];
    try {
      let q = auth.admin
        .from('notification_deliveries')
        .select('delivery_type, status, delivered_at, updated_at')
        .order('updated_at', { ascending: false })
        .limit(200);
      if (resetAt && !isHistory && typeof q.gte === 'function') {
        q = q.gte('updated_at', resetAt);
      }
      const { data } = await q;
      for (const row of data || []) {
        deliveryHealth.total += 1;
        if (row.delivery_type === 'owner_backup_failover') deliveryHealth.backupFailoverUsed += 1;
        const s = String(row.status || '').toLowerCase();
        if (Object.prototype.hasOwnProperty.call(deliveryHealth, s)) {
          deliveryHealth[s] += 1;
        }
      }
      recentDeliveries = (data || []).slice(0, 15).map((r) => ({
        deliveryType: r.delivery_type,
        status: r.status,
        deliveredAt: r.delivered_at,
        updatedAt: r.updated_at
      }));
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
      emailProviders: {
        resendConfigured: Boolean(String(process.env.RESEND_API_KEY || process.env.API_key || '').trim()),
        smtpConfigured: Boolean(String(process.env.SMTP_HOST || '').trim() && String(process.env.SMTP_USER || '').trim() && String(process.env.SMTP_PASS || '').trim()),
        webhookConfigured: Boolean(String(process.env.RESEND_WEBHOOK_SECRET || '').trim())
      },
      recentDeliveries,
      lastBackup,
      securityEvents: getRecentSecurityEvents().filter((ev) => {
        if (!Number.isFinite(resetMs) || isHistory) return true;
        const ts = ev?.timestamp ? Date.parse(ev.timestamp) : NaN;
        return !Number.isFinite(ts) || ts >= resetMs;
      }).slice(-25).reverse(),
      alertHistory: getAlertHistory().slice(-25).reverse()
    });
  } catch (error) {
    console.error('[v0] Admin security summary failed:', error.message);
    return res.status(500).json({ success: false, error: 'Unable to load security overview.' });
  }
};
