// Resend Webhook Handler (Svix signature verification + idempotent delivery-state updates)
const crypto = require('crypto');
const { readRequestBody, redactSecrets } = require('../security');
const { processResendWebhookEvent } = require('../contact-submission');
const supabaseServer = require('../supabase-server');

const WEBHOOK_TOLERANCE_SECONDS = 300;
const PROCESSED_EVENT_TTL_MS = 15 * 60 * 1000;
const MAX_PROCESSED_EVENTS = 2000;
const processedWebhookEvents = new Map();

function pruneProcessedEvents(nowMs) {
  for (const [eventId, timestamp] of processedWebhookEvents.entries()) {
    if (nowMs - timestamp > PROCESSED_EVENT_TTL_MS) {
      processedWebhookEvents.delete(eventId);
    }
  }
  while (processedWebhookEvents.size > MAX_PROCESSED_EVENTS) {
    const oldestKey = processedWebhookEvents.keys().next().value;
    if (!oldestKey) break;
    processedWebhookEvents.delete(oldestKey);
  }
}

function getHeader(headers, name) {
  if (!headers || typeof headers !== 'object') return '';
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) {
      return Array.isArray(value) ? String(value[0] || '') : String(value || '');
    }
  }
  return '';
}

function decodeWebhookSecret(secret) {
  const trimmed = String(secret || '').trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('whsec_')) {
    return Buffer.from(trimmed.slice(6), 'base64');
  }
  return Buffer.from(trimmed, 'utf8');
}

function verifyResendWebhookSignature({ rawBody, headers, secret, nowSeconds = Math.floor(Date.now() / 1000) }) {
  const key = decodeWebhookSecret(secret);
  if (!key || key.length === 0) {
    return { valid: false, statusCode: 503, error: 'Webhook secret is not configured.' };
  }

  const svixId = getHeader(headers, 'svix-id') || getHeader(headers, 'webhook-id');
  const svixTimestamp = getHeader(headers, 'svix-timestamp') || getHeader(headers, 'webhook-timestamp');
  const svixSignature = getHeader(headers, 'svix-signature') || getHeader(headers, 'webhook-signature');

  if (!svixId || !svixTimestamp || !svixSignature) {
    return { valid: false, statusCode: 401, error: 'Missing webhook signature headers.' };
  }

  const parsedTimestamp = Number(svixTimestamp);
  if (!Number.isFinite(parsedTimestamp) || Math.abs(nowSeconds - parsedTimestamp) > WEBHOOK_TOLERANCE_SECONDS) {
    return { valid: false, statusCode: 401, error: 'Webhook timestamp is invalid or outside the allowed tolerance window.' };
  }

  const signedContent = `${svixId}.${svixTimestamp}.${rawBody}`;
  const expectedSig = crypto.createHmac('sha256', key).update(signedContent, 'utf8').digest('base64');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');

  const signatures = svixSignature.split(/\s+/).filter(Boolean);
  for (const entry of signatures) {
    const [version, signatureValue] = entry.split(',');
    if (version !== 'v1' || !signatureValue) continue;
    const candidateBuf = Buffer.from(signatureValue, 'utf8');
    if (candidateBuf.length === expectedBuf.length && crypto.timingSafeEqual(candidateBuf, expectedBuf)) {
      return { valid: true, svixId, svixTimestamp: parsedTimestamp };
    }
  }

  return { valid: false, statusCode: 401, error: 'Invalid webhook signature.' };
}

async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ received: false, error: 'Method not allowed. Only POST is accepted.' });
  }

  const webhookSecret = String(process.env.RESEND_WEBHOOK_SECRET || '').trim();
  if (!webhookSecret) {
    return res.status(503).json({ received: false, error: 'Resend webhook verification secret is not configured.' });
  }

  let rawBody = typeof req.rawBody === 'string' ? req.rawBody : '';
  if (!rawBody) {
    if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      rawBody = JSON.stringify(req.body);
    } else if (Buffer.isBuffer(req.body)) {
      rawBody = req.body.toString('utf8');
    } else {
      try {
        rawBody = await readRequestBody(req, 256 * 1024);
      } catch (err) {
        if (err.code === 'BODY_TOO_LARGE') {
          return res.status(413).json({ received: false, error: 'Webhook payload too large.' });
        }
        return res.status(400).json({ received: false, error: 'Invalid webhook request body.' });
      }
    }
  }

  const verification = verifyResendWebhookSignature({
    rawBody,
    headers: req.headers,
    secret: webhookSecret
  });
  if (!verification.valid) {
    return res.status(verification.statusCode || 401).json({ received: false, error: verification.error });
  }

  const nowMs = Date.now();
  pruneProcessedEvents(nowMs);
  if (processedWebhookEvents.has(verification.svixId)) {
    return res.status(200).json({ received: true, duplicate: true });
  }

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return res.status(400).json({ received: false, error: 'Malformed JSON payload.' });
  }

  try {
    let claimedInDb = false;
    if (typeof supabaseServer.claimProcessedWebhookEvent === 'function') {
      try {
        const claim = await supabaseServer.claimProcessedWebhookEvent({
          svixId: verification.svixId,
          eventType: event?.type,
          providerId: event?.data?.email_id || event?.data?.id || null
        });
        if (claim?.duplicate) {
          processedWebhookEvents.set(verification.svixId, nowMs);
          return res.status(200).json({ received: true, duplicate: true });
        }
        claimedInDb = Boolean(claim?.claimed);
      } catch (dbClaimErr) {
        console.warn('[v0] Persistent webhook deduplication unavailable, using memory cache:', redactSecrets(dbClaimErr.message || ''));
      }
    }

    try {
      const result = await processResendWebhookEvent(event);
      processedWebhookEvents.set(verification.svixId, nowMs);
      return res.status(200).json({
        received: true,
        handled: Boolean(result.handled),
        duplicate: Boolean(result.duplicate),
        status: result.status || null,
        failoverTriggered: Boolean(result.failoverResult?.triggered)
      });
    } catch (processErr) {
      processedWebhookEvents.delete(verification.svixId);
      if (claimedInDb && typeof supabaseServer.releaseProcessedWebhookEvent === 'function') {
        await supabaseServer.releaseProcessedWebhookEvent(verification.svixId).catch(() => {});
      }
      throw processErr;
    }
  } catch (err) {
    console.error('[v0] Resend webhook processing failed:', redactSecrets(err.message || 'Unknown error'));
    return res.status(500).json({ received: false, error: 'Could not process webhook event.' });
  }
}

module.exports = handler;
module.exports.verifyResendWebhookSignature = verifyResendWebhookSignature;
module.exports.resetProcessedWebhookEvents = () => processedWebhookEvents.clear();
