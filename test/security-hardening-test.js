const assert = require('assert');
const { applyCors, isAllowedExternalUrl, createBoundedTtlCache, parseRequestBody, validateAttachmentDataUrl, redactSecrets } = require('../lib/security');
const { verifyTotpCode, generateTotpCode, recordSecurityEvent, getRecentSecurityEvents } = require('../lib/security-monitor');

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

// Security monitoring strips sensitive metadata fields
void recordSecurityEvent({
  category: 'test_security_event',
  severity: 'low',
  summary: 'Unit test event',
  metadata: { ip: '10.0.0.1', apiKey: 'secret_should_strip', password: 'pw' }
});
const lastEvt = getRecentSecurityEvents().pop();
assert.strictEqual(lastEvt.metadata.ip, '10.0.0.1');
assert.strictEqual(lastEvt.metadata.apiKey, undefined);
assert.strictEqual(lastEvt.metadata.password, undefined);

console.log('Security hardening regression tests passed');
