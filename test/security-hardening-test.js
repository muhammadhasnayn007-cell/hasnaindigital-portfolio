const assert = require('assert');
const { applyCors, isAllowedExternalUrl, createBoundedTtlCache, parseRequestBody, validateAttachmentDataUrl, redactSecrets } = require('../lib/security');
const { verifyTotpCode, generateTotpCode, hashRecoveryCode, verifyAndConsumeRecoveryCode, createMfaProofToken, verifyMfaProofToken, SLIDING_IDLE_SECONDS, createAdminSessionCookieValue, verifyAdminSessionCookieValue, parseCookies, recordSecurityEvent, getRecentSecurityEvents } = require('../lib/security-monitor');

function response() { return { headers: {}, setHeader(key, value) { this.headers[key] = value; } }; }

const allowed = response();
assert.strictEqual(applyCors({ headers: { origin: 'https://hasnaindigital-portfolio.vercel.app' } }, allowed), true);
assert.strictEqual(allowed.headers['Access-Control-Allow-Origin'], 'https://hasnaindigital-portfolio.vercel.app');
const blocked = response();
assert.strictEqual(applyCors({ headers: { origin: 'https://attacker.example' } }, blocked), false);
assert.strictEqual(blocked.headers['Access-Control-Allow-Origin'], undefined);

assert.strictEqual(isAllowedExternalUrl('https://example.com/docs'), true);
assert.strictEqual(isAllowedExternalUrl('javascript:alert(1)'), false);
assert.strictEqual(isAllowedExternalUrl('data:text/html,hello'), false);
assert.deepStrictEqual(parseRequestBody('{"message":"<script>"}', 'application/json'), { message: '<script>' });
assert.throws(() => parseRequestBody('{bad', 'application/json'));

const cache = createBoundedTtlCache(2, 1000);
cache.add('one'); cache.add('two'); cache.add('three');
assert.strictEqual(cache.has('one'), false);
assert.strictEqual(cache.has('three'), true);

// Attachment magic-byte validation & server-generated filenames
const validPngBase64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]).toString('base64');
const okPng = validateAttachmentDataUrl(`data:image/png;base64,${validPngBase64}`);
assert.strictEqual(okPng.valid, true);
assert.ok(/^attachment-[a-f0-9-]+\.png$/.test(okPng.safeFileName));

const spoofedPngBase64 = Buffer.from('<script>alert(1)</script>').toString('base64');
const badPng = validateAttachmentDataUrl(`data:image/png;base64,${spoofedPngBase64}`);
assert.strictEqual(badPng.valid, false);

const validPdfBase64 = Buffer.from('%PDF-1.7\n1 0 obj\n').toString('base64');
const okPdf = validateAttachmentDataUrl(`data:application/pdf;base64,${validPdfBase64}`);
assert.strictEqual(okPdf.valid, true);
assert.ok(/^attachment-[a-f0-9-]+\.pdf$/.test(okPdf.safeFileName));

// Secret redaction strips Resend keys, Svix webhook secrets, and Bearer tokens
assert.ok(!redactSecrets('Failed with whsec_abc123XYZ==').includes('abc123XYZ'));

// RFC 6238 TOTP 2FA verification
const totpSecret = 'JBSWY3DPEHPK3PXP';
const nowMs = 1_700_000_000_000;
const validTotp = generateTotpCode(totpSecret, Math.floor(nowMs / 1000 / 30));
assert.strictEqual(verifyTotpCode(totpSecret, validTotp, nowMs), true);
assert.strictEqual(verifyTotpCode(totpSecret, '000000', nowMs), false);

// Security monitoring strips sensitive metadata fields & formats PKT + recommended actions
(async () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { createEncryptedBackup } = require('../scripts/backup-supabase');
  const { verifyRestoreInIsolatedDir } = require('../scripts/restore-verify-backup');
  const adminSecurityHandler = require('../lib/api/admin-security');

  const firstAlert = await recordSecurityEvent({
    category: 'admin_login_bruteforce',
    severity: 'high',
    summary: 'Synthetic failed admin login test',
    metadata: { ip: '10.0.0.1', apiKey: 'secret_should_strip', password: 'pw' },
    notifyOwner: true
  });
  assert.ok(firstAlert.entry.pktTimestamp.endsWith('PKT'));
  assert.ok(firstAlert.entry.recommendedAction.length > 10);
  const lastEvt = getRecentSecurityEvents().pop();
  assert.strictEqual(lastEvt.metadata.ip, '10.0.0.1');
  assert.strictEqual(lastEvt.metadata.apiKey, undefined);
  assert.strictEqual(lastEvt.metadata.password, undefined);

  const dupAlert = await recordSecurityEvent({
    category: 'admin_login_bruteforce',
    severity: 'high',
    summary: 'Duplicate synthetic alert',
    notifyOwner: true
  });
  assert.strictEqual(dupAlert.deduplicated, true);

  // Single-use recovery codes + MFA proof tokens
  const rawRecovery = 'A1B2-C3D4';
  const hashCsv = hashRecoveryCode(rawRecovery);
  assert.strictEqual(verifyAndConsumeRecoveryCode(rawRecovery, hashCsv), true);
  assert.strictEqual(verifyAndConsumeRecoveryCode(rawRecovery, hashCsv), false, 'Recovery code must be single-use');

  const mfaToken = createMfaProofToken('admin-uid-1', Math.floor(Date.now() / 1000) + 300);
  assert.strictEqual(verifyMfaProofToken(mfaToken, 'admin-uid-1'), true);
  assert.strictEqual(verifyMfaProofToken(mfaToken, 'other-uid'), false);

  // Admin security endpoint rejects unauthenticated requests
  const unauthRes = { statusCode: 200, headers: {}, body: null, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
  await adminSecurityHandler({ method: 'GET', headers: {} }, unauthRes);
  assert.strictEqual(unauthRes.statusCode, 401);

  // Admin forgot-password & complete-recovery guards (non-enumerating, rate-limited, no auth bypass)
  const adminAuthHandler = require('../api/admin-auth');
  const makeMockRes = () => ({ statusCode: 200, headers: {}, body: null, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } });
  const badForgot = makeMockRes();
  await adminAuthHandler({ method: 'POST', headers: { 'x-forwarded-for': '198.51.100.5' }, body: { action: 'forgot-password', email: 'not-an-email' } }, badForgot);
  assert.strictEqual(badForgot.statusCode, 400);

  const okForgot = makeMockRes();
  await adminAuthHandler({ method: 'POST', headers: { 'x-forwarded-for': '198.51.100.5' }, body: { action: 'forgot-password', email: 'unknown@example.com' } }, okForgot);
  assert.strictEqual(okForgot.statusCode, 200);
  assert.ok(String(okForgot.body.message).includes('If that email is registered'));

  const missingTokenReset = makeMockRes();
  await adminAuthHandler({ method: 'POST', headers: {}, body: { action: 'complete-recovery', newPassword: 'NewStrongPassword123!' } }, missingTokenReset);
  assert.strictEqual(missingTokenReset.statusCode, 400);

  const shortPassReset = makeMockRes();
  await adminAuthHandler({ method: 'POST', headers: {}, body: { action: 'complete-recovery', accessToken: 'fake-token', newPassword: 'short' } }, shortPassReset);
  assert.strictEqual(shortPassReset.statusCode, 400);

  // Owner-only registration rejects non-owner emails and weak passwords
  const unauthorizedSignup = makeMockRes();
  await adminAuthHandler({ method: 'POST', headers: { 'x-forwarded-for': '198.51.100.9' }, body: { action: 'signup', fullName: 'Test Admin', email: 'new@example.com', password: 'StrongPassword123!' } }, unauthorizedSignup);
  assert.strictEqual(unauthorizedSignup.statusCode, 403);

  const weakPwSignup = makeMockRes();
  await adminAuthHandler({ method: 'POST', headers: { 'x-forwarded-for': '198.51.100.9' }, body: { action: 'signup', fullName: 'Muhammad Hasnain', email: 'muhammadhasnayn007@gmail.com', password: '123' } }, weakPwSignup);
  assert.strictEqual(weakPwSignup.statusCode, 400);

  // Authorized owner signup executes getSupabaseAdmin check without ReferenceError (returns 500 when Supabase client env is unset in unit test)
  const ownerSignup = makeMockRes();
  await adminAuthHandler({ method: 'POST', headers: { 'x-forwarded-for': '198.51.100.10' }, body: { action: 'signup', fullName: 'Muhammad Hasnain', email: 'muhammadhasnayn007@gmail.com', password: 'StrongPassword123!' } }, ownerSignup);
  assert.ok([200, 403, 500, 503].includes(ownerSignup.statusCode), `Expected handled status, got ${ownerSignup.statusCode}`);

  // Encrypted backup & isolated restore verification
  const tmpBackupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hxsn-bak-test-'));
  try {
    const mockSupabase = {
      from: (table) => ({
        select: () => ({
          limit: async () => ({ data: [{ id: `mock-${table}-1` }], error: null })
        })
      }),
      storage: {
        from: () => ({
          list: async () => ({ data: [{ name: 'sample.pdf' }] }),
          download: async () => ({ data: { arrayBuffer: async () => Buffer.from('%PDF-1.7\nMock') } })
        })
      }
    };
    const passphrase = 'test-backup-passphrase-strong-123';
    const { archivePath, statusMeta } = await createEncryptedBackup({
      supabase: mockSupabase,
      passphrase,
      backupDir: tmpBackupDir,
      statusFilePath: path.join(tmpBackupDir, 'backup-status.json')
    });
    const restoreRes = verifyRestoreInIsolatedDir({
      archivePath,
      passphrase,
      expectedChecksum: statusMeta.checksumSha256
    });
    assert.strictEqual(restoreRes.verified, true);
    assert.strictEqual(restoreRes.tablesRestored, 5);
    assert.strictEqual(restoreRes.storageFilesVerified, 1);
    assert.throws(() => verifyRestoreInIsolatedDir({ archivePath, passphrase: 'wrong-passphrase-12345' }));
  } finally {
    fs.rmSync(tmpBackupDir, { recursive: true, force: true });
  }

  // 21-day sliding session cookie & unauthenticated session rejection
  assert.strictEqual(SLIDING_IDLE_SECONDS, 21 * 24 * 60 * 60);
  const nowSec = 1797180000;
  const sessionCookie = createAdminSessionCookieValue({
    uid: 'admin-uid-1',
    rt: 'refresh-tok-abc',
    mfa: createMfaProofToken('admin-uid-1', nowSec + SLIDING_IDLE_SECONDS),
    iat: nowSec,
    exp: nowSec + SLIDING_IDLE_SECONDS
  });
  assert.ok(verifyAdminSessionCookieValue(sessionCookie, nowSec + 100));
  assert.strictEqual(verifyAdminSessionCookieValue(sessionCookie + 'x', nowSec + 100), null);
  assert.strictEqual(verifyAdminSessionCookieValue(sessionCookie, nowSec + SLIDING_IDLE_SECONDS + 1), null);
  const parsedCookies = parseCookies(`hxsn_admin_session=${encodeURIComponent(sessionCookie)}; other=1`);
  assert.strictEqual(parsedCookies.hxsn_admin_session, sessionCookie);

  const noCookieSession = makeMockRes();
  await adminAuthHandler({ method: 'POST', headers: { 'x-forwarded-for': '198.51.100.11' }, body: { action: 'session' } }, noCookieSession);
  assert.strictEqual(noCookieSession.statusCode, 401);
  assert.ok(String(noCookieSession.headers['Set-Cookie'] || '').includes('Max-Age=0'));

  console.log('Security hardening regression tests passed');
})().catch((err) => {
  console.error('Security hardening regression test failed:', err);
  process.exit(1);
});
