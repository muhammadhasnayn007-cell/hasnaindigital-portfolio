const mailer = require('./mailer');
const { createInquiryRetryToken, redactSecrets, validateAttachmentDataUrl } = require('./security');
const supabaseServer = require('./supabase-server');

function classifyDeliveryFailure(error) {
  const code = error?.code || '';
  const msg = String(error?.message || '').toLowerCase();
  if (code === 'EMAIL_NOT_CONFIGURED' || msg.includes('not configured')) {
    return 'Email service configuration needs attention. Your enquiry has been saved securely; please use Send Direct Email or retry shortly.';
  }
  if (code === 'EMAIL_AUTH_ERROR' || msg.includes('api key')) {
    return 'The email provider rejected credentials temporarily. Your enquiry has been saved securely; please retry shortly or use Send Direct Email.';
  }
  if (code === 'EMAIL_NETWORK_ERROR' || msg.includes('timed out') || msg.includes('network')) {
    return 'Temporary network delay reaching the email service. Your enquiry is saved safely — please click Retry Email.';
  }
  return 'The email service could not deliver right now, but your enquiry was saved securely. Please retry or use Send Direct Email.';
}

async function attemptInquiryEmailDelivery({ inquiry, emailData, attachmentName }) {
  let delivery;
  try {
    delivery = await supabaseServer.createNotificationDelivery(inquiry.id);
    if ((delivery.status === 'delivered' || delivery.status === 'accepted') && delivery.provider_id) {
      return { inquiry, delivery, alreadyDelivered: true, deliveryStatus: delivery.status };
    }

    const claim = await supabaseServer.claimNotificationDelivery(delivery.id);
    if (!claim) {
      return { inquiry, delivery, alreadyProcessing: true, deliveryStatus: 'pending' };
    }
  } catch (error) {
    return { inquiry, deliveryError: error, notificationState: 'pending', deliveryStatus: 'pending' };
  }

  try {
    const providerDelivery = await mailer.sendContactFormEmail({
      ...emailData,
      referenceId: inquiry.reference_id,
      attachmentName
    });
    if (!providerDelivery || !providerDelivery.id) {
      throw Object.assign(new Error('Email provider did not confirm message acceptance.'), { code: 'EMAIL_PROVIDER_ERROR' });
    }
    const completed = await supabaseServer.updateNotificationDelivery(delivery.id, {
      status: 'accepted',
      provider_id: providerDelivery.id,
      last_error: null,
      delivered_at: null
    });
    return { inquiry, delivery: completed, deliveryStatus: completed?.status || 'accepted', provider: providerDelivery.provider };
  } catch (error) {
    try {
      await supabaseServer.updateNotificationDelivery(delivery.id, {
        status: 'failed',
        last_error: redactSecrets(error.message || 'Notification delivery failed')
      });
    } catch (recordErr) {
      console.error('[v0] Could not record notification failure state:', recordErr.message);
    }
    return { inquiry, delivery: { ...delivery, status: 'failed' }, deliveryError: error, deliveryStatus: 'failed' };
  }
}

async function attemptClientConfirmation({ inquiry, emailData }) {
  if (!emailData?.email || typeof mailer.sendClientConfirmationEmail !== 'function') {
    return { status: 'skipped' };
  }
  const support = typeof mailer.canSendExternalConfirmation === 'function'
    ? mailer.canSendExternalConfirmation(emailData.email)
    : { supported: true };
  if (!support.supported) {
    return { status: 'skipped', reason: support.reason };
  }
  let delivery;
  try {
    delivery = await supabaseServer.createNotificationDelivery(inquiry.id, 'client_confirmation');
    if ((delivery.status === 'delivered' || delivery.status === 'accepted') && delivery.provider_id) {
      return { status: delivery.status, alreadyDelivered: true };
    }
    const claim = await supabaseServer.claimNotificationDelivery(delivery.id);
    if (!claim) return { status: 'pending' };
  } catch {
    return { status: 'skipped' };
  }
  try {
    const res = await mailer.sendClientConfirmationEmail({
      referenceId: inquiry.reference_id,
      name: emailData.name,
      email: emailData.email,
      subject: emailData.subject,
      service: emailData.service,
      message: emailData.message,
      budget: emailData.budget,
      timeline: emailData.timeline
    });
    if (res?.skipped) {
      await supabaseServer.updateNotificationDelivery(delivery.id, { status: 'skipped', last_error: redactSecrets(res.reason || '') }).catch(() => {});
      return { status: 'skipped', reason: res.reason };
    }
    if (!res?.id) throw new Error('Email provider did not confirm confirmation email.');
    const updated = await supabaseServer.updateNotificationDelivery(delivery.id, {
      status: 'accepted',
      provider_id: res.id,
      last_error: null,
      delivered_at: null
    });
    return { status: updated?.status || 'accepted', id: res.id, provider: res.provider };
  } catch (err) {
    await supabaseServer.updateNotificationDelivery(delivery.id, {
      status: 'failed',
      last_error: redactSecrets(err.message || 'Client confirmation failed')
    }).catch(() => {});
    return { status: 'failed' };
  }
}

async function processContactSubmission({ inquiryData, emailData, attachment }) {
  const inquiry = await supabaseServer.createProjectInquiry(inquiryData);

  let uploadedAttachmentName = attachment?.name;
  if (inquiry.isNew && attachment?.data) {
    const validatedAttachment = validateAttachmentDataUrl(attachment.data);
    if (!validatedAttachment.valid) {
      const invalidFile = new Error(validatedAttachment.error || 'Invalid attachment.');
      invalidFile.code = 'INVALID_ATTACHMENT';
      throw invalidFile;
    }
    await supabaseServer.uploadInquiryAttachment({
      inquiryId: inquiry.id,
      fileName: validatedAttachment.safeFileName,
      contentType: validatedAttachment.contentType,
      buffer: validatedAttachment.buffer
    });
    uploadedAttachmentName = validatedAttachment.safeFileName;
  }

  const [ownerSettled, clientSettled] = await Promise.allSettled([
    attemptInquiryEmailDelivery({
      inquiry,
      emailData,
      attachmentName: uploadedAttachmentName
    }),
    attemptClientConfirmation({ inquiry, emailData })
  ]);
  const adminResult = ownerSettled.status === 'fulfilled'
    ? ownerSettled.value
    : { inquiry, deliveryError: ownerSettled.reason, deliveryStatus: 'failed' };
  const clientConfirmation = clientSettled.status === 'fulfilled'
    ? clientSettled.value
    : { status: 'failed' };
  return { ...adminResult, clientConfirmation };
}

function inquiryRowToEmailData(data) {
  return {
    name: data.full_name,
    email: data.email,
    subject: data.project_title,
    service: data.project_type,
    message: data.description,
    budget: data.budget,
    timeline: data.timeline,
    websiteUrl: data.current_website_url,
    contactMethod: data.preferred_contact_method === 'whatsapp' ? 'WhatsApp' : 'Email',
    whatsapp: data.phone
  };
}

async function retryInquiryNotification(inquiryId, { referenceId } = {}) {
  const data = await supabaseServer.getProjectInquiryById(inquiryId);
  if (!data) {
    const notFound = new Error('Saved enquiry could not be found.');
    notFound.code = 'INQUIRY_NOT_FOUND';
    throw notFound;
  }
  if (referenceId && data.reference_id !== referenceId) {
    const mismatch = new Error('Enquiry reference does not match.');
    mismatch.code = 'INQUIRY_MISMATCH';
    throw mismatch;
  }
  const attachmentName = data.attachment_path ? String(data.attachment_path).split('/').pop() : undefined;
  return attemptInquiryEmailDelivery({
    inquiry: data,
    emailData: inquiryRowToEmailData(data),
    attachmentName
  });
}

function buildDeliveryHttpResponse(result, { includeRetryToken = true } = {}) {
  if (result.alreadyProcessing || result.notificationState === 'pending') {
    return {
      statusCode: 202,
      body: {
        success: false,
        inquirySaved: true,
        emailSent: false,
        deliveryStatus: 'pending',
        deliveryPending: true,
        message: 'Email delivery is pending. Your enquiry was saved securely — please retry shortly or send directly.',
        inquiryId: result.inquiry.id,
        referenceId: result.inquiry.reference_id,
        ...(includeRetryToken ? { retryToken: createInquiryRetryToken(result.inquiry.id, result.inquiry.reference_id) } : {})
      }
    };
  }

  if (result.deliveryError || result.deliveryStatus === 'bounced' || result.deliveryStatus === 'complained') {
    const isBounced = result.deliveryStatus === 'bounced';
    const isComplained = result.deliveryStatus === 'complained';
    const statusLabel = isComplained ? 'complained' : isBounced ? 'bounced' : 'failed';
    return {
      statusCode: 502,
      body: {
        success: false,
        inquirySaved: true,
        emailSent: false,
        providerAccepted: false,
        deliveryConfirmed: false,
        deliveryStatus: statusLabel,
        deliveryPending: false,
        error: isComplained
          ? 'Email was marked as spam/complaint by the recipient provider.'
          : isBounced
            ? 'Email bounced during delivery.'
            : 'Email could not be delivered.',
        detail: isComplained
          ? 'The recipient mail server recorded a complaint for this message. Please use Send Direct Email or contact via WhatsApp.'
          : isBounced
            ? 'The mail server reported a bounce for this message. Please verify the address or use Send Direct Email.'
            : classifyDeliveryFailure(result.deliveryError),
        inquiryId: result.inquiry.id,
        referenceId: result.inquiry.reference_id,
        ...(includeRetryToken ? { retryToken: createInquiryRetryToken(result.inquiry.id, result.inquiry.reference_id) } : {})
      }
    };
  }

  const finalStatus = result.deliveryStatus === 'delivered' ? 'delivered' : 'accepted';
  const deliveryConfirmed = finalStatus === 'delivered';
  const message = deliveryConfirmed
    ? (result.alreadyDelivered
        ? 'Email delivered successfully (already confirmed).'
        : 'Email delivered successfully. You will receive a response within 24 hours.')
    : (result.alreadyDelivered
        ? 'Your enquiry was saved and already accepted by the mail provider for delivery.'
        : 'Enquiry saved and email accepted by the mail provider for delivery.');

  return {
    statusCode: 200,
    body: {
      success: true,
      inquirySaved: true,
      emailSent: true,
      providerAccepted: true,
      deliveryConfirmed,
      alreadyDelivered: Boolean(result.alreadyDelivered),
      deliveryStatus: finalStatus,
      deliveryPending: false,
      message,
      inquiryId: result.inquiry.id,
      referenceId: result.inquiry.reference_id,
      deliveryId: result.delivery?.id || null,
      clientConfirmationStatus: result.clientConfirmation?.status || 'skipped'
    }
  };
}

async function processResendWebhookEvent(event) {
  const type = String(event?.type || '').trim();
  const emailId = event?.data?.email_id || event?.data?.id || '';
  if (!type || !emailId || typeof supabaseServer.updateNotificationDeliveryByProviderId !== 'function') {
    return { handled: false };
  }
  if (type === 'email.delivered') {
    const updated = await supabaseServer.updateNotificationDeliveryByProviderId(emailId, {
      status: 'delivered',
      last_error: null,
      delivered_at: event?.created_at || new Date().toISOString()
    });
    return {
      handled: Boolean(updated && !updated.ignoredOutOfOrder),
      duplicate: Boolean(updated?.duplicate),
      ignoredOutOfOrder: Boolean(updated?.ignoredOutOfOrder),
      status: updated?.ignoredOutOfOrder ? updated.status : 'delivered',
      updated
    };
  }
  if (type === 'email.bounced') {
    const reason = event?.data?.bounce?.message || event?.data?.reason || 'Provider reported email bounce';
    const updated = await supabaseServer.updateNotificationDeliveryByProviderId(emailId, {
      status: 'bounced',
      last_error: redactSecrets(String(reason))
    });
    let failoverResult = { triggered: false };
    if (
      updated &&
      !updated.ignoredOutOfOrder &&
      !updated.duplicate &&
      updated.delivery_type === 'contact_email' &&
      updated.inquiry_id &&
      typeof mailer.sendBackupOwnerNotification === 'function'
    ) {
      failoverResult = await triggerOwnerBounceFailover(updated.inquiry_id);
    }
    return {
      handled: Boolean(updated && !updated.ignoredOutOfOrder),
      duplicate: Boolean(updated?.duplicate),
      ignoredOutOfOrder: Boolean(updated?.ignoredOutOfOrder),
      status: updated?.ignoredOutOfOrder ? updated.status : 'bounced',
      failoverResult,
      updated
    };
  }
  if (type === 'email.complained') {
    const reason = event?.data?.reason || 'Recipient marked email as spam/complaint';
    const updated = await supabaseServer.updateNotificationDeliveryByProviderId(emailId, {
      status: 'complained',
      last_error: redactSecrets(String(reason))
    });
    return {
      handled: Boolean(updated && !updated.ignoredOutOfOrder),
      duplicate: Boolean(updated?.duplicate),
      ignoredOutOfOrder: Boolean(updated?.ignoredOutOfOrder),
      status: updated?.ignoredOutOfOrder ? updated.status : 'complained',
      updated
    };
  }
  if (type === 'email.delivery_delayed') {
    const updated = await supabaseServer.updateNotificationDeliveryByProviderId(emailId, {
      status: 'pending',
      last_error: 'Temporary delivery delay reported by provider.'
    });
    return {
      handled: Boolean(updated && !updated.ignoredOutOfOrder),
      duplicate: Boolean(updated?.duplicate),
      ignoredOutOfOrder: Boolean(updated?.ignoredOutOfOrder),
      status: updated?.ignoredOutOfOrder ? updated.status : 'pending',
      updated
    };
  }
  return { handled: false };
}

async function triggerOwnerBounceFailover(inquiryId) {
  try {
    const delivery = await supabaseServer.createNotificationDelivery(inquiryId, 'owner_backup_failover');
    if ((delivery.status === 'delivered' || delivery.status === 'accepted') && delivery.provider_id) {
      return { triggered: false, alreadyDelivered: true };
    }
    const claim = await supabaseServer.claimNotificationDelivery(delivery.id);
    if (!claim) {
      return { triggered: false, alreadyProcessing: true };
    }
    const inquiry = await supabaseServer.getProjectInquiryById(inquiryId);
    if (!inquiry) {
      return { triggered: false, reason: 'Inquiry not found' };
    }
    const backupRes = await mailer.sendBackupOwnerNotification({
      ...inquiryRowToEmailData(inquiry),
      referenceId: inquiry.reference_id
    });
    if (backupRes?.skipped) {
      await supabaseServer.updateNotificationDelivery(delivery.id, {
        status: 'skipped',
        last_error: redactSecrets(backupRes.reason || '')
      }).catch(() => {});
      return { triggered: false, skipped: true };
    }
    await supabaseServer.updateNotificationDelivery(delivery.id, {
      status: 'accepted',
      provider_id: backupRes.id,
      last_error: null,
      delivered_at: null
    });
    return { triggered: true, provider: backupRes.provider, id: backupRes.id, recipient: backupRes.recipient };
  } catch (err) {
    console.warn('[v0] Owner hard-bounce backup failover failed:', redactSecrets(err.message || ''));
    return { triggered: false, error: redactSecrets(err.message || '') };
  }
}

module.exports = {
  processContactSubmission,
  retryInquiryNotification,
  buildDeliveryHttpResponse,
  classifyDeliveryFailure,
  processResendWebhookEvent
};
