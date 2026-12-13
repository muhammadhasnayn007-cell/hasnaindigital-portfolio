const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');

function buildSubmissionKey({ full_name, email, description }) {
  return crypto.createHash('sha256').update([full_name, email, description].map(value => String(value || '').trim().toLowerCase()).join('|')).digest('hex');
}

function getSupabaseAdmin() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    const error = new Error('Supabase server credentials are not configured.');
    error.code = 'SUPABASE_NOT_CONFIGURED';
    throw error;
  }
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

async function createProjectInquiry(input) {
  const supabase = getSupabaseAdmin();
  const submissionKey = input.submission_key || buildSubmissionKey(input);
  const payload = { ...input, submission_key: submissionKey };
  let { data, error } = await supabase.from('project_inquiries').insert(payload).select('id, reference_id, created_at, attachment_path').single();
  const missingSubmissionKey = error && (
    ['42703', 'PGRST204'].includes(error.code) ||
    String(error.message || '').toLowerCase().includes('submission_key')
  );
  if (missingSubmissionKey) {
    ({ data, error } = await supabase.from('project_inquiries').insert(input).select('id, reference_id, created_at, attachment_path').single());
    if (!error) return { ...data, isNew: true, submissionKey };
  }
  if (!error) return { ...data, isNew: true, submissionKey };
  if (error.code !== '23505') throw error;

  const { data: existing, error: existingError } = await supabase.from('project_inquiries').select('id, reference_id, created_at, attachment_path').eq('submission_key', submissionKey).single();
  if (existingError && String(existingError.message || '').toLowerCase().includes('submission_key')) {
    const { data: retried, error: retryError } = await supabase.from('project_inquiries').insert(input).select('id, reference_id, created_at, attachment_path').single();
    if (retryError) throw retryError;
    return { ...retried, isNew: true, submissionKey };
  }
  if (existingError) throw existingError;
  return { ...existing, isNew: false, submissionKey };
}

async function updateInquiry(id, update) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.from('project_inquiries').update(update).eq('id', id).select('id, reference_id, status, ai_summary, attachment_path, updated_at').single();
  if (error) throw error;
  return data;
}

async function uploadInquiryAttachment({ inquiryId, fileName, contentType, buffer }) {
  const supabase = getSupabaseAdmin();
  const safeName = fileName.replace(/[^a-z0-9._-]/gi, '-').slice(-120);
  const path = `${inquiryId}/${Date.now()}-${safeName}`;
  const { error: uploadError } = await supabase.storage.from('inquiry-attachments').upload(path, buffer, { contentType, upsert: false });
  if (uploadError) throw uploadError;
  await updateInquiry(inquiryId, { attachment_path: path });
  return path;
}

async function createNotificationDelivery(inquiryId, deliveryType = 'contact_email') {
  const supabase = getSupabaseAdmin();
  const { data: existing, error: existingError } = await supabase.from('notification_deliveries')
    .select('id, inquiry_id, delivery_type, status, attempt_count, provider_id, delivered_at')
    .eq('inquiry_id', inquiryId)
    .eq('delivery_type', deliveryType)
    .maybeSingle();
  if (existingError) throw existingError;
  if (existing) return existing;

  const { data: created, error: createError } = await supabase.from('notification_deliveries')
    .insert({ inquiry_id: inquiryId, delivery_type: deliveryType, status: 'pending' })
    .select('id, inquiry_id, delivery_type, status, attempt_count, provider_id, delivered_at')
    .single();
  if (!createError) return created;
  if (createError.code !== '23505') throw createError;

  const { data: raced, error: racedError } = await supabase.from('notification_deliveries')
    .select('id, inquiry_id, delivery_type, status, attempt_count, provider_id, delivered_at')
    .eq('inquiry_id', inquiryId)
    .eq('delivery_type', deliveryType)
    .single();
  if (racedError) throw racedError;
  return raced;
}

async function getProjectInquiryById(id) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.from('project_inquiries').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data || null;
}

async function claimNotificationDelivery(id) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.rpc('claim_notification_delivery', { delivery_id: id });
  if (!error) return data?.[0] || null;
  if (error.code !== 'PGRST202') throw error;

  const { data: current } = await supabase
    .from('notification_deliveries')
    .select('attempt_count, status, updated_at')
    .eq('id', id)
    .maybeSingle();
  if (!current) return null;
  const staleCutoff = Date.now() - 10 * 60 * 1000;
  const isClaimable = ['pending', 'failed'].includes(current.status) ||
    (current.status === 'sending' && new Date(current.updated_at).getTime() < staleCutoff);
  if (!isClaimable) return null;

  const { data: fallback, error: fallbackError } = await supabase.from('notification_deliveries')
    .update({
      status: 'sending',
      attempt_count: (current.attempt_count || 0) + 1,
      updated_at: new Date().toISOString(),
      last_error: null
    })
    .eq('id', id)
    .eq('status', current.status)
    .select('id, inquiry_id, status, attempt_count, provider_id, delivered_at').maybeSingle();
  if (fallbackError) throw fallbackError;
  return fallback || null;
}

async function updateNotificationDelivery(id, update) {
  const supabase = getSupabaseAdmin();
  const payload = { ...update, updated_at: new Date().toISOString() };
  const { data, error } = await supabase
    .from('notification_deliveries')
    .update(payload)
    .eq('id', id)
    .select('id, status, provider_id, attempt_count, last_error, delivered_at')
    .single();
  if (error) throw error;
  return data;
}

function canTransitionDeliveryStatus(currentStatus, nextStatus) {
  if (!nextStatus || !currentStatus) return true;
  if (currentStatus === nextStatus) return false;
  if (nextStatus === 'pending') {
    return ['pending', 'sending', 'accepted'].includes(currentStatus);
  }
  if (nextStatus === 'delivered') {
    return ['pending', 'sending', 'accepted', 'failed'].includes(currentStatus);
  }
  if (nextStatus === 'bounced' || nextStatus === 'complained') {
    return ['pending', 'sending', 'accepted', 'delivered', 'failed'].includes(currentStatus);
  }
  return true;
}

async function updateNotificationDeliveryByProviderId(providerId, update) {
  if (!providerId) return null;
  const supabase = getSupabaseAdmin();
  const { data: existing, error: findError } = await supabase
    .from('notification_deliveries')
    .select('id, inquiry_id, delivery_type, status')
    .eq('provider_id', String(providerId))
    .maybeSingle();
  if (findError) throw findError;
  if (!existing?.id) return null;
  if (update?.status && existing.status === update.status) {
    return { ...existing, duplicate: true };
  }
  if (update?.status && !canTransitionDeliveryStatus(existing.status, update.status)) {
    return { ...existing, ignoredOutOfOrder: true };
  }
  const updatedRow = await updateNotificationDelivery(existing.id, update);
  return { ...updatedRow, inquiry_id: existing.inquiry_id, delivery_type: existing.delivery_type };
}

async function claimProcessedWebhookEvent({ svixId, eventType, providerId }) {
  if (!svixId) return { claimed: false, duplicate: false };
  const supabase = getSupabaseAdmin();
  const { error } = await supabase
    .from('processed_webhook_events')
    .insert({
      svix_id: String(svixId),
      event_type: String(eventType || 'unknown'),
      provider_id: providerId ? String(providerId) : null
    });
  if (!error) return { claimed: true, duplicate: false };
  if (error.code === '23505') return { claimed: false, duplicate: true };
  throw error;
}

async function releaseProcessedWebhookEvent(svixId) {
  if (!svixId) return;
  const supabase = getSupabaseAdmin();
  await supabase.from('processed_webhook_events').delete().eq('svix_id', String(svixId));
}

module.exports = { buildSubmissionKey, createProjectInquiry, getProjectInquiryById, updateInquiry, uploadInquiryAttachment, createNotificationDelivery, claimNotificationDelivery, updateNotificationDelivery, updateNotificationDeliveryByProviderId, canTransitionDeliveryStatus, claimProcessedWebhookEvent, releaseProcessedWebhookEvent, getSupabaseAdmin };
