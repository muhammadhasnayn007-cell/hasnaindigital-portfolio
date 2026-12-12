const mailer = require('./mailer');
const { createInquiryRetryToken, redactSecrets } = require('./security');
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
    if (delivery.status === 'delivered' && delivery.provider_id) {
      return { inquiry, delivery, alreadyDelivered: true, deliveryStatus: 'delivered' };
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
      status: 'delivered',
      provider_id: providerDelivery.id,
      last_error: null,
      delivered_at: new Date().toISOString()
    });
    return { inquiry, delivery: completed, deliveryStatus: 'delivered', provider: providerDelivery.provider };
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
    if (delivery.status === 'delivered' && delivery.provider_id) {
      return { status: 'delivered', alreadyDelivered: true };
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
    await supabaseServer.updateNotificationDelivery(delivery.id, {
      status: 'delivered',
      provider_id: res.id,
      last_error: null,
      delivered_at: new Date().toISOString()
    });
    return { status: 'delivered', id: res.id };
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

  if (inquiry.isNew && attachment?.data && typeof attachment.data === 'string' && attachment.data.length <= 4_000_000) {
    const match = attachment.data.match(/^data:(application\/pdf|image\/(?:png|jpeg|webp));base64,(.+)$/);
    if (match) {
      await supabaseServer.uploadInquiryAttachment({
        inquiryId: inquiry.id,
        fileName: String(attachment.name || 'project-attachment').slice(0, 120),
        contentType: match[1],
        buffer: Buffer.from(match[2], 'base64')
      });
    }
  }

  const adminResult = await attemptInquiryEmailDelivery({
    inquiry,
    emailData,
    attachmentName: attachment?.name
  });
  const clientConfirmation = await attemptClientConfirmation({ inquiry, emailData });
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

  if (result.deliveryError) {
    return {
      statusCode: 502,
      body: {
        success: false,
        inquirySaved: true,
        emailSent: false,
        deliveryStatus: 'failed',
        deliveryPending: false,
        error: 'Email could not be delivered.',
        detail: classifyDeliveryFailure(result.deliveryError),
        inquiryId: result.inquiry.id,
        referenceId: result.inquiry.reference_id,
        ...(includeRetryToken ? { retryToken: createInquiryRetryToken(result.inquiry.id, result.inquiry.reference_id) } : {})
      }
    };
  }

  return {
    statusCode: 200,
    body: {
      success: true,
      inquirySaved: true,
      emailSent: true,
      alreadyDelivered: Boolean(result.alreadyDelivered),
      deliveryStatus: 'delivered',
      deliveryPending: false,
      message: result.alreadyDelivered
        ? 'Email sent successfully (already delivered).'
        : 'Email sent successfully. You will receive a response within 24 hours.',
      inquiryId: result.inquiry.id,
      referenceId: result.inquiry.reference_id,
      deliveryId: result.delivery?.id || null,
      clientConfirmationStatus: result.clientConfirmation?.status || 'skipped'
    }
  };
}

module.exports = {
  processContactSubmission,
  retryInquiryNotification,
  buildDeliveryHttpResponse,
  classifyDeliveryFailure
};
