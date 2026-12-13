// Isolated Backup Restoration Verification Script (Does NOT touch production DB)
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { TABLES, decryptBackupBuffer } = require('./backup-supabase');

function verifyRestoreInIsolatedDir({ archivePath, passphrase, expectedChecksum }) {
  const encBuf = fs.readFileSync(archivePath);
  const plainBuf = decryptBackupBuffer(encBuf, passphrase);
  const actualChecksum = crypto.createHash('sha256').update(plainBuf).digest('hex');
  if (expectedChecksum && actualChecksum !== expectedChecksum) {
    throw new Error('Backup checksum mismatch during isolated restore verification.');
  }
  const bundle = JSON.parse(plainBuf.toString('utf8'));
  for (const table of TABLES) {
    if (!Array.isArray(bundle?.data?.[table])) {
      throw new Error(`Restored backup missing table array: ${table}`);
    }
  }

  const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hxsn-restore-verify-'));
  try {
    fs.writeFileSync(path.join(isolatedDir, 'schema.json'), JSON.stringify(bundle.schema, null, 2));
    for (const table of TABLES) {
      fs.writeFileSync(path.join(isolatedDir, `${table}.json`), JSON.stringify(bundle.data[table]));
    }
    for (const file of bundle.storage?.files || []) {
      const fileBuf = Buffer.from(file.base64, 'base64');
      const fileHash = crypto.createHash('sha256').update(fileBuf).digest('hex');
      if (fileHash !== file.sha256) {
        throw new Error(`Storage file checksum mismatch: ${file.name}`);
      }
      fs.writeFileSync(path.join(isolatedDir, path.basename(file.name)), fileBuf);
    }
    return {
      verified: true,
      checksumSha256: actualChecksum,
      tablesRestored: TABLES.length,
      counts: bundle.counts,
      storageFilesVerified: (bundle.storage?.files || []).length
    };
  } finally {
    fs.rmSync(isolatedDir, { recursive: true, force: true });
  }
}

if (require.main === module) {
  const archivePath = process.argv[2];
  const passphrase = process.env.BACKUP_ENCRYPTION_KEY;
  if (!archivePath || !passphrase) {
    console.error('Usage: BACKUP_ENCRYPTION_KEY=<key> node scripts/restore-verify-backup.js <archivePath>');
    process.exit(1);
  }
  const res = verifyRestoreInIsolatedDir({ archivePath, passphrase });
  console.log('Isolated restore verification passed:', JSON.stringify(res, null, 2));
}

module.exports = { verifyRestoreInIsolatedDir };
