// Delivery Notice, Retry Idempotency, and Duplicate Prevention Tests
const assert = require('node:assert/strict');
const mailer = require('../lib/mailer');
const supabaseServer = require('../lib/supabase-server');
const security = require('../lib/security');
const contactHandler = require('../lib/api/contact');
const contactRetryHandler = require('../lib/api/contact-retry');

function createMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) { this.headers[k] = v; return this; },
    status(code) { this.statusCode = code; return this; },
    json(data) { this.body = data; return this; },
    end() { return this; }
  };
}

const VALID_PAYLOAD = {
  name: 'Sara Ahmed',
  email: 'sara@example.com',
  subject: 'Full SEO & Web Strategy',
  service: 'Search Engine Optimization (SEO)',
  message: 'Looking for a complete technical SEO audit and responsive landing page rebuild.',
  budget: '$500–$1,000',
  timeline: 'Within a Month',
  contactMethod: 'Email',
  privacyConsent: true
};

async function run() {
  console.log('=== RUNNING CONTACT DELIVERY & RETRY TEST SUITE ===\n');

  const inquiries = new Map();
  const deliveries = new Map();
  let sendAttempts = 0;
  let mailMode = 'fail';
  let forceLockBusy = false;
  let seq = 1;

  security.checkRateLimit = () => ({ allowed: true, remaining: 10 });
  security.getClientIp = () => '10.0.0.42';

  supabaseServer.createProjectInquiry = async (input) => {
    const key = supabaseServer.buildSubmissionKey(input);
    for (const existing of inquiries.values()) {
      if (existing.submission_key === key) return { ...existing, isNew: false };
    }
    const id = `11111111-1111-4111-8111-00000000000${seq++}`;
    const record = {
      id,
      reference_id: `INQ-TEST${seq}`,
      submission_key: key,
      created_at: new Date().toISOString(),
      ...input
    };
    inquiries.set(id, record);
    return { ...record, isNew: true };
  };

  supabaseServer.getProjectInquiryById = async (id) => inquiries.get(id) || null;

  supabaseServer.createNotificationDelivery = async (inquiryId, deliveryType = 'contact_email') => {
    for (const d of deliveries.values()) {
      if (d.inquiry_id === inquiryId && d.delivery_type === deliveryType) return { ...d };
    }
    const id = `del-${inquiryId}-${deliveryType}`;
    const row = {
      id,
      inquiry_id: inquiryId,
      delivery_type: deliveryType,
      status: 'pending',
      attempt_count: 0,
      provider_id: null,
      last_error: null,
      delivered_at: null
    };
    deliveries.set(id, row);
    return { ...row };
  };

  supabaseServer.claimNotificationDelivery = async (id) => {
    if (forceLockBusy) return null;
    const row = deliveries.get(id);
    if (!row || !['pending', 'failed'].includes(row.status)) return null;
    row.status = 'sending';
    row.attempt_count += 1;
    row.last_error = null;
    return { ...row };
  };

  supabaseServer.updateNotificationDelivery = async (id, update) => {
    const row = deliveries.get(id);
    Object.assign(row, update);
    return { ...row };
  };

  mailer.sendContactFormEmail = async () => {
    sendAttempts += 1;
    if (mailMode === 'fail') {
      throw Object.assign(new Error('API key is invalid (Bearer re_test_secret_12345)'), {
        code: 'EMAIL_AUTH_ERROR',
        statusCode: 401
      });
    }
    return { provider: 'resend', id: `msg_${sendAttempts}` };
  };

  // 1. Secret redaction check
  const redacted = security.redactSecrets('Authorization Bearer re_abc123_XYZ failed');
  assert.ok(!redacted.includes('re_abc123_XYZ'), 'Secrets must never appear in persisted error text');
  console.log('✓ [PASS] Error redaction strips API keys and bearer tokens');

  // 2. Initial submission fails email -> enquiry STILL saved, status is failed, no fake success
  const failRes = createMockRes();
  await contactHandler({ method: 'POST', headers: {}, body: { ...VALID_PAYLOAD } }, failRes);
  assert.strictEqual(failRes.statusCode, 502);
  assert.strictEqual(failRes.body.success, false);
  assert.strictEqual(failRes.body.inquirySaved, true);
  assert.strictEqual(failRes.body.emailSent, false);
  assert.strictEqual(failRes.body.deliveryStatus, 'failed');
  assert.ok(failRes.body.inquiryId && failRes.body.referenceId && failRes.body.retryToken);
  assert.strictEqual(inquiries.size, 1, 'Inquiry must remain saved in database on email failure');
  const savedDelivery = [...deliveries.values()][0];
  assert.strictEqual(savedDelivery.status, 'failed');
  assert.ok(!savedDelivery.last_error.includes('re_test_secret_12345'), 'Stored error must be redacted');
  console.log('✓ [PASS] Email failure keeps enquiry saved and returns failed status (no fake success)');

  // 3. Tampered retry token rejected cleanly with 403
  const badTokenRes = createMockRes();
  await contactRetryHandler({
    method: 'POST',
    headers: {},
    body: {
      inquiryId: failRes.body.inquiryId,
      referenceId: failRes.body.referenceId,
      retryToken: '0'.repeat(64)
    }
  }, badTokenRes);
  assert.strictEqual(badTokenRes.statusCode, 403);
  assert.strictEqual(sendAttempts, 1, 'Invalid retry token must not attempt email send');
  console.log('✓ [PASS] Invalid retry token rejected with 403 without sending');

  // 4. Busy lock returns pending (202) and blocks concurrent duplicate email
  forceLockBusy = true;
  const pendingRes = createMockRes();
  await contactRetryHandler({
    method: 'POST',
    headers: {},
    body: {
      inquiryId: failRes.body.inquiryId,
      referenceId: failRes.body.referenceId,
      retryToken: failRes.body.retryToken
    }
  }, pendingRes);
  assert.strictEqual(pendingRes.statusCode, 202);
  assert.strictEqual(pendingRes.body.success, false);
  assert.strictEqual(pendingRes.body.inquirySaved, true);
  assert.strictEqual(pendingRes.body.emailSent, false);
  assert.strictEqual(pendingRes.body.deliveryStatus, 'pending');
  assert.strictEqual(sendAttempts, 1, 'Concurrent in-flight delivery must not trigger duplicate send');
  console.log('✓ [PASS] In-flight claim lock returns pending (202) without duplicate send');

  // 5. Valid retry after provider recovers succeeds and marks delivered
  forceLockBusy = false;
  mailMode = 'succeed';
  const retrySuccessRes = createMockRes();
  await contactRetryHandler({
    method: 'POST',
    headers: {},
    body: {
      inquiryId: failRes.body.inquiryId,
      referenceId: failRes.body.referenceId,
      retryToken: failRes.body.retryToken
    }
  }, retrySuccessRes);
  assert.strictEqual(retrySuccessRes.statusCode, 200);
  assert.strictEqual(retrySuccessRes.body.success, true);
  assert.strictEqual(retrySuccessRes.body.inquirySaved, true);
  assert.strictEqual(retrySuccessRes.body.emailSent, true);
  assert.strictEqual(retrySuccessRes.body.providerAccepted, true);
  assert.strictEqual(retrySuccessRes.body.deliveryConfirmed, false);
  assert.strictEqual(retrySuccessRes.body.deliveryStatus, 'accepted');
  assert.strictEqual(sendAttempts, 2);
  assert.strictEqual(inquiries.size, 1, 'Retry must reuse saved inquiry without creating a duplicate row');
  console.log('✓ [PASS] Retry Email sends once and distinguishes provider acceptance from confirmed delivery');

  // 6. Repeated retry on already-delivered inquiry returns 200 without re-sending email
  const repeatRetryRes = createMockRes();
  await contactRetryHandler({
    method: 'POST',
    headers: {},
    body: {
      inquiryId: failRes.body.inquiryId,
      referenceId: failRes.body.referenceId,
      retryToken: failRes.body.retryToken
    }
  }, repeatRetryRes);
  assert.strictEqual(repeatRetryRes.statusCode, 200);
  assert.strictEqual(repeatRetryRes.body.alreadyDelivered, true);
  assert.strictEqual(sendAttempts, 2, 'Already delivered inquiry must never send duplicate email');
  console.log('✓ [PASS] Already-delivered inquiry blocks duplicate email sends');

  // 7. Re-submitting identical delivered payload via /api/contact is prevented
  const duplicateSubmitRes = createMockRes();
  await contactHandler({ method: 'POST', headers: {}, body: { ...VALID_PAYLOAD } }, duplicateSubmitRes);
  assert.strictEqual(duplicateSubmitRes.statusCode, 409);
  assert.strictEqual(duplicateSubmitRes.body.duplicatePrevented, true);
  assert.strictEqual(sendAttempts, 2);
  console.log('✓ [PASS] Duplicate contact submission rejected cleanly (409)');

  // 8. Webhook delivery & bounce events update delivery state accurately
  const { processResendWebhookEvent } = require('../lib/contact-submission');
  const canTransition = supabaseServer.canTransitionDeliveryStatus;
  assert.strictEqual(canTransition('delivered', 'pending'), false, 'Delayed event must not downgrade delivered');
  assert.strictEqual(canTransition('complained', 'delivered'), false, 'Delivered event must not overwrite complained');
  supabaseServer.updateNotificationDeliveryByProviderId = async (providerId, update) => {
    for (const [key, row] of deliveries.entries()) {
      if (row.provider_id === providerId) {
        if (update?.status && row.status === update.status) {
          return { ...row, duplicate: true };
        }
        if (update?.status && !canTransition(row.status, update.status)) {
          return { ...row, ignoredOutOfOrder: true };
        }
        const next = { ...row, ...update };
        deliveries.set(key, next);
        return next;
      }
    }
    return null;
  };
  const providerId = [...deliveries.values()][0].provider_id;
  const deliveredEvt = await processResendWebhookEvent({
    type: 'email.delivered',
    created_at: '2026-12-13T12:00:00Z',
    data: { email_id: providerId }
  });
  assert.strictEqual(deliveredEvt.handled, true);
  assert.strictEqual(deliveredEvt.status, 'delivered');
  const complainedEvt = await processResendWebhookEvent({
    type: 'email.complained',
    data: { email_id: providerId, reason: 'Marked as spam' }
  });
  assert.strictEqual(complainedEvt.handled, true);
  assert.strictEqual(complainedEvt.status, 'complained');
  const staleDeliveredEvt = await processResendWebhookEvent({
    type: 'email.delivered',
    created_at: '2026-12-13T11:59:00Z',
    data: { email_id: providerId }
  });
  assert.strictEqual(staleDeliveredEvt.handled, false);
  assert.strictEqual(staleDeliveredEvt.ignoredOutOfOrder, true);
  assert.strictEqual(staleDeliveredEvt.status, 'complained');
  // Test bounce transition from accepted
  const deliveryRow = [...deliveries.values()][0];
  deliveryRow.status = 'accepted';
  const bouncedEvt = await processResendWebhookEvent({
    type: 'email.bounced',
    data: { email_id: providerId, bounce: { message: 'Mailbox unavailable' } }
  });
  assert.strictEqual(bouncedEvt.handled, true);
  assert.strictEqual(bouncedEvt.status, 'bounced');
  console.log('✓ [PASS] Webhook events transition accepted -> delivered, bounced, complained and ignore out-of-order events');

  // 8b. Resend webhook HTTP handler signature validation & duplicate-event deduplication
  [...deliveries.values()][0].status = 'accepted';
  const crypto = require('crypto');
  const webhookHandler = require('../lib/api/resend-webhook');
  webhookHandler.resetProcessedWebhookEvents();
  const prevWebhookSecret = process.env.RESEND_WEBHOOK_SECRET;
  delete process.env.RESEND_WEBHOOK_SECRET;
  const noSecretRes = createMockRes();
  await webhookHandler({ method: 'POST', headers: {}, rawBody: '{}' }, noSecretRes);
  assert.strictEqual(noSecretRes.statusCode, 503);

  const rawKey = Buffer.from('test_resend_webhook_secret_32_bytes').toString('base64');
  process.env.RESEND_WEBHOOK_SECRET = `whsec_${rawKey}`;
  const whPayload = JSON.stringify({
    type: 'email.delivered',
    created_at: '2026-12-13T12:05:00Z',
    data: { email_id: providerId }
  });
  const nowSec = Math.floor(Date.now() / 1000);
  const badSigRes = createMockRes();
  await webhookHandler({
    method: 'POST',
    headers: { 'svix-id': 'msg_bad', 'svix-timestamp': String(nowSec), 'svix-signature': 'v1,invalid' },
    rawBody: whPayload
  }, badSigRes);
  assert.strictEqual(badSigRes.statusCode, 401);

  const expiredRes = createMockRes();
  await webhookHandler({
    method: 'POST',
    headers: { 'svix-id': 'msg_old', 'svix-timestamp': String(nowSec - 600), 'svix-signature': 'v1,invalid' },
    rawBody: whPayload
  }, expiredRes);
  assert.strictEqual(expiredRes.statusCode, 401);

  const validSig = crypto
    .createHmac('sha256', Buffer.from(rawKey, 'base64'))
    .update(`msg_ok_1.${nowSec}.${whPayload}`, 'utf8')
    .digest('base64');
  const validWhRes = createMockRes();
  await webhookHandler({
    method: 'POST',
    headers: { 'svix-id': 'msg_ok_1', 'svix-timestamp': String(nowSec), 'svix-signature': `v1,${validSig}` },
    rawBody: whPayload
  }, validWhRes);
  assert.strictEqual(validWhRes.statusCode, 200);
  assert.strictEqual(validWhRes.body.handled, true);
  assert.strictEqual(validWhRes.body.status, 'delivered');

  const dupWhRes = createMockRes();
  await webhookHandler({
    method: 'POST',
    headers: { 'svix-id': 'msg_ok_1', 'svix-timestamp': String(nowSec), 'svix-signature': `v1,${validSig}` },
    rawBody: whPayload
  }, dupWhRes);
  assert.strictEqual(dupWhRes.statusCode, 200);
  assert.strictEqual(dupWhRes.body.duplicate, true);

  // Persistent DB deduplication across serverless cold-starts
  const seenSvixIds = new Set(['msg_ok_1']);
  supabaseServer.claimProcessedWebhookEvent = async ({ svixId }) => {
    if (seenSvixIds.has(svixId)) return { claimed: false, duplicate: true };
    seenSvixIds.add(svixId);
    return { claimed: true, duplicate: false };
  };
  webhookHandler.resetProcessedWebhookEvents();
  const coldStartDupRes = createMockRes();
  await webhookHandler({
    method: 'POST',
    headers: { 'svix-id': 'msg_ok_1', 'svix-timestamp': String(nowSec), 'svix-signature': `v1,${validSig}` },
    rawBody: whPayload
  }, coldStartDupRes);
  assert.strictEqual(coldStartDupRes.statusCode, 200);
  assert.strictEqual(coldStartDupRes.body.duplicate, true);

  // Failed webhook processing releases svix_id so retry succeeds cleanly
  supabaseServer.releaseProcessedWebhookEvent = async (svixId) => {
    seenSvixIds.delete(svixId);
  };
  const origUpdateByProvider = supabaseServer.updateNotificationDeliveryByProviderId;
  supabaseServer.updateNotificationDeliveryByProviderId = async () => {
    throw new Error('Transient DB write failure');
  };
  const retrySig = crypto
    .createHmac('sha256', Buffer.from(rawKey, 'base64'))
    .update(`msg_retry_1.${nowSec}.${whPayload}`, 'utf8')
    .digest('base64');
  const failWhRes = createMockRes();
  await webhookHandler({
    method: 'POST',
    headers: { 'svix-id': 'msg_retry_1', 'svix-timestamp': String(nowSec), 'svix-signature': `v1,${retrySig}` },
    rawBody: whPayload
  }, failWhRes);
  assert.strictEqual(failWhRes.statusCode, 500);
  assert.strictEqual(seenSvixIds.has('msg_retry_1'), false, 'Failed webhook must release svix_id for safe retry');

  supabaseServer.updateNotificationDeliveryByProviderId = origUpdateByProvider;
  [...deliveries.values()][0].status = 'accepted';
  const retryWhOkRes = createMockRes();
  await webhookHandler({
    method: 'POST',
    headers: { 'svix-id': 'msg_retry_1', 'svix-timestamp': String(nowSec), 'svix-signature': `v1,${retrySig}` },
    rawBody: whPayload
  }, retryWhOkRes);
  assert.strictEqual(retryWhOkRes.statusCode, 200);
  assert.strictEqual(retryWhOkRes.body.handled, true);
  assert.strictEqual(retryWhOkRes.body.status, 'delivered');

  // Hard bounce on contact_email triggers automatic backup Gmail failover once
  let backupCalls = 0;
  mailer.sendBackupOwnerNotification = async (details) => {
    backupCalls += 1;
    assert.strictEqual(details.referenceId, [...inquiries.values()][0].reference_id);
    return { provider: 'smtp', id: '<bounce-backup@gmail.com>', failoverUsed: true, recipient: 'hxsndigitaltech678@gmail.com' };
  };
  const bounceTargetRow = [...deliveries.values()][0];
  bounceTargetRow.status = 'accepted';
  bounceTargetRow.delivery_type = 'contact_email';
  deliveries.delete(`del-${bounceTargetRow.inquiry_id}-owner_backup_failover`);
  const bounceWhPayload = JSON.stringify({
    type: 'email.bounced',
    data: { email_id: providerId, bounce: { message: '550 Hard bounce' } }
  });
  const bounceSig = crypto
    .createHmac('sha256', Buffer.from(rawKey, 'base64'))
    .update(`msg_bounce_1.${nowSec}.${bounceWhPayload}`, 'utf8')
    .digest('base64');
  const bounceWhRes = createMockRes();
  await webhookHandler({
    method: 'POST',
    headers: { 'svix-id': 'msg_bounce_1', 'svix-timestamp': String(nowSec), 'svix-signature': `v1,${bounceSig}` },
    rawBody: bounceWhPayload
  }, bounceWhRes);
  assert.strictEqual(bounceWhRes.statusCode, 200);
  assert.strictEqual(bounceWhRes.body.status, 'bounced');
  assert.strictEqual(bounceWhRes.body.failoverTriggered, true);
  assert.strictEqual(backupCalls, 1, 'Hard bounce on contact_email must trigger backup failover once');

  if (prevWebhookSecret === undefined) delete process.env.RESEND_WEBHOOK_SECRET;
  else process.env.RESEND_WEBHOOK_SECRET = prevWebhookSecret;
  console.log('✓ [PASS] Resend webhook validates Svix signatures, safely retries failures, deduplicates persistently, and fails over on hard bounces');

  // 9. External confirmation routes directly via SMTP when @resend.dev sandbox is configured
  const nodemailer = require('nodemailer');
  const origCreateTransport = nodemailer.createTransport;
  const origFetch = global.fetch;
  const origEnv = {
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    RESEND_FROM: process.env.RESEND_FROM,
    CONTACT_EMAIL: process.env.CONTACT_EMAIL,
    SMTP_HOST: process.env.SMTP_HOST,
    SMTP_PORT: process.env.SMTP_PORT,
    SMTP_SECURE: process.env.SMTP_SECURE,
    SMTP_USER: process.env.SMTP_USER,
    SMTP_PASS: process.env.SMTP_PASS
  };
  let fetchCalled = false;
  let smtpCalled = false;
  global.fetch = async () => {
    fetchCalled = true;
    throw new Error('Resend must not be called for external confirmation when @resend.dev + SMTP are configured');
  };
  nodemailer.createTransport = () => ({
    sendMail: async (opts) => {
      smtpCalled = true;
      assert.strictEqual(opts.to, 'external.client@example.com');
      return { messageId: '<smtp-direct-test@gmail.com>' };
    }
  });
  process.env.RESEND_API_KEY = 're_test_dummy';
  process.env.RESEND_FROM = 'HXSN Digital Technologies <onboarding@resend.dev>';
  process.env.CONTACT_EMAIL = 'owner@example.com';
  process.env.SMTP_HOST = 'smtp.gmail.com';
  process.env.SMTP_PORT = '465';
  process.env.SMTP_SECURE = 'true';
  process.env.SMTP_USER = 'owner@example.com';
  process.env.SMTP_PASS = 'app_pass_dummy';

  delete require.cache[require.resolve('../lib/mailer')];
  const freshMailer = require('../lib/mailer');
  try {
    const extRes = await freshMailer.sendClientConfirmationEmail({
      referenceId: 'INQ-SMTP-TEST',
      name: 'External Client',
      email: 'external.client@example.com',
      subject: 'SEO Audit',
      service: 'SEO Services',
      message: 'Need technical SEO audit.'
    });
    assert.strictEqual(smtpCalled, true, 'External confirmation should route directly through SMTP');
    assert.strictEqual(fetchCalled, false, 'Resend sandbox API should be bypassed for external confirmation');
    assert.strictEqual(extRes.provider, 'smtp');
    console.log('✓ [PASS] External confirmation routes directly via SMTP when @resend.dev is active');

    // 10. Owner notification failover: primary succeeds -> zero duplicate backup emails
    let primaryOkSmtpCalls = 0;
    process.env.CONTACT_EMAIL = 'muhammadhasnayn007@gmail.com';
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ id: 're_primary_ok' })
    });
    nodemailer.createTransport = () => ({
      sendMail: async () => {
        primaryOkSmtpCalls += 1;
        return { messageId: '<should-not-run@gmail.com>' };
      }
    });
    const primaryOkRes = await freshMailer.sendContactFormEmail({
      referenceId: 'INQ-PRIMARY-OK',
      name: 'Primary Test',
      email: 'client@example.com',
      subject: 'Primary Success',
      service: 'SEO Services',
      message: 'Primary should succeed without backup.'
    });
    assert.strictEqual(primaryOkRes.failoverUsed, false);
    assert.strictEqual(primaryOkRes.recipient, 'muhammadhasnayn007@gmail.com');
    assert.strictEqual(primaryOkSmtpCalls, 0, 'Backup must not be called when primary succeeds');
    console.log('✓ [PASS] Owner notification skips backup when primary succeeds (no duplicate)');

    // 11. Owner notification failover: primary fails -> backup hxsndigitaltech678@gmail.com used via SMTP
    const sentToAddresses = [];
    global.fetch = async () => ({
      ok: false,
      status: 500,
      json: async () => ({ message: 'Primary Resend outage' })
    });
    nodemailer.createTransport = () => ({
      sendMail: async (opts) => {
        sentToAddresses.push(opts.to);
        if (opts.to === 'muhammadhasnayn007@gmail.com') {
          throw new Error('Primary SMTP mailbox unavailable');
        }
        return { messageId: '<backup-failover@gmail.com>' };
      }
    });
    const failoverRes = await freshMailer.sendContactFormEmail({
      referenceId: 'INQ-FAILOVER',
      name: 'Failover Test',
      email: 'client@example.com',
      subject: 'Failover Check',
      service: 'Web Development',
      message: 'Primary failed, backup should receive.'
    });
    assert.strictEqual(failoverRes.failoverUsed, true);
    assert.strictEqual(failoverRes.recipient, 'hxsndigitaltech678@gmail.com');
    assert.strictEqual(failoverRes.provider, 'smtp');
    assert.deepStrictEqual(sentToAddresses, ['muhammadhasnayn007@gmail.com', 'hxsndigitaltech678@gmail.com']);
    console.log('✓ [PASS] Owner notification fails over to hxsndigitaltech678@gmail.com when primary fails');

    // 12. Ambiguous Resend timeout must NOT trigger backup failover and must send Idempotency-Key header
    sentToAddresses.length = 0;
    let capturedIdempotencyKey = '';
    global.fetch = async (_url, opts) => {
      capturedIdempotencyKey = opts?.headers?.['Idempotency-Key'] || '';
      const err = new Error('The operation timed out');
      err.name = 'TimeoutError';
      throw err;
    };
    let timeoutRejected = false;
    try {
      await freshMailer.sendContactFormEmail({
        referenceId: 'INQ-TIMEOUT',
        name: 'Timeout Test',
        email: 'client@example.com',
        subject: 'Timeout Check',
        service: 'Web Development',
        message: 'Ambiguous timeout must not trigger backup failover.'
      });
    } catch (e) {
      timeoutRejected = /timed out/i.test(e.message);
    }
    assert.strictEqual(timeoutRejected, true, 'Ambiguous timeout must reject primary without backup failover');
    assert.strictEqual(sentToAddresses.length, 0, 'Ambiguous timeout must not trigger SMTP/backup duplicate');
    assert.strictEqual(capturedIdempotencyKey, 'inquiry-INQ-TIMEOUT-owner', 'Resend fetch must include Idempotency-Key');
    console.log('✓ [PASS] Ambiguous timeout skips backup failover and sends Idempotency-Key');
  } finally {
    nodemailer.createTransport = origCreateTransport;
    global.fetch = origFetch;
    for (const [k, v] of Object.entries(origEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    delete require.cache[require.resolve('../lib/mailer')];
  }

  console.log('\nALL CONTACT DELIVERY & RETRY TESTS PASSED!');
}

run().catch((err) => {
  console.error('✕ CONTACT DELIVERY TEST FAILED:', err);
  process.exit(1);
});
