// Hasnain Digital Marketer - Production Express Server
const dotenv = require('dotenv');
const localEnvPath = require('path').join(process.cwd(), '.env.development.local');
const shouldLoadLocalEnv = !process.env.VERCEL && process.env.NODE_ENV !== 'production';
const envPath = shouldLoadLocalEnv && require('fs').existsSync(localEnvPath) ? localEnvPath : '.env';
const envLoad = dotenv.config({ path: envPath });

if (envLoad.error && envLoad.error.code !== 'ENOENT') {
  console.warn('[v0] Environment file load warning:', envLoad.error.message);
}

const hasSupabaseUrl = Boolean(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL);
const hasSupabaseServiceKey = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY);
console.info(`[v0] Supabase server credentials: url=${hasSupabaseUrl ? 'configured' : 'missing'}, serviceKey=${hasSupabaseServiceKey ? 'configured' : 'missing'}`);

const express = require('express');
const fs = require('fs');
const path = require('path');
const cors = require('cors');

const {
  getClientIp,
  checkRateLimit
} = require('./lib/security');
const { handleChatInteraction } = require('./lib/ai');
const contactHandler = require('./lib/api/contact');
const contactRetryHandler = require('./lib/api/contact-retry');
const resendWebhookHandler = require('./lib/api/resend-webhook');
const healthHandler = require('./lib/api/health');
const adminSecurityHandler = require('./lib/api/admin-security');
const {
  handleClients: adminClientsHandler,
  handleProjects: adminProjectsHandler,
  handleSchedules: adminSchedulesHandler,
  handleSettings: adminSettingsHandler,
  handlePublicAvailability: publicAvailabilityHandler,
  handleAdminEmailRetry: adminEmailRetryHandler
} = require('./lib/api/admin-crm');
const analyticsHandler = require('./api/analytics');
const adminAuthHandler = require('./api/admin-auth');
const adminInquiriesHandler = require('./api/admin-inquiries');
const adminAnalyticsHandler = require('./api/admin-analytics');
const adminProcessHandler = require('./api/admin-process-inquiry');
const adminAttachmentHandler = require('./api/admin-attachment');
const newsletterHandler = require('./api/newsletter');
const newsletterConfirmHandler = require('./api/newsletter-confirm');
const newsletterUnsubscribeHandler = require('./api/newsletter-unsubscribe');
const adminNewsletterHandler = require('./api/admin-newsletter');
const adminChatHandler = require('./api/admin-chat');
const { ADMIN_SESSION_COOKIE, parseCookies, verifyAdminSessionCookieValue } = require('./lib/security-monitor');

const HXSN_DASHBOARD_SECTIONS = new Set([
  'analytics', 'enquiries', 'clients', 'projects', 'services',
  'newsletter', 'assistant', 'schedule', 'email', 'security',
  'history', 'activity', 'settings', 'profile'
]);

function sanitizeAdminNext(raw) {
  if (typeof raw !== 'string') return '/hxsn-dashboard';
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.startsWith('/hxsn-dashboard')) return '/hxsn-dashboard';
  if (trimmed.startsWith('//') || trimmed.includes('\\') || /[\r\n]/.test(trimmed)) return '/hxsn-dashboard';
  const [pathname] = trimmed.split(/[?#]/);
  const clean = pathname.replace(/\/+$/, '');
  if (clean === '/hxsn-dashboard') return '/hxsn-dashboard';
  const seg = clean.startsWith('/hxsn-dashboard/') ? clean.slice('/hxsn-dashboard/'.length).split('/')[0] : '';
  return HXSN_DASHBOARD_SECTIONS.has(seg) ? `/hxsn-dashboard/${seg}` : '/hxsn-dashboard';
}

function hasValidAdminCookie(req) {
  const cookies = parseCookies(req.headers.cookie || '');
  const raw = cookies[ADMIN_SESSION_COOKIE];
  if (!raw) return false;
  return Boolean(verifyAdminSessionCookieValue(raw));
}

function isPrivateAdminPath(p) {
  const lower = (p || '').toLowerCase();
  return (
    lower === '/hxsn-login' ||
    lower === '/hxsn-login.html' ||
    lower === '/hxsn-dashboard' ||
    lower.startsWith('/hxsn-dashboard/') ||
    lower === '/hxsn-dashboard.html' ||
    lower === '/admin' ||
    lower === '/admin.html' ||
    lower.startsWith('/admin/') ||
    lower === '/login' ||
    lower === '/login.html' ||
    lower === '/reset-password.html'
  );
}
const knowledge = require('./lib/knowledge.json');

const app = express();
const PORT = process.env.PORT || 3000;
const allowedOrigins = new Set([
  'https://hxsndigital-tech.vercel.app',
  'https://hasnaindigital-portfolio.vercel.app',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  ...(process.env.ALLOWED_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean)
]);
app.set('trust proxy', process.env.NODE_ENV === 'production' ? 1 : false);

// Permanently redirect legacy Vercel domain requests to the canonical branded domain
app.use((req, res, next) => {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
  if (host === 'hasnaindigital-portfolio.vercel.app' && (req.method === 'GET' || req.method === 'HEAD') && !req.path.startsWith('/api/')) {
    return res.redirect(301, `https://hxsndigital-tech.vercel.app${req.originalUrl || '/'}`);
  }
  return next();
});

// CORS is an origin allowlist, not authentication.
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin)) return callback(null, true);
    return callback(null, false);
  },
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  optionsSuccessStatus: 204
}));

// Body parsers with sensible size limits (preserve rawBody for webhook signature verification)
app.use(express.json({
  limit: '5mb',
  verify: (req, _res, buf) => {
    req.rawBody = buf.toString('utf8');
  }
}));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));

// Lightweight security headers
const CSP_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://www.gstatic.com https://cdnjs.cloudflare.com https://*.firebaseio.com https://*.googleapis.com",
  "script-src-attr 'none'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: https:",
  "connect-src 'self' https://*.supabase.co https://*.googleapis.com https://*.firebaseio.com https://*.cloudfunctions.net",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  'upgrade-insecure-requests'
].join('; ');

app.use((req, res, next) => {
  res.setHeader('Content-Security-Policy', CSP_POLICY);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (process.env.NODE_ENV === 'production') res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  if (isPrivateAdminPath(req.path)) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Cache-Control', 'no-store');
  }
  if (req.path.startsWith('/api/admin')) res.setHeader('Cache-Control', 'no-store');
  next();
});

// Protect sensitive server files and hidden files
app.use((req, res, next) => {
  const reqPath = req.path.toLowerCase();
  if (
    reqPath.startsWith('/.') ||
    reqPath.startsWith('/lib') ||
    reqPath.startsWith('/test') ||
    reqPath.startsWith('/scripts') ||
    reqPath.startsWith('/supabase') ||
    reqPath.startsWith('/node_modules') ||
    reqPath.endsWith('.env') ||
    reqPath.endsWith('.json') ||
    reqPath.endsWith('.lock') ||
    reqPath.endsWith('.md') ||
    reqPath.endsWith('.sql') ||
    ((reqPath.endsWith('.js') && reqPath !== '/script.js' && reqPath !== '/analytics-client.js' && reqPath !== '/admin.js' && reqPath !== '/optical-contact-glass.js' && reqPath !== '/content-protection.js') || (reqPath.endsWith('.mjs') && reqPath !== '/firebase-client.mjs'))
  ) {
    if (reqPath.startsWith('/api/')) return next();
    return res.status(404).end();
  }
  next();
});

// Explicit static handlers for core assets to guarantee correct Content-Type on Serverless & Node runtimes
app.get('/style.css', (req, res) => {
  res.setHeader('Content-Type', 'text/css; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(path.join(__dirname, 'style.css'));
});

app.get('/script.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(path.join(__dirname, 'script.js'));
});

app.get('/optical-contact-glass.css', (req, res) => {
  res.setHeader('Content-Type', 'text/css; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(path.join(__dirname, 'optical-contact-glass.css'));
});

app.get('/optical-contact-glass.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(path.join(__dirname, 'optical-contact-glass.js'));
});

app.get('/content-protection.css', (req, res) => {
  res.setHeader('Content-Type', 'text/css; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(path.join(__dirname, 'content-protection.css'));
});

app.get('/content-protection.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(path.join(__dirname, 'content-protection.js'));
});

app.get('/firebase-client.mjs', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(path.join(__dirname, 'public', 'firebase-client.mjs'));
});

app.get('/analytics-client.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(path.join(__dirname, 'analytics-client.js'));
});

app.get('/admin.css', (req, res) => {
  res.setHeader('Content-Type', 'text/css; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.sendFile(path.join(__dirname, 'public', 'admin.css'));
});

app.get('/admin.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.sendFile(path.join(__dirname, 'public', 'admin.js'));
});

app.get('/hxn-admin-favicon.ico', (req, res) => {
  res.setHeader('Content-Type', 'image/x-icon');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(path.join(__dirname, 'public', 'hxn-admin-favicon.ico'));
});

app.get('/hxn-admin-favicon-32.png', (req, res) => {
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(path.join(__dirname, 'public', 'hxn-admin-favicon-32.png'));
});

app.get('/hxn-admin-apple-touch.png', (req, res) => {
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(path.join(__dirname, 'public', 'hxn-admin-apple-touch.png'));
});

app.get('/robots.txt', (req, res) => {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.sendFile(path.join(__dirname, 'robots.txt'));
});

app.get('/sitemap.xml', (req, res) => {
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.sendFile(path.join(__dirname, 'sitemap.xml'));
});

app.get(['/admin', '/admin.html', '/hxsn-dashboard.html'], (req, res) => {
  const safeNext = sanitizeAdminNext(req.query.next);
  const target = req.query.next ? `/hxsn-dashboard?next=${encodeURIComponent(safeNext)}` : '/hxsn-dashboard';
  return res.redirect(301, req.query.next ? safeNext : target);
});

app.get(/^\/admin\/([^/]+)\/?$/, (req, res) => {
  const seg = (req.params[0] || '').toLowerCase();
  const dest = HXSN_DASHBOARD_SECTIONS.has(seg) ? `/hxsn-dashboard/${seg}` : '/hxsn-dashboard';
  return res.redirect(301, dest);
});

app.get(['/login', '/login.html', '/hxsn-login.html'], (req, res) => {
  const qs = req.query.next ? `?next=${encodeURIComponent(sanitizeAdminNext(req.query.next))}` : '';
  return res.redirect(301, `/hxsn-login${qs}`);
});

app.get('/hxsn-login', (req, res) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  if (hasValidAdminCookie(req)) {
    return res.redirect(302, sanitizeAdminNext(req.query.next));
  }
  return res.sendFile(path.join(__dirname, 'admin.html'));
});

app.get(['/hxsn-dashboard', /^\/hxsn-dashboard(?:\/([^/]+))?\/?$/], (req, res) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  const seg = (req.params[0] || '').toLowerCase();
  if (seg && !HXSN_DASHBOARD_SECTIONS.has(seg)) {
    return res.redirect(302, '/hxsn-dashboard');
  }
  if (!hasValidAdminCookie(req)) {
    const safeNext = sanitizeAdminNext(req.originalUrl || req.path);
    const qs = safeNext && safeNext !== '/hxsn-dashboard' ? `?next=${encodeURIComponent(safeNext)}` : '';
    return res.redirect(302, `/hxsn-login${qs}`);
  }
  return res.sendFile(path.join(__dirname, 'admin.html'));
});

const canonicalRedirects = new Map([
  ['/index.html', '/'],
  ['/seo-services/index.html', '/seo-services/'],
  ['/web-development/index.html', '/web-development/'],
  ['/digital-marketing/index.html', '/digital-marketing/'],
  ['/python-development/index.html', '/python-development/'],
  ['/ui-ux-design/index.html', '/ui-ux-design/'],
  ['/ai-video-animation/index.html', '/ai-video-animation/'],
  ['/ugc-video-ads/index.html', '/ugc-video-ads/']
]);
app.get([...canonicalRedirects.keys()], (req, res) => {
  res.redirect(301, canonicalRedirects.get(req.path));
});

app.get('/404.html', (req, res) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.status(404).sendFile(path.join(__dirname, '404.html'));
});

// Serve images directory statically
app.use('/images', express.static(path.join(__dirname, 'images'), {
  maxAge: '1y',
  immutable: true,
  etag: true
}));

app.use('/fonts', express.static(path.join(__dirname, 'fonts'), {
  maxAge: '1y',
  immutable: true,
  etag: true
}));

// Serve other static assets with cache headers (HTML always revalidates so CDN never serves stale pages)
app.use(express.static(__dirname, {
  maxAge: process.env.NODE_ENV === 'production' ? '1d' : 0,
  etag: true,
  dotfiles: 'ignore',
  index: 'index.html',
  setHeaders(res, filePath) {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    } else if (filePath.endsWith('.webmanifest')) {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    }
  }
}));

// ==============================================================================
// 1. Health & Status Endpoint
// ==============================================================================
app.post('/api/analytics', analyticsHandler);
app.post('/api/admin-auth', adminAuthHandler);
app.get('/api/admin-inquiries', adminInquiriesHandler);
app.patch('/api/admin-inquiries', adminInquiriesHandler);
app.delete('/api/admin-inquiries', adminInquiriesHandler);
app.get('/api/admin-analytics', adminAnalyticsHandler);
app.post('/api/admin-process-inquiry', adminProcessHandler);
app.get('/api/admin-attachment', adminAttachmentHandler);
app.post('/api/newsletter', newsletterHandler);
app.get('/api/newsletter/confirm', newsletterConfirmHandler);
app.get('/api/newsletter/unsubscribe', newsletterUnsubscribeHandler);
app.get('/api/admin-newsletter', adminNewsletterHandler);
app.post('/api/admin-chat', adminChatHandler);
app.get('/api/admin-security', adminSecurityHandler);
app.all('/api/admin-clients', adminClientsHandler);
app.all('/api/admin-projects', adminProjectsHandler);
app.all('/api/admin-schedules', adminSchedulesHandler);
app.all('/api/admin-settings', adminSettingsHandler);
app.post('/api/admin-email-retry', adminEmailRetryHandler);
app.get('/api/availability', publicAvailabilityHandler);
app.get('/api/health', healthHandler);

// Firebase Client Configuration Endpoint
app.get('/api/firebase-config', (req, res) => {
  try {
    const configPath = path.join(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
      return res.status(200).json({
        configured: true,
        projectId: config.projectId,
        appId: config.appId,
        apiKey: config.apiKey,
        authDomain: config.authDomain,
        firestoreDatabaseId: config.firestoreDatabaseId,
        storageBucket: config.storageBucket,
        messagingSenderId: config.messagingSenderId
      });
    }
  } catch (err) {
    console.error('Error reading firebase-applet-config.json:', err.message);
  }
  return res.status(200).json({ configured: false });
});

// ==============================================================================
// 2. Real Contact Form Submission & Idempotent Delivery Retry Endpoints
// ==============================================================================
app.post('/api/contact', contactHandler);
app.post('/api/contact/retry', contactRetryHandler);
app.post('/api/resend-webhook', resendWebhookHandler);

// HXSN Assistant - AI Chat Endpoint
app.post('/api/chat', async (req, res) => {
  const ip = getClientIp(req);
  const rateCheck = checkRateLimit(`${ip}:chat`, Number(process.env.RATE_LIMIT_CHAT || 25), 60000);
  const dailyUserCheck = checkRateLimit(`${ip}:chat_daily`, Number(process.env.RATE_LIMIT_CHAT_DAILY || 150), 86_400_000);
  const dailyGlobalCheck = checkRateLimit('global:chat_daily', Number(process.env.AI_DAILY_MAX_REQUESTS || 2000), 86_400_000);
  if (!rateCheck.allowed || !dailyUserCheck.allowed || !dailyGlobalCheck.allowed) {
    return res.status(429).json({
      success: false,
      error: !rateCheck.allowed
        ? 'You have sent messages too quickly. Please wait a few seconds before trying again.'
        : 'Daily AI assistant usage limit reached. Please use the Contact Form or try again later.'
    });
  }
  const { sessionId, message, history } = req.body || {};
  if (!message || typeof message !== 'string' || message.length > 2000 || !message.trim()) return res.status(400).json({ success: false, error: 'Please provide a message.' });
  if (sessionId !== undefined && (typeof sessionId !== 'string' || sessionId.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(sessionId))) return res.status(400).json({ success: false, error: 'Invalid session.' });
  if (history !== undefined && (!Array.isArray(history) || history.length > 20 || history.some(item => !item || typeof item.role !== 'string' || typeof item.content !== 'string' || item.content.length > 2000))) return res.status(400).json({ success: false, error: 'Chat history is invalid or too large.' });
  try {
    const result = await handleChatInteraction({
      sessionId: sessionId || ip,
      message: message.trim(),
      history: history || [],
      allowFallback: true
    });
    return res.status(200).json({ success: true, reply: result.reply, groundingSources: result.groundingSources || [], leadStatus: result.leadStatus, handoffAvailable: result.handoffAvailable });
  } catch (err) {
    console.error('[v0] Chat error:', err.message, err.cause?.message || '');
    const isProviderUnavailable = err.code === 'AI_PROVIDER_UNAVAILABLE';
    return res.status(isProviderUnavailable ? 503 : 500).json({
      success: false,
      error: isProviderUnavailable
        ? err.message
        : "Hasnain's Assistant encountered a temporary processing issue. Please feel free to ask again or reach out directly."
    });
  }
});

app.use((req, res) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ success: false, error: 'API endpoint not found.' });
  }
  return res.status(404).sendFile(path.join(__dirname, '404.html'));
});

// Vercel invokes the Express app as a serverless handler. Keep the listener for local development only.
if (!process.env.VERCEL) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`=================================================================`);
    console.log(` Hasnain Digital Marketer - Full-Stack Portfolio Running`);
    console.log(` URL: http://localhost:${PORT}`);
    console.log(` Mode: ${process.env.NODE_ENV || 'development'}`);
    console.log(` Contact Delivery: ${(process.env.RESEND_API_KEY || process.env.API_key) ? 'Resend' : process.env.SMTP_HOST ? 'SMTP' : 'Unconfigured'}`);
    console.log(' AI Assistant: Vercel AI Gateway with portfolio-aware fallback');
    console.log(`=================================================================`);
  });
}

module.exports = app;
