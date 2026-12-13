// Encrypted Supabase Database + Storage Backup Script (AES-256-GCM)
// Usage: BACKUP_ENCRYPTION_KEY=<passphrase> node scripts/backup-supabase.js
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const TABLES = [
  'project_inquiries',
  'notification_deliveries',
  'processed_webhook_events',
  'analytics_events',
  'newsletter_subscribers'
];

function encryptBackupBuffer(plainBuffer, passphrase) {
  if (!passphrase || String(passphrase).length < 16) {
    throw new Error('BACKUP_ENCRYPTION_KEY (minimum 16 characters) is required for encrypted backups.');
  }
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.pbkdf2Sync(String(passphrase), salt, 120_000, 32, 'sha256');
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const compressed = zlib.gzipSync(plainBuffer);
  const encrypted = Buffer.concat([cipher.update(compressed), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([
    Buffer.from('HXSNBAK1', 'ascii'),
    salt,
    iv,
    authTag,
    encrypted
  ]);
}

function decryptBackupBuffer(encBuffer, passphrase) {
  const magic = encBuffer.subarray(0, 8).toString('ascii');
  if (magic !== 'HXSNBAK1') throw new Error('Invalid backup archive header.');
  const salt = encBuffer.subarray(8, 24);
  const iv = encBuffer.subarray(24, 36);
  const authTag = encBuffer.subarray(36, 52);
  const ciphertext = encBuffer.subarray(52);
  const key = crypto.pbkdf2Sync(String(passphrase), salt, 120_000, 32, 'sha256');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const compressed = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return zlib.gunzipSync(compressed);
}

function pruneBackups(backupDir, keepCount = 14) {
  if (!fs.existsSync(backupDir)) return 0;
  const files = fs
    .readdirSync(backupDir)
    .filter((f) => f.endsWith('.hxsn.enc'))
    .sort()
    .reverse();
  let removed = 0;
  for (const oldFile of files.slice(keepCount)) {
    fs.unlinkSync(path.join(backupDir, oldFile));
    removed += 1;
  }
  return removed;
}

async function createEncryptedBackup({
  supabase,
  passphrase,
  backupDir = path.join(process.cwd(), '.backups'),
  statusFilePath = path.join(process.cwd(), '.backups', 'backup-status.json'),
  retentionCount = 14
}) {
  const tableData = {};
  const counts = {};
  for (const table of TABLES) {
    const { data, error } = await supabase.from(table).select('*').limit(10000);
    if (error) throw new Error(`Failed exporting table ${table}: ${error.message}`);
    tableData[table] = data || [];
    counts[table] = tableData[table].length;
  }

  // Export Supabase Storage files separately from inquiry-attachments bucket
  const storageFiles = [];
  if (supabase.storage) {
    const { data: objects } = await supabase.storage.from('inquiry-attachments').list('', { limit: 1000 });
    for (const obj of objects || []) {
      if (!obj?.name) continue;
      const { data: blob } = await supabase.storage.from('inquiry-attachments').download(obj.name);
      if (blob) {
        const buf = Buffer.from(await blob.arrayBuffer());
        storageFiles.push({
          name: obj.name,
          size: buf.length,
          sha256: crypto.createHash('sha256').update(buf).digest('hex'),
          base64: buf.toString('base64')
        });
      }
    }
  }

  const bundle = {
    version: 1,
    createdAt: new Date().toISOString(),
    schema: {
      tables: TABLES,
      rlsRequired: true,
      roles: ['anon', 'authenticated', 'service_role'],
      storageBucket: 'inquiry-attachments'
    },
    counts,
    data: tableData,
    storage: {
      bucket: 'inquiry-attachments',
      fileCount: storageFiles.length,
      files: storageFiles
    }
  };
  const jsonBuf = Buffer.from(JSON.stringify(bundle), 'utf8');
  const checksum = crypto.createHash('sha256').update(jsonBuf).digest('hex');
  const encryptedBuf = encryptBackupBuffer(jsonBuf, passphrase);

  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const archivePath = path.join(backupDir, `hxsn-backup-${stamp}.hxsn.enc`);
  fs.writeFileSync(archivePath, encryptedBuf);
  const pruned = pruneBackups(backupDir, retentionCount);

  const statusMeta = {
    lastBackupAt: bundle.createdAt,
    archiveFile: path.basename(archivePath),
    encryptedBytes: encryptedBuf.length,
    checksumSha256: checksum,
    tableCounts: counts,
    storageFileCount: storageFiles.length,
    retentionCount,
    prunedOldBackups: pruned
  };
  fs.writeFileSync(statusFilePath, JSON.stringify(statusMeta, null, 2));
  return { archivePath, statusMeta };
}

if (require.main === module) {
  require('dotenv').config();
  const { getSupabaseAdmin } = require('../lib/supabase-server');
  const passphrase = process.env.BACKUP_ENCRYPTION_KEY;
  createEncryptedBackup({ supabase: getSupabaseAdmin(), passphrase })
    .then(({ archivePath, statusMeta }) => {
      console.log('Encrypted backup created:', archivePath);
      console.log(JSON.stringify(statusMeta, null, 2));
    })
    .catch((err) => {
      console.error('Backup failed:', err.message);
      process.exit(1);
    });
}

module.exports = {
  TABLES,
  encryptBackupBuffer,
  decryptBackupBuffer,
  createEncryptedBackup,
  pruneBackups
};
