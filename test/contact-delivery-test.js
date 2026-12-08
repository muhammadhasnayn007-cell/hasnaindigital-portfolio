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

  supabaseServer.createNotificationDelivery = async (inquiryId) => {
    for (const d of deliveries.values()) {
      if (d.inquiry_id === inquiryId && d.delivery_type === 'contact_email') return { ...d };
    }
    const id = `del-${inquiryId}`;
    const row = {
      id,
      inquiry_id: inquiryId,
      delivery_type: 'contact_email',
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
  assert.strictEqual(retrySuccessRes.body.deliveryStatus, 'delivered');
  assert.strictEqual(sendAttempts, 2);
  assert.strictEqual(inquiries.size, 1, 'Retry must reuse saved inquiry without creating a duplicate row');
  console.log('✓ [PASS] Retry Email sends once and verifies delivery for saved inquiry');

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

  console.log('\nALL CONTACT DELIVERY & RETRY TESTS PASSED!');
}

run().catch((err) => {
  console.error('✕ CONTACT DELIVERY TEST FAILED:', err);
  process.exit(1);
});
