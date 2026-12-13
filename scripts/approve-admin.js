// Owner-Only Script to Approve an Invited, Email-Verified Account as Admin
// Usage: node scripts/approve-admin.js <user-email>
require('dotenv').config();
const { getSupabaseAdmin } = require('../lib/supabase-server');

async function main() {
  const targetEmail = String(process.argv[2] || '').trim().toLowerCase();
  if (!targetEmail || !targetEmail.includes('@')) {
    console.error('Usage: node scripts/approve-admin.js <user-email>');
    process.exit(1);
  }
  const admin = getSupabaseAdmin();
  const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
  if (error) throw error;
  const user = (data?.users || []).find((u) => String(u.email || '').toLowerCase() === targetEmail);
  if (!user) {
    console.error(`No Supabase Auth user found for ${targetEmail}`);
    process.exit(1);
  }
  if (!user.email_confirmed_at) {
    console.error(`User ${targetEmail} has not verified their email address yet.`);
    process.exit(1);
  }
  const { error: updateErr } = await admin.auth.admin.updateUserById(user.id, {
    app_metadata: { ...(user.app_metadata || {}), role: 'admin' }
  });
  if (updateErr) throw updateErr;
  console.log(`Approved ${targetEmail} (uid=${user.id}) with app_metadata.role = "admin".`);
}

main().catch((err) => {
  console.error('Approval failed:', err.message);
  process.exit(1);
});
