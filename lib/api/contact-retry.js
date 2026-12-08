// Public Idempotent Email Retry Handler for Saved Enquiries (Express & Serverless)
const {
  checkRateLimit,
  getClientIp,
  applyCors,
  readRequestBody,
  parseRequestBody,
  verifyInquiryRetryToken,
  recordSubmissionSuccess,
  clearSubmissionLock,
  MAX_SERVERLESS_BODY_BYTES
} = require('../security');
const { retryInquiryNotification, buildDeliveryHttpResponse } = require('../contact-submission');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

module.exports = async function handler(req, res) {
  applyCors(req, res, 'POST, OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed. Only POST is accepted.' });
  }

  const ip = getClientIp(req);
  const ipRate = checkRateLimit(`${ip}:contact_retry`, Number(process.env.RATE_LIMIT_CONTACT_RETRY || 6), 60000);
  if (!ipRate.allowed) {
    return res.status(429).json({
      success: false,
      inquirySaved: true,
      emailSent: false,
      deliveryStatus: 'failed',
      error: 'Too many retry attempts. Please wait a minute before retrying or use Send Direct Email.'
    });
  }

  let body;
  try {
    const raw = await readRequestBody(req, MAX_SERVERLESS_BODY_BYTES);
    body = parseRequestBody(raw, req.headers['content-type'] || '');
  } catch {
    return res.status(400).json({ success: false, error: 'Please send a valid retry request.' });
  }

  const inquiryId = typeof body?.inquiryId === 'string' ? body.inquiryId.trim() : '';
  const referenceId = typeof body?.referenceId === 'string' ? body.referenceId.trim() : '';
  const retryToken = typeof body?.retryToken === 'string' ? body.retryToken.trim() : '';

  if (!UUID_REGEX.test(inquiryId) || !referenceId || referenceId.length > 40) {
    return res.status(400).json({ success: false, error: 'Valid inquiry reference details are required to retry.' });
  }

  if (!verifyInquiryRetryToken(inquiryId, referenceId, retryToken)) {
    return res.status(403).json({
      success: false,
      inquirySaved: true,
      emailSent: false,
      deliveryStatus: 'failed',
      error: 'Retry authorization is invalid or expired. Please submit the form again or use Send Direct Email.'
    });
  }

  const perInquiryRate = checkRateLimit(`retry_inquiry:${inquiryId}`, 5, 60000);
  if (!perInquiryRate.allowed) {
    return res.status(429).json({
      success: false,
      inquirySaved: true,
      emailSent: false,
      deliveryStatus: 'failed',
      error: 'Please wait a moment before retrying this email again.'
    });
  }

  try {
    const result = await retryInquiryNotification(inquiryId, { referenceId });
    const response = buildDeliveryHttpResponse(result, { includeRetryToken: true });
    if (response.body.emailSent && result.inquiry) {
      recordSubmissionSuccess(result.inquiry.full_name, result.inquiry.email, result.inquiry.description);
    } else if (result.inquiry) {
      clearSubmissionLock(result.inquiry.full_name, result.inquiry.email, result.inquiry.description);
    }
    return res.status(response.statusCode).json(response.body);
  } catch (err) {
    if (err.code === 'INQUIRY_NOT_FOUND' || err.code === 'INQUIRY_MISMATCH') {
      return res.status(404).json({
        success: false,
        inquirySaved: false,
        emailSent: false,
        deliveryStatus: 'failed',
        error: err.message
      });
    }
    console.error('Contact Retry Delivery Error:', err.message);
    const serviceUnavailable = err.code === 'SUPABASE_NOT_CONFIGURED';
    return res.status(serviceUnavailable ? 503 : 500).json({
      success: false,
      inquirySaved: true,
      emailSent: false,
      deliveryStatus: 'failed',
      error: 'Unable to retry email delivery right now. Your enquiry remains saved — please use Send Direct Email or try again shortly.'
    });
  }
};
