// Email Delivery Engine for HXSN Digital Technologies
// Supports Resend API and standard SMTP with Gmail/Outlook-compatible table layouts and inline CSS.
const { escapeHtml, isAllowedExternalUrl, redactSecrets, checkRateLimit } = require('./security');

const LINKEDIN_URL = 'https://www.linkedin.com/in/muhammadhasnayn007';
const WHATSAPP_URL = 'https://wa.me/923075777139';
const BUSINESS_EMAIL = 'muhammadhasnayn007@gmail.com';
const BACKUP_BUSINESS_EMAIL = 'hxsndigitaltech678@gmail.com';
const FAVICON_PATH = '/android-chrome-192x192.png?v=20261213b';

function cleanEnvValue(value) {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
}

function sanitizeEmailHeader(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function formatSenderAddress(rawFrom) {
  const cleaned = sanitizeEmailHeader(cleanEnvValue(rawFrom));
  if (!cleaned) return 'HXSN Digital Technologies <onboarding@resend.dev>';
  const bracketMatch = cleaned.match(/<([^<>\s]+@[^<>\s]+)>/);
  const address = bracketMatch ? bracketMatch[1] : cleaned;
  return `HXSN Digital Technologies <${address}>`;
}

function canSendExternalConfirmation(recipientEmail) {
  const smtpConfigured = Boolean(cleanEnvValue(process.env.SMTP_HOST) && cleanEnvValue(process.env.SMTP_USER) && cleanEnvValue(process.env.SMTP_PASS));
  if (smtpConfigured) return { supported: true, reason: null };
  const fromEmail = formatSenderAddress(process.env.RESEND_FROM);
  const contactEmail = cleanEnvValue(process.env.CONTACT_EMAIL).toLowerCase();
  const isResendSandbox = fromEmail.toLowerCase().includes('@resend.dev');
  if (!isResendSandbox) return { supported: true, reason: null };
  if (contactEmail && String(recipientEmail || '').trim().toLowerCase() === contactEmail) {
    return { supported: true, reason: null };
  }
  return {
    supported: false,
    reason: 'Resend onboarding sender (@resend.dev) can only deliver to the verified account owner email until a custom domain or SMTP is configured.'
  };
}

function getSafeSiteUrl() {
  const configured = process.env.SITE_URL || 'https://hasnaindigital-portfolio.vercel.app';
  if (!isAllowedExternalUrl(configured)) return 'https://hasnaindigital-portfolio.vercel.app';
  const parsed = new URL(configured);
  const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !(isLocal && process.env.NODE_ENV !== 'production')) return 'https://hasnaindigital-portfolio.vercel.app';
  return parsed.toString().replace(/\/$/, '');
}

function formatSubmittedTimestamp(submittedAt) {
  if (typeof submittedAt === 'string' && /PKT\s*$/i.test(submittedAt.trim())) {
    return submittedAt.trim();
  }
  const date = submittedAt ? new Date(submittedAt) : new Date();
  const validDate = Number.isNaN(date.getTime()) ? new Date() : date;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Karachi',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  }).formatToParts(validDate);
  const get = type => parts.find(p => p.type === type)?.value || '';
  const dayPeriod = (get('dayPeriod') || '').toUpperCase();
  return `${get('day')} ${get('month')} ${get('year')}, ${get('hour')}:${get('minute')} ${dayPeriod} PKT`.replace(/\s+/g, ' ').trim();
}

function formatWhatsAppUrl(rawPhone) {
  const raw = String(rawPhone || '').trim();
  if (!raw) return null;
  let digits = raw.replace(/[^\d]/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (/^03\d{9}$/.test(digits)) digits = `92${digits.slice(1)}`;
  if (!/^\d{7,15}$/.test(digits)) return null;
  return `https://wa.me/${digits}`;
}

function buildInfoRow(label, value, options = {}) {
  const raw = value == null ? '' : String(value).trim();
  if (!raw) return '';
  let content = escapeHtml(raw);
  if (options.mailto) {
    content = `<a href="mailto:${escapeHtml(raw)}" style="color:#FF3347;text-decoration:none;font-weight:600;">${escapeHtml(raw)}</a>`;
  } else if (options.url) {
    content = `<a href="${escapeHtml(raw)}" target="_blank" rel="noopener noreferrer" style="color:#FF3347;text-decoration:none;font-weight:600;">${escapeHtml(raw)}</a>`;
  }
  return `<tr>
    <td style="padding:10px 0;border-bottom:1px solid #29292E;font-size:12px;color:#B4B4BD;font-weight:500;width:38%;vertical-align:top;">${escapeHtml(label)}</td>
    <td style="padding:10px 0;border-bottom:1px solid #29292E;font-size:13px;line-height:1.5;color:#FFFFFF;font-weight:600;word-break:break-word;">${content}</td>
  </tr>`;
}

function wrapEmailShell({ title, preheader, statusBadge, bodyHtml, footerNote, siteUrl }) {
  const baseUrl = (siteUrl || getSafeSiteUrl()).replace(/\/+$/, '');
  const logoUrl = `${baseUrl}${FAVICON_PATH}`;
  const year = new Date().getUTCFullYear();
  const badgeHtml = statusBadge
    ? `<span style="display:inline-block;padding:6px 12px;border-radius:999px;background-color:#13261B;border:1px solid #22C55E;color:#22C55E;font-size:11px;font-weight:700;letter-spacing:0.4px;">&#10003;&nbsp; ${escapeHtml(statusBadge)}</span>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="dark light">
  <meta name="supported-color-schemes" content="dark light">
  <title>${escapeHtml(title)}</title>
  <style>
    .email-shell { width: 100% !important; max-width: 850px !important; }
    @media only screen and (max-width: 960px) {
      .email-shell { width: 95% !important; max-width: 95% !important; }
    }
    @media only screen and (max-width: 600px) {
      .email-shell { width: 100% !important; max-width: 100% !important; }
      .email-cta-table { width: 100% !important; }
      .email-cta-cell { display: block !important; width: 100% !important; padding: 4px 0 !important; box-sizing: border-box !important; }
      .email-cta-spacer { display: none !important; }
      .email-cta-cell a { display: block !important; width: 100% !important; text-align: center !important; box-sizing: border-box !important; }
    }
  </style>
</head>
<body style="margin:0;padding:24px 12px;background-color:#080808;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#FFFFFF;-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all;">${escapeHtml(preheader)}</div>
  <table role="presentation" class="email-shell" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:850px;margin:0 auto;background-color:#111113;border:1px solid #29292E;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="padding:24px 28px;border-bottom:1px solid #29292E;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td style="vertical-align:middle;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="vertical-align:middle;width:52px;">
                    <img src="${escapeHtml(logoUrl)}" alt="HXSN Digital Technologies" width="52" height="52" style="display:block;width:52px;height:52px;border-radius:50%;border:0;">
                  </td>
                  <td style="vertical-align:middle;padding-left:14px;">
                    <strong style="display:block;color:#FFFFFF;font-size:15px;letter-spacing:1.2px;font-weight:700;text-transform:uppercase;">HXSN DIGITAL TECHNOLOGIES</strong>
                    <span style="display:block;margin-top:3px;color:#B4B4BD;font-size:12px;">Web Development &bull; Technical SEO &bull; Automation</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          ${badgeHtml ? `<tr><td style="padding-top:16px;">${badgeHtml}</td></tr>` : ''}
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:28px;">
        ${bodyHtml}
      </td>
    </tr>
    <tr>
      <td style="padding:20px 28px;background-color:#0D0D0F;border-top:1px solid #29292E;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td style="vertical-align:middle;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="vertical-align:middle;width:20px;">
                    <img src="${escapeHtml(logoUrl)}" alt="HXSN Digital Technologies" width="20" height="20" style="display:block;width:20px;height:20px;border-radius:50%;border:0;">
                  </td>
                  <td style="vertical-align:middle;padding-left:8px;">
                    <span style="font-size:12px;font-weight:700;color:#FFFFFF;">HXSN Digital Technologies</span>
                  </td>
                </tr>
              </table>
              <p style="margin:10px 0 0;font-size:12px;line-height:1.5;color:#B4B4BD;">${escapeHtml(footerNote)}</p>
              <p style="margin:6px 0 0;font-size:11px;color:#8E8E98;">&copy; ${year} HXSN Digital Technologies &bull; <a href="${escapeHtml(baseUrl)}/" target="_blank" rel="noopener noreferrer" style="color:#FF3347;text-decoration:none;">${escapeHtml(baseUrl)}/</a></p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Admin inbox notification for Contact Form enquiries.
 */
function buildContactEmailHtml({
  referenceId,
  name,
  email,
  phone,
  company,
  subject,
  service,
  projectType,
  message,
  budget,
  timeline,
  websiteUrl,
  contactMethod,
  whatsapp,
  attachmentName,
  source,
  submittedAt,
  siteUrl
}) {
  const safe = value => (value == null ? '' : String(value).trim());
  const baseUrl = (siteUrl || getSafeSiteUrl()).replace(/\/+$/, '');
  const clientName = safe(name);
  const clientEmail = safe(email);
  const clientPhone = safe(phone) || safe(whatsapp);
  const inquirySubject = safe(subject);
  const requestedService = safe(service);
  const requestedType = safe(projectType);
  const projectMessage = safe(message);
  const safeWebsiteUrl = isAllowedExternalUrl(websiteUrl) ? websiteUrl : '';
  const formattedDate = formatSubmittedTimestamp(submittedAt);
  const replySubject = encodeURIComponent(`Re: ${inquirySubject || requestedService || 'Your Project Enquiry'}${referenceId ? ` [${referenceId}]` : ''}`);
  const replyHref = clientEmail ? `mailto:${encodeURIComponent(clientEmail)}?subject=${replySubject}` : '';
  const whatsappHref = formatWhatsAppUrl(whatsapp || phone);
  const preheaderBudget = safe(budget) || 'Not specified';
  const preheaderTimeline = safe(timeline) || 'Flexible';
  const dynamicSubject = `🔴 New Project ALERT — ${clientName || 'Client'} | ${requestedService || requestedType || 'General Enquiry'}`;

  const detailRows = [
    buildInfoRow('Reference ID', referenceId),
    buildInfoRow('Client Name', clientName),
    buildInfoRow('Client Email', clientEmail, { mailto: true }),
    buildInfoRow('Phone Number', clientPhone),
    buildInfoRow('Company / Organization', company),
    buildInfoRow('Service Requested', requestedService),
    requestedType && requestedType !== requestedService ? buildInfoRow('Project Type', requestedType) : '',
    buildInfoRow('Project Subject', inquirySubject),
    buildInfoRow('Estimated Budget', budget),
    buildInfoRow('Project Timeline', timeline),
    buildInfoRow('Preferred Contact', whatsapp ? `${contactMethod || 'WhatsApp'} — ${whatsapp}` : contactMethod),
    safeWebsiteUrl ? buildInfoRow('Website URL', safeWebsiteUrl, { url: true }) : '',
    buildInfoRow('Attachment', attachmentName),
    buildInfoRow('Enquiry Source', source || 'Portfolio Contact Form'),
    buildInfoRow('Submission Date & Time', formattedDate)
  ].filter(Boolean).join('');

  const bodyHtml = `
    <h1 style="margin:0 0 10px;color:#FFFFFF;font-size:22px;line-height:1.3;font-weight:700;">New Project Enquiry</h1>
    <p style="margin:0 0 22px;color:#B4B4BD;font-size:14px;line-height:1.65;">A new enquiry was submitted through the portfolio contact form. Review the structured details and project brief below.</p>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:20px;background-color:#18181B;border:1px solid #29292E;border-radius:12px;">
      <tr>
        <td style="padding:18px 20px;">
          <p style="margin:0 0 10px;font-size:12px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;color:#FF3347;">Project Details</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
            ${detailRows}
          </table>
        </td>
      </tr>
    </table>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:24px;background-color:#18181B;border:1px solid #29292E;border-left:3px solid #FF3347;border-radius:12px;">
      <tr>
        <td style="padding:18px 20px;">
          <p style="margin:0 0 8px;font-size:12px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;color:#FF3347;">Project Brief</p>
          <div style="font-size:14px;line-height:1.65;color:#FFFFFF;white-space:pre-wrap;word-break:break-word;">${escapeHtml(projectMessage)}</div>
        </td>
      </tr>
    </table>

    <table role="presentation" class="email-cta-table" cellpadding="0" cellspacing="0" border="0">
      <tr>
        ${replyHref ? `<td align="center" class="email-cta-cell" style="border-radius:8px;">
          <a href="${escapeHtml(replyHref)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background-color:#FF3347;font-size:13px;font-weight:700;color:#FFFFFF;text-decoration:none;">Reply to Client</a>
        </td>` : ''}
        ${replyHref && whatsappHref ? '<td class="email-cta-spacer" style="width:10px;"></td>' : ''}
        ${whatsappHref ? `<td align="center" class="email-cta-cell">
          <a href="${escapeHtml(whatsappHref)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 18px;border-radius:8px;border:1px solid #29292E;background-color:#18181B;font-size:13px;font-weight:600;color:#FFFFFF;text-decoration:none;">Contact Client on WhatsApp</a>
        </td>` : ''}
      </tr>
    </table>`;

  return wrapEmailShell({
    title: dynamicSubject,
    preheader: `Budget: ${preheaderBudget} • Timeline: ${preheaderTimeline} • View complete project details.`,
    statusBadge: 'Enquiry Received Successfully',
    bodyHtml,
    footerNote: 'Admin notification from HXSN Digital Technologies contact form.',
    siteUrl: baseUrl
  });
}

/**
 * Private AI Lead Notification HTML email for Muhammad Hasnain.
 */
function buildAiLeadEmailHtml({ name, email, service, projectType, requirements, timeline, summary, priority, recommendedAction, siteUrl }) {
  const baseUrl = (siteUrl || getSafeSiteUrl()).replace(/\/+$/, '');
  const formattedDate = formatSubmittedTimestamp();
  const detailRows = [
    buildInfoRow('Lead Priority', priority || 'Qualified Lead'),
    buildInfoRow('Client Name', name || 'Not provided yet'),
    email ? buildInfoRow('Client Email', email, { mailto: true }) : buildInfoRow('Client Email', 'Pending handoff to contact form'),
    buildInfoRow('Interested Service', service || 'General Project'),
    buildInfoRow('Project Type', projectType || 'Custom Inquiry'),
    buildInfoRow('Timeline', timeline || 'Flexible / Not stated'),
    buildInfoRow('Detected At', formattedDate)
  ].filter(Boolean).join('');

  const bodyHtml = `
    <h1 style="margin:0 0 10px;color:#FFFFFF;font-size:22px;line-height:1.3;font-weight:700;">New Client Lead Detected</h1>
    <p style="margin:0 0 22px;color:#B4B4BD;font-size:14px;line-height:1.65;">JARVIS detected a qualified project inquiry during a portfolio chat session.</p>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:20px;background-color:#18181B;border:1px solid #29292E;border-radius:12px;">
      <tr>
        <td style="padding:18px 20px;">
          <p style="margin:0 0 10px;font-size:12px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;color:#FF3347;">Private Lead Alert &bull; HXSN Assistant</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
            ${detailRows}
          </table>
        </td>
      </tr>
    </table>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:18px;background-color:#18181B;border:1px solid #29292E;border-left:3px solid #FF3347;border-radius:12px;">
      <tr>
        <td style="padding:18px 20px;">
          <p style="margin:0 0 8px;font-size:12px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;color:#FF3347;">AI Conversation Summary</p>
          <div style="font-size:14px;line-height:1.65;color:#FFFFFF;white-space:pre-wrap;word-break:break-word;">${escapeHtml(summary || requirements || 'Client initiated inquiry via HXSN Assistant.')}</div>
        </td>
      </tr>
    </table>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#13261B;border:1px solid #22C55E;border-radius:12px;">
      <tr>
        <td style="padding:16px 20px;">
          <p style="margin:0 0 4px;font-size:11px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;color:#22C55E;">Recommended Next Step</p>
          <p style="margin:0;font-size:13px;line-height:1.55;color:#FFFFFF;">${escapeHtml(recommendedAction || 'Review client requirements and reach out directly or await contact form submission.')}</p>
        </td>
      </tr>
    </table>`;

  return wrapEmailShell({
    title: 'New Client Lead — HXSN Assistant',
    preheader: `Private Lead Alert: ${service || 'Project Inquiry'} from ${name || 'a visitor'}.`,
    statusBadge: priority || 'Qualified Lead',
    bodyHtml,
    footerNote: 'Private lead qualification alert generated by JARVIS (HXSN Assistant).',
    siteUrl: baseUrl
  });
}

function buildContactEmailText({ referenceId, name, email, phone, company, subject, service, projectType, message, budget, timeline, websiteUrl, contactMethod, whatsapp, attachmentName, source, submittedAt }) {
  const fields = [
    ['Inquiry reference', referenceId],
    ['Client name', name],
    ['Email address', email],
    ['Phone number', phone || whatsapp],
    ['Company', company],
    ['Service requested', service],
    projectType && projectType !== service ? ['Project type', projectType] : null,
    ['Subject', subject],
    ['Budget', budget],
    ['Timeline', timeline],
    ['Contact method', whatsapp ? `${contactMethod || 'WhatsApp'} — ${whatsapp}` : contactMethod],
    ['Website', websiteUrl],
    ['Attachment', attachmentName],
    ['Source', source || 'Portfolio Contact Form'],
    ['Submitted', formatSubmittedTimestamp(submittedAt)]
  ]
    .filter(item => Array.isArray(item) && item[1] != null && String(item[1]).trim() !== '')
    .map(([label, value]) => `${label}: ${String(value).trim()}`);
  return [`🔴 New Project ALERT — ${String(name || 'Client').trim()} | ${String(service || projectType || 'General Enquiry').trim()}`, '', ...fields, '', 'Client message:', String(message || '').trim()].join('\n');
}

/**
 * Customer Enquiry Confirmation HTML email.
 */
function buildClientConfirmationEmailHtml({ referenceId, name, subject, service, message, budget, timeline, submittedAt, siteUrl }) {
  const baseUrl = (siteUrl || getSafeSiteUrl()).replace(/\/+$/, '');
  const clientName = String(name || 'there').trim();
  const formattedDate = formatSubmittedTimestamp(submittedAt);

  const detailRows = [
    buildInfoRow('Reference ID', referenceId),
    buildInfoRow('Service Requested', service),
    buildInfoRow('Project Subject', subject),
    buildInfoRow('Estimated Budget', budget),
    buildInfoRow('Project Timeline', timeline),
    buildInfoRow('Submission Date & Time', formattedDate)
  ].filter(Boolean).join('');

  const stepRow = (num, heading, desc) => `<tr>
    <td style="padding:10px 0;border-bottom:1px solid #29292E;">
      <strong style="display:block;font-size:13px;color:#FFFFFF;font-weight:700;"><span style="color:#FF3347;">${num}</span> &mdash; ${escapeHtml(heading)}</strong>
      <p style="margin:4px 0 0;font-size:13px;line-height:1.55;color:#B4B4BD;">${escapeHtml(desc)}</p>
    </td>
  </tr>`;

  const bodyHtml = `
    <h1 style="margin:0 0 12px;color:#FFFFFF;font-size:24px;line-height:1.25;font-weight:700;">Thank you, ${escapeHtml(clientName)}!</h1>
    <p style="margin:0 0 10px;color:#B4B4BD;font-size:14px;line-height:1.65;">Thank you for reaching out to HXSN Digital Technologies.</p>
    <p style="margin:0 0 24px;color:#B4B4BD;font-size:14px;line-height:1.65;">We've successfully received your project enquiry. I'll personally review your requirements and get back to you through your preferred contact method.</p>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:20px;background-color:#18181B;border:1px solid #29292E;border-radius:12px;">
      <tr>
        <td style="padding:18px 20px;">
          <p style="margin:0 0 10px;font-size:12px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;color:#FF3347;">Project Details</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
            ${detailRows}
          </table>
        </td>
      </tr>
    </table>

    ${message ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:22px;background-color:#18181B;border:1px solid #29292E;border-left:3px solid #FF3347;border-radius:12px;">
      <tr>
        <td style="padding:18px 20px;">
          <p style="margin:0 0 8px;font-size:12px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;color:#FF3347;">Your Project Brief</p>
          <div style="font-size:14px;line-height:1.65;color:#FFFFFF;white-space:pre-wrap;word-break:break-word;">${escapeHtml(String(message).trim())}</div>
        </td>
      </tr>
    </table>` : ''}

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:24px;background-color:#18181B;border:1px solid #29292E;border-radius:12px;">
      <tr>
        <td style="padding:18px 20px 10px;">
          <p style="margin:0 0 6px;font-size:12px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;color:#FFFFFF;">What Happens Next</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
            ${stepRow('01', 'Project Review', "I'll carefully review your requirements and objectives.")}
            ${stepRow('02', 'Personal Response', "I'll contact you through your preferred communication channel.")}
            ${stepRow('03', 'Strategy & Planning', "We'll discuss the recommended approach and next steps for your project.")}
          </table>
        </td>
      </tr>
    </table>

    <table role="presentation" class="email-cta-table" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:24px;">
      <tr>
        <td class="email-cta-cell" style="padding:4px 8px 4px 0;">
          <a href="${escapeHtml(baseUrl)}/" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:11px 16px;border-radius:8px;background-color:#FF3347;color:#FFFFFF;font-size:12px;font-weight:700;text-decoration:none;">Visit My Portfolio</a>
        </td>
        <td class="email-cta-cell" style="padding:4px 8px 4px 0;">
          <a href="${WHATSAPP_URL}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:11px 16px;border-radius:8px;background-color:#18181B;border:1px solid #29292E;color:#FFFFFF;font-size:12px;font-weight:600;text-decoration:none;">Contact on WhatsApp</a>
        </td>
        <td class="email-cta-cell" style="padding:4px 0;">
          <a href="${LINKEDIN_URL}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:11px 16px;border-radius:8px;background-color:#18181B;border:1px solid #29292E;color:#FFFFFF;font-size:12px;font-weight:600;text-decoration:none;">Connect on LinkedIn</a>
        </td>
      </tr>
    </table>

    <div style="padding-top:16px;border-top:1px solid #29292E;">
      <p style="margin:0;font-size:13px;line-height:1.6;color:#B4B4BD;">Best regards,</p>
      <p style="margin:4px 0 0;font-size:14px;font-weight:700;color:#FFFFFF;">Muhammad Hasnain</p>
      <p style="margin:2px 0 0;font-size:13px;color:#B4B4BD;">Founder | HXSN Digital Technologies</p>
      <p style="margin:8px 0 0;font-size:12px;color:#B4B4BD;">
        <a href="${escapeHtml(baseUrl)}/" target="_blank" rel="noopener noreferrer" style="color:#FF3347;text-decoration:none;">${escapeHtml(baseUrl)}/</a>
        &nbsp;&bull;&nbsp;
        <a href="mailto:${BUSINESS_EMAIL}" style="color:#B4B4BD;text-decoration:none;">${BUSINESS_EMAIL}</a>
      </p>
    </div>`;

  return wrapEmailShell({
    title: "We've received your enquiry | HXSN Digital Technologies",
    preheader: 'Your project enquiry has been received. Here is a summary of your submission and what happens next.',
    statusBadge: 'Enquiry Received Successfully',
    bodyHtml,
    footerNote: "You're receiving this email because you submitted an enquiry through our website.",
    siteUrl: baseUrl
  });
}

function buildClientConfirmationEmailText({ referenceId, name, subject, service, message, budget, timeline, submittedAt, siteUrl }) {
  const baseUrl = (siteUrl || getSafeSiteUrl()).replace(/\/+$/, '');
  return [
    `Thank you, ${String(name || 'there').trim()}!`,
    '',
    'Thank you for reaching out to HXSN Digital Technologies.',
    "We've successfully received your project enquiry. I'll personally review your requirements and get back to you through your preferred contact method.",
    '',
    referenceId ? `Reference ID: ${referenceId}` : null,
    service ? `Service Requested: ${service}` : null,
    subject ? `Project Subject: ${subject}` : null,
    budget ? `Estimated Budget: ${budget}` : null,
    timeline ? `Project Timeline: ${timeline}` : null,
    `Submission Date & Time: ${formatSubmittedTimestamp(submittedAt)}`,
    '',
    message ? `Your Project Brief:\n${String(message).trim()}` : null,
    '',
    'What Happens Next:',
    "01 — Project Review: I'll carefully review your requirements and objectives.",
    "02 — Personal Response: I'll contact you through your preferred communication channel.",
    "03 — Strategy & Planning: We'll discuss the recommended approach and next steps for your project.",
    '',
    'Best regards,',
    'Muhammad Hasnain',
    'Founder | HXSN Digital Technologies',
    `Portfolio: ${baseUrl}/`,
    `WhatsApp: ${WHATSAPP_URL}`,
    `LinkedIn: ${LINKEDIN_URL}`
  ].filter(item => item !== null).join('\n');
}

/**
 * Sends an email using either Resend API or SMTP (Nodemailer)
 */
function getSmtpConfig() {
  const host = cleanEnvValue(process.env.SMTP_HOST);
  const user = cleanEnvValue(process.env.SMTP_USER);
  const pass = cleanEnvValue(process.env.SMTP_PASS);
  const port = Number(cleanEnvValue(process.env.SMTP_PORT)) || 465;
  const secure = (cleanEnvValue(process.env.SMTP_SECURE) === 'true') || port === 465;
  return { host, user, pass, port, secure, configured: Boolean(host && user && pass) };
}

function createSmtpTransporter() {
  const cfg = getSmtpConfig();
  if (!cfg.configured) return null;
  const nodemailer = require('nodemailer');
  return {
    cfg,
    transporter: nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      connectionTimeout: 4500,
      greetingTimeout: 4500,
      socketTimeout: 6000,
      auth: {
        user: cfg.user,
        pass: cfg.pass
      }
    })
  };
}

async function sendViaSmtp({ to, replyTo, subject, html, text }) {
  const setup = createSmtpTransporter();
  if (!setup) {
    throw Object.assign(
      new Error('SMTP credentials are not configured.'),
      { code: 'EMAIL_NOT_CONFIGURED' }
    );
  }
  const { cfg, transporter } = setup;
  try {
    const info = await transporter.sendMail({
      from: `"HXSN Digital Technologies" <${cfg.user}>`,
      to,
      replyTo: replyTo || undefined,
      subject,
      html,
      text
    });
    if (info?.messageId) {
      return { provider: 'smtp', id: info.messageId };
    }
    throw Object.assign(new Error('SMTP server did not return a message ID.'), { code: 'EMAIL_PROVIDER_ERROR' });
  } catch (err) {
    const safeErr = redactSecrets(err.message || 'SMTP delivery failed');
    const isAuth = err.code === 'EAUTH' || err.responseCode === 535;
    const isNetwork = err.code === 'ETIMEDOUT' || err.code === 'ECONNECTION' || err.code === 'ESOCKET';
    throw Object.assign(new Error(safeErr), {
      code: err.code === 'EMAIL_PROVIDER_ERROR' ? err.code : isAuth ? 'EMAIL_AUTH_ERROR' : isNetwork ? 'EMAIL_NETWORK_ERROR' : 'EMAIL_PROVIDER_ERROR'
    });
  }
}

async function verifySmtpConnection() {
  const cfg = getSmtpConfig();
  if (!cfg.configured) {
    return { configured: false, verified: false, error: 'SMTP environment variables are not configured.' };
  }
  try {
    const setup = createSmtpTransporter();
    await setup.transporter.verify();
    return { configured: true, verified: true, host: cfg.host, port: cfg.port };
  } catch (err) {
    return {
      configured: true,
      verified: false,
      host: cfg.host,
      port: cfg.port,
      error: redactSecrets(err.message || 'SMTP verification failed')
    };
  }
}

async function sendEmail({ to, replyTo, subject, html, text, timeoutMs = 5500, preferSmtp = false, idempotencyKey }) {
  const recipient = sanitizeEmailHeader((typeof to === 'string' && to.trim()) ? to.trim() : cleanEnvValue(process.env.CONTACT_EMAIL));
  const cleanSubject = sanitizeEmailHeader(subject);
  const cleanReplyTo = sanitizeEmailHeader(replyTo);
  if (!recipient) throw new Error('Email recipient is not configured. Set CONTACT_EMAIL or pass an explicit recipient.');
  const maxHourlyOutbound = Number(process.env.MAX_OUTBOUND_EMAILS_PER_HOUR || 100);
  const outboundQuota = checkRateLimit('outbound_email_hourly', maxHourlyOutbound, 60 * 60 * 1000);
  if (!outboundQuota.allowed) {
    throw Object.assign(new Error('Outbound email safety limit reached temporarily.'), { code: 'EMAIL_RATE_LIMIT' });
  }
  const resendApiKey = cleanEnvValue(process.env.RESEND_API_KEY) || cleanEnvValue(process.env.API_key) || cleanEnvValue(process.env.API_KEY);
  const fromEmail = formatSenderAddress(process.env.RESEND_FROM);
  const smtpConfig = getSmtpConfig();
  let resendError = null;

  // 0. Direct SMTP routing when preferred (e.g. external confirmations on @resend.dev sandbox)
  if (preferSmtp && smtpConfig.configured) {
    return sendViaSmtp({ to: recipient, replyTo: cleanReplyTo, subject: cleanSubject, html, text });
  }

  // 1. Resend API
  if (resendApiKey) {
    const payload = {
      from: fromEmail,
      to: [recipient],
      reply_to: cleanReplyTo || undefined,
      subject: cleanSubject,
      html,
      text
    };

    try {
      const headers = {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json'
      };
      if (idempotencyKey) {
        headers['Idempotency-Key'] = String(idempotencyKey).slice(0, 255);
      }
      const fetchOptions = {
        method: 'POST',
        headers,
        body: JSON.stringify(payload)
      };
      if (typeof AbortSignal?.timeout === 'function') {
        fetchOptions.signal = AbortSignal.timeout(Math.max(1000, Number(timeoutMs) || 10000));
      }

      const res = await fetch('https://api.resend.com/emails', fetchOptions);
      const data = await res.json().catch(() => ({}));

      if (res.ok && data.id) {
        return {
          provider: 'resend',
          id: data.id
        };
      }

      const providerMsg = redactSecrets(data.message || data.error || `Resend delivery failed with status ${res.status}`);
      console.error('[v0] Resend rejected an email request:', res.status, providerMsg);

      resendError = Object.assign(new Error(providerMsg), {
        statusCode: res.status,
        code: res.status === 401 || res.status === 403 ? 'EMAIL_AUTH_ERROR' : 'EMAIL_PROVIDER_ERROR'
      });
    } catch (err) {
      const isTimeout = err.name === 'TimeoutError' || err.name === 'AbortError' || /timed?\s*out/i.test(String(err.message || ''));
      const safeErr = redactSecrets(isTimeout ? 'Resend request timed out' : err.message);
      console.error('RESEND NETWORK ERROR:', safeErr);
      resendError = Object.assign(new Error(safeErr), { code: 'EMAIL_NETWORK_ERROR', isTimeout });
    }
  }

  // 2. SMTP / Nodemailer (Fallback only when Resend did not fail with an ambiguous timeout)
  if (smtpConfig.configured && !resendError?.isTimeout) {
    return sendViaSmtp({ to: recipient, replyTo: cleanReplyTo, subject: cleanSubject, html, text });
  }

  if (resendError) {
    throw resendError;
  }

  throw Object.assign(
    new Error('No email service configured. Please configure RESEND_API_KEY (or the existing API_key) or SMTP credentials in the project environment.'),
    { code: 'EMAIL_NOT_CONFIGURED' }
  );
}

async function sendOwnerWithFailover({ replyTo, subject, html, text, timeoutMs = 5500, idempotencyKey }) {
  const primaryOwner = sanitizeEmailHeader(cleanEnvValue(process.env.CONTACT_EMAIL) || BUSINESS_EMAIL);
  const backupOwner = sanitizeEmailHeader(cleanEnvValue(process.env.BACKUP_CONTACT_EMAIL) || BACKUP_BUSINESS_EMAIL);
  try {
    const primaryRes = await sendEmail({
      to: primaryOwner,
      replyTo,
      subject,
      html,
      text,
      timeoutMs,
      idempotencyKey
    });
    return { ...primaryRes, failoverUsed: false, recipient: primaryOwner };
  } catch (primaryErr) {
    const isAmbiguousTimeout = Boolean(
      primaryErr?.isTimeout ||
      /timed?\s*out|timeout|aborted/i.test(String(primaryErr?.message || ''))
    );
    if (isAmbiguousTimeout) {
      throw primaryErr;
    }
    if (!backupOwner || backupOwner.toLowerCase() === primaryOwner.toLowerCase()) {
      throw primaryErr;
    }
    const fromEmail = formatSenderAddress(process.env.RESEND_FROM);
    const isResendSandbox = fromEmail.toLowerCase().includes('@resend.dev');
    const smtpConfig = getSmtpConfig();
    if (isResendSandbox && !smtpConfig.configured) {
      throw primaryErr;
    }
    console.warn('[v0] Primary owner notification failed; attempting backup owner failover:', redactSecrets(primaryErr.message || ''));
    const backupRes = await sendEmail({
      to: backupOwner,
      replyTo,
      subject,
      html,
      text,
      timeoutMs,
      preferSmtp: isResendSandbox
    });
    return { ...backupRes, failoverUsed: true, recipient: backupOwner };
  }
}

async function sendBackupOwnerNotification({ referenceId, name, email, phone, company, subject, service, projectType, message, budget, timeline, websiteUrl, contactMethod, whatsapp, attachmentName, source, submittedAt }) {
  const backupOwner = sanitizeEmailHeader(cleanEnvValue(process.env.BACKUP_CONTACT_EMAIL) || BACKUP_BUSINESS_EMAIL);
  const primaryOwner = sanitizeEmailHeader(cleanEnvValue(process.env.CONTACT_EMAIL) || BUSINESS_EMAIL);
  if (!backupOwner || backupOwner.toLowerCase() === primaryOwner.toLowerCase()) {
    return { skipped: true, reason: 'No distinct backup owner address configured.' };
  }
  const siteUrl = getSafeSiteUrl();
  const clientName = sanitizeEmailHeader(String(name || 'Client').trim()) || 'Client';
  const serviceName = sanitizeEmailHeader(String(service || projectType || 'General Enquiry').trim()) || 'General Enquiry';
  const emailDetails = { referenceId, name, email, phone, company, subject, service, projectType, message, budget, timeline, websiteUrl, contactMethod, whatsapp, attachmentName, source, submittedAt };
  const html = buildContactEmailHtml({ ...emailDetails, siteUrl });
  const text = buildContactEmailText(emailDetails);
  const fromEmail = formatSenderAddress(process.env.RESEND_FROM);
  const isResendSandbox = fromEmail.toLowerCase().includes('@resend.dev');
  const res = await sendEmail({
    to: backupOwner,
    replyTo: email,
    subject: `🔴 New Project ALERT — ${clientName} | ${serviceName}`,
    html,
    text,
    preferSmtp: isResendSandbox
  });
  return { ...res, failoverUsed: true, recipient: backupOwner };
}

/**
 * Dispatch Contact Form admin notification email
 */
async function sendContactFormEmail({ referenceId, name, email, phone, company, subject, service, projectType, message, budget, timeline, websiteUrl, contactMethod, whatsapp, attachmentName, source, submittedAt }) {
  const siteUrl = getSafeSiteUrl();
  const clientName = sanitizeEmailHeader(String(name || 'Client').trim()) || 'Client';
  const serviceName = sanitizeEmailHeader(String(service || projectType || 'General Enquiry').trim()) || 'General Enquiry';
  const emailDetails = { referenceId, name, email, phone, company, subject, service, projectType, message, budget, timeline, websiteUrl, contactMethod, whatsapp, attachmentName, source, submittedAt };
  const html = buildContactEmailHtml({ ...emailDetails, siteUrl });
  const text = buildContactEmailText(emailDetails);
  return sendOwnerWithFailover({
    replyTo: email,
    subject: `🔴 New Project ALERT — ${clientName} | ${serviceName}`,
    html,
    text,
    idempotencyKey: referenceId ? `inquiry-${referenceId}-owner` : undefined
  });
}

async function sendClientConfirmationEmail({ referenceId, name, email, subject, service, message, budget, timeline }) {
  const siteUrl = getSafeSiteUrl();
  const supportCheck = canSendExternalConfirmation(email);
  if (!supportCheck.supported) {
    return { skipped: true, reason: supportCheck.reason };
  }
  const fromEmail = formatSenderAddress(process.env.RESEND_FROM);
  const isResendSandbox = fromEmail.toLowerCase().includes('@resend.dev');
  const contactEmail = cleanEnvValue(process.env.CONTACT_EMAIL).toLowerCase();
  const isOwnerRecipient = Boolean(contactEmail && String(email || '').trim().toLowerCase() === contactEmail);
  const html = buildClientConfirmationEmailHtml({ referenceId, name, subject, service, message, budget, timeline, siteUrl });
  const text = buildClientConfirmationEmailText({ referenceId, name, subject, service, message, budget, timeline, siteUrl });
  return sendEmail({
    to: email,
    replyTo: cleanEnvValue(process.env.CONTACT_EMAIL),
    subject: "We've received your enquiry | HXSN Digital Technologies",
    html,
    text,
    preferSmtp: isResendSandbox && !isOwnerRecipient,
    idempotencyKey: referenceId ? `inquiry-${referenceId}-client` : undefined
  });
}

async function sendNewsletterConfirmationEmail({ email, confirmationUrl, unsubscribeUrl }) {
  const siteUrl = getSafeSiteUrl();
  const safeEmail = escapeHtml(email);
  const safeConfirmationUrl = escapeHtml(confirmationUrl);
  const safeUnsubscribeUrl = escapeHtml(unsubscribeUrl);
  const bodyHtml = `
    <h1 style="margin:0 0 12px;color:#FFFFFF;font-size:22px;line-height:1.3;font-weight:700;">Confirm your subscription</h1>
    <p style="margin:0 0 20px;color:#B4B4BD;font-size:14px;line-height:1.65;">Confirm <strong style="color:#FFFFFF;">${safeEmail}</strong> to receive occasional portfolio updates, digital insights, and SEO notes from HXSN Digital Technologies.</p>
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:20px;">
      <tr>
        <td align="center" bgcolor="#FF3347" style="border-radius:8px;">
          <a href="${safeConfirmationUrl}" style="display:inline-block;padding:12px 20px;font-size:13px;font-weight:700;color:#FFFFFF;text-decoration:none;">Confirm Subscription</a>
        </td>
      </tr>
    </table>
    <p style="margin:0;font-size:12px;color:#B4B4BD;">If you did not request this, ignore this email or <a href="${safeUnsubscribeUrl}" style="color:#FF3347;text-decoration:none;">unsubscribe</a>.</p>`;

  return sendEmail({
    to: email,
    subject: 'Confirm your subscription | HXSN Digital Technologies',
    text: `Please confirm your HXSN Digital Technologies newsletter subscription: ${confirmationUrl}\n\nIf you did not request this, ignore this email. Unsubscribe: ${unsubscribeUrl}`,
    html: wrapEmailShell({
      title: 'Confirm your subscription | HXSN Digital Technologies',
      preheader: 'Confirm your newsletter subscription with HXSN Digital Technologies.',
      statusBadge: 'Subscription Confirmation',
      bodyHtml,
      footerNote: "You're receiving this email because you requested updates from HXSN Digital Technologies.",
      siteUrl
    })
  });
}

async function sendNewsletterOwnerNotification({ email }) {
  const siteUrl = getSafeSiteUrl();
  const safeEmail = escapeHtml(email);
  const bodyHtml = `
    <h1 style="margin:0 0 12px;color:#FFFFFF;font-size:22px;line-height:1.3;font-weight:700;">New Confirmed Subscriber</h1>
    <p style="margin:0 0 16px;color:#B4B4BD;font-size:14px;line-height:1.65;">A visitor confirmed their newsletter subscription from the portfolio website:</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#18181B;border:1px solid #29292E;border-radius:12px;">
      <tr>
        <td style="padding:16px 20px;">
          <a href="mailto:${safeEmail}" style="color:#FF3347;text-decoration:none;font-size:14px;font-weight:600;">${safeEmail}</a>
        </td>
      </tr>
    </table>`;

  return sendOwnerWithFailover({
    subject: `Confirmed newsletter subscriber | ${email}`,
    text: `A visitor confirmed the HXSN Digital Technologies newsletter subscription: ${email}`,
    html: wrapEmailShell({
      title: 'Confirmed Newsletter Subscriber | HXSN Digital Technologies',
      preheader: `New confirmed subscriber: ${email}`,
      statusBadge: 'Subscriber Confirmed',
      bodyHtml,
      footerNote: 'Admin notification from HXSN Digital Technologies.',
      siteUrl
    })
  });
}

/**
 * Dispatch Private AI Lead Notification to Hasnain
 */
async function sendPrivateLeadAlert({ name, email, service, projectType, requirements, timeline, summary, priority, recommendedAction, timeoutMs = 10000 }) {
  const siteUrl = getSafeSiteUrl();
  const html = buildAiLeadEmailHtml({
    name,
    email,
    service,
    projectType,
    requirements,
    timeline,
    summary,
    priority,
    recommendedAction,
    siteUrl
  });
  const emailSubject = `New Client Lead — HXSN Assistant: ${service || 'Project Inquiry'}`;

  return await sendOwnerWithFailover({
    replyTo: email || undefined,
    subject: emailSubject,
    html,
    timeoutMs
  });
}

module.exports = {
  sendEmail,
  sendContactFormEmail,
  sendClientConfirmationEmail,
  canSendExternalConfirmation,
  sendPrivateLeadAlert,
  sendNewsletterConfirmationEmail,
  sendNewsletterOwnerNotification,
  buildContactEmailHtml,
  buildContactEmailText,
  buildClientConfirmationEmailHtml,
  buildClientConfirmationEmailText,
  buildAiLeadEmailHtml,
  formatSubmittedTimestamp,
  formatWhatsAppUrl,
  formatSenderAddress,
  verifySmtpConnection,
  sendBackupOwnerNotification
};
