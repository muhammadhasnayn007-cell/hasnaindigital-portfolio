// Local CLI Helper to Enroll Google/Microsoft Authenticator 2FA & Generate Recovery Codes
// Usage: node scripts/setup-admin-2fa.js
const crypto = require('crypto');
const { hashRecoveryCode } = require('../lib/security-monitor');

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const bytes = crypto.randomBytes(20);
let totpSecret = '';
for (let i = 0; i < bytes.length; i += 1) {
  totpSecret += alphabet[bytes[i] % 32];
}

const recoveryCodes = Array.from({ length: 8 }, () => {
  const raw = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
});
const recoveryHashes = recoveryCodes.map(hashRecoveryCode).join(',');
const otpauthUri = `otpauth://totp/HXSN%20Digital%20Technologies:Admin?secret=${totpSecret}&issuer=HXSN%20Digital%20Technologies&algorithm=SHA1&digits=6&period=30`;

console.log('=== HXSN ADMIN 2FA ENROLLMENT (LOCAL ONLY — DO NOT COMMIT OR SHARE) ===\n');
console.log('1. Scan or enter this secret into Google Authenticator or Microsoft Authenticator:');
console.log(`   Secret (ADMIN_TOTP_SECRET): ${totpSecret}`);
console.log(`   otpauth URI: ${otpauthUri}\n`);
console.log('2. Save these 8 single-use Recovery Codes offline in a password manager:');
recoveryCodes.forEach((c, idx) => console.log(`   [${idx + 1}] ${c}`));
console.log('\n3. Add these Sensitive Environment Variables in Vercel Production:');
console.log(`   ADMIN_TOTP_SECRET=${totpSecret}`);
console.log(`   ADMIN_RECOVERY_CODES_HASH=${recoveryHashes}`);
