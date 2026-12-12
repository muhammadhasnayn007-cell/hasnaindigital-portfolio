// Email Delivery Engine for Hasnain Digital Marketer
// Supports Resend API and standard SMTP with inline CSS templates and CID logo attachments.
const fs = require('fs');
const path = require('path');
const { escapeHtml, isAllowedExternalUrl, redactSecrets } = require('./security');

const LINKEDIN_URL = 'https://www.linkedin.com/in/muhammadhasnayn007';

function cleanEnvValue(value) {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
}

function sanitizeEmailHeader(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function canSendExternalConfirmation(recipientEmail) {
  const smtpConfigured = Boolean(cleanEnvValue(process.env.SMTP_HOST) && cleanEnvValue(process.env.SMTP_USER) && cleanEnvValue(process.env.SMTP_PASS));
  if (smtpConfigured) return { supported: true, reason: null };
  const fromEmail = cleanEnvValue(process.env.RESEND_FROM) || 'H.X.S.N Digital Technologies <onboarding@resend.dev>';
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

// Fallback embedded base64 logo
const FALLBACK_LOGO_BASE64 = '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';

function getLogoAttachment() {
  try {
    const localLogoPath = path.join(process.cwd(), 'images', 'logo.png');
    if (fs.existsSync(localLogoPath)) {
      const buffer = fs.readFileSync(localLogoPath);
      return {
        filename: 'hasnain-logo.png',
        content: buffer,
        base64: buffer.toString('base64'),
        cid: 'hasnain_logo'
      };
    }
  } catch (err) {
    // Fallback if filesystem access is restricted in serverless
  }

  return {
    filename: 'hasnain-logo.png',
    content: Buffer.from(FALLBACK_LOGO_BASE64, 'base64'),
    base64: FALLBACK_LOGO_BASE64,
    cid: 'hasnain_logo'
  };
}

/**
 * Builds the premium branded dark-mode Contact Form HTML email for H.X.S.N Digital Technologies.
 */
function buildContactEmailHtml({
  referenceId,
  name,
  email,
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
  const publicLogoUrl = `${baseUrl}/images/logo.png`;
  const clientName = safe(name);
  const clientEmail = safe(email);
  const clientCompany = safe(company);
  const inquirySubject = safe(subject);
  const requestedService = safe(service);
  const requestedType = safe(projectType);
  const projectMessage = safe(message);
  const safeWebsiteUrl = isAllowedExternalUrl(websiteUrl) ? websiteUrl : '';
  const formattedDate = submittedAt || new Date().toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short', timeZone: 'UTC' }) + ' (UTC)';
  const replySubject = encodeURIComponent(`Re: ${inquirySubject || requestedService || 'Your Project Enquiry'}${referenceId ? ` [${referenceId}]` : ''}`);
  const replyHref = clientEmail ? `mailto:${encodeURIComponent(clientEmail)}?subject=${replySubject}` : '';

  const infoRow = (label, value, options = {}) => {
    const raw = safe(value);
    if (!raw) return '';
    let content = escapeHtml(raw);
    if (options.mailto) {
      content = `<a href="mailto:${escapeHtml(raw)}" style="color:#ff5e6a;text-decoration:none;font-weight:700;">${escapeHtml(raw)}</a>`;
    } else if (options.url) {
      content = `<a href="${escapeHtml(raw)}" target="_blank" rel="noopener noreferrer" style="color:#ff5e6a;text-decoration:none;font-weight:600;">${escapeHtml(raw)}</a>`;
    }
    return `<tr>
      <td style="padding:11px 0;border-bottom:1px solid #241c1f;font-size:11px;text-transform:uppercase;letter-spacing:1.1px;color:#9c8f93;font-weight:700;width:36%;vertical-align:top;">${escapeHtml(label)}</td>
      <td style="padding:11px 0;border-bottom:1px solid #241c1f;font-size:14px;line-height:1.5;color:#f5f0f1;font-weight:600;word-break:break-word;">${content}</td>
    </tr>`;
  };

  const detailRows = [
    infoRow('Enquiry Reference', referenceId),
    infoRow('Client Name', clientName),
    infoRow('Client Email', clientEmail, { mailto: true }),
    infoRow('Company / Org', clientCompany),
    infoRow('Selected Service', requestedService),
    requestedType && requestedType !== requestedService ? infoRow('Project Type', requestedType) : '',
    infoRow('Subject', inquirySubject),
    infoRow('Estimated Budget', budget),
    infoRow('Expected Timeline', timeline),
    infoRow('Preferred Contact', whatsapp ? `${contactMethod || 'WhatsApp'} — ${whatsapp}` : contactMethod),
    safeWebsiteUrl ? infoRow('Website URL', safeWebsiteUrl, { url: true }) : '',
    infoRow('Attachment', attachmentName),
    infoRow('Enquiry Source', source || 'Portfolio Contact Form'),
    infoRow('Submitted', formattedDate)
  ].filter(Boolean).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="dark light">
  <meta name="supported-color-schemes" content="dark light">
  <title>New Project Enquiry | H.X.S.N Digital Technologies</title>
</head>
<body style="margin:0;padding:24px 12px;background-color:#070506;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#f5f0f1;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">New project enquiry${requestedService ? ` for ${escapeHtml(requestedService)}` : ''} from ${escapeHtml(clientName || 'a visitor')}${referenceId ? ` (${escapeHtml(referenceId)})` : ''}.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:640px;margin:0 auto;background-color:#120e10;border:1px solid #2b2125;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="padding:26px 30px;background-color:#0c090a;border-bottom:3px solid #e3131b;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td style="vertical-align:middle;width:60px;">
              <img src="${escapeHtml(publicLogoUrl)}" alt="H.X.S.N Digital Technologies Logo" width="48" height="48" style="display:block;border-radius:10px;border:1px solid #3a272b;background-color:#070506;">
            </td>
            <td style="vertical-align:middle;padding-left:14px;">
              <strong style="display:block;color:#ffffff;font-size:15px;letter-spacing:1.3px;text-transform:uppercase;">H.X.S.N Digital Technologies</strong>
              <span style="display:block;margin-top:4px;color:#ff5e6a;font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;">Project Enquiry Notification</span>
            </td>
          </tr>
        </table>
      </td>
    </tr>

    <tr>
      <td style="padding:30px;">
        <p style="margin:0 0 8px;color:#ff5e6a;font-size:11px;font-weight:800;letter-spacing:1.4px;text-transform:uppercase;">New Incoming Lead</p>
        <h1 style="margin:0 0 12px;color:#ffffff;font-size:24px;line-height:1.25;font-weight:800;">New Project Enquiry Received</h1>
        <p style="margin:0 0 22px;color:#c9bfc2;font-size:14px;line-height:1.65;">A prospective client submitted an enquiry through your portfolio. Review the structured brief below and reply directly to start the conversation.</p>

        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:22px;background-color:#1a1316;border:1px solid #342429;border-radius:12px;">
          <tr>
            <td style="padding:16px 18px;">
              <span style="display:block;font-size:10px;text-transform:uppercase;letter-spacing:1.2px;color:#9c8f93;font-weight:700;">Selected Service</span>
              <strong style="display:block;margin-top:4px;font-size:17px;color:#ff5e6a;">${escapeHtml(requestedService || 'General Project')}</strong>
            </td>
            ${referenceId ? `<td align="right" style="padding:16px 18px;vertical-align:middle;">
              <span style="display:inline-block;padding:5px 10px;border-radius:999px;background-color:#26181c;border:1px solid #4a262d;color:#ffd2d6;font-size:11px;font-weight:700;letter-spacing:0.6px;">${escapeHtml(referenceId)}</span>
            </td>` : ''}
          </tr>
        </table>

        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:24px;border-collapse:collapse;">
          ${detailRows}
        </table>

        <div style="padding:20px;background-color:#0b0809;border:1px solid #2b2125;border-left:4px solid #e3131b;border-radius:10px;margin-bottom:26px;">
          <p style="margin:0 0 8px;font-size:11px;text-transform:uppercase;letter-spacing:1.4px;color:#ff5e6a;font-weight:800;">Complete Project Description</p>
          <div style="font-size:14px;line-height:1.7;color:#f5f0f1;white-space:pre-wrap;word-break:break-word;">${escapeHtml(projectMessage)}</div>
        </div>

        ${replyHref ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:26px;">
          <tr>
            <td align="center" bgcolor="#e3131b" style="border-radius:10px;">
              <a href="${escapeHtml(replyHref)}" style="display:inline-block;padding:13px 24px;font-size:13px;font-weight:700;color:#ffffff;text-decoration:none;letter-spacing:0.6px;text-transform:uppercase;">Reply to Client</a>
            </td>
          </tr>
        </table>` : ''}

        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #261d21;padding-top:18px;">
          <tr>
            <td align="left" style="vertical-align:middle;">
              <strong style="display:block;font-size:13px;color:#ffffff;">H.X.S.N Digital Technologies</strong>
              <span style="display:block;font-size:12px;color:#9c8f93;margin-top:3px;">Web Development &bull; Python Automation &bull; UI/UX &bull; Technical SEO</span>
              <span style="display:block;font-size:12px;margin-top:8px;">
                <a href="${escapeHtml(baseUrl)}/" target="_blank" rel="noopener noreferrer" style="color:#ff5e6a;text-decoration:none;font-weight:600;">Visit Portfolio</a>
                &nbsp;&bull;&nbsp;
                <a href="${LINKEDIN_URL}" target="_blank" rel="noopener noreferrer" style="color:#ff5e6a;text-decoration:none;font-weight:600;">LinkedIn</a>
              </span>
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
 * Builds the Private AI Lead Notification HTML email for Hasnain.
 * Dispatched confidentially when a visitor has a qualified project inquiry with HXSN Assistant.
 */
function buildAiLeadEmailHtml({ name, email, service, projectType, requirements, timeline, summary, priority, recommendedAction, siteUrl }) {
  const publicLogoUrl = `${siteUrl.replace(/\/+$/, '')}/images/logo.png`;
  const formattedDate = new Date().toLocaleString('en-US', {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone: 'UTC'
  }) + ' (UTC)';

  const priorityColor = priority === 'High-Priority Lead' ? '#ff3344' : '#48c78e';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>New Client Lead &mdash; HXSN Assistant</title>
</head>
<body style="margin:0;padding:28px 14px;background-color:#070506;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#f0ece8;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:620px;margin:0 auto;background-color:#120e10;border:1px solid #292124;border-radius:18px;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,0.65);">
    <!-- Private Banner Header -->
    <tr>
      <td style="padding:28px 32px;background:linear-gradient(135deg,#24161a 0%,#150e11 100%);border-bottom:1px solid #2d2024;">
        <span style="display:inline-block;padding:4px 12px;background:rgba(227,19,27,0.18);border:1px solid rgba(227,19,27,0.45);border-radius:999px;font-size:11px;font-weight:700;color:#ff4d5a;letter-spacing:1.2px;text-transform:uppercase;">Private Lead Alert &bull; HXSN Assistant</span>
        <h1 style="margin:12px 0 0 0;font-size:22px;line-height:1.3;font-weight:700;color:#ffffff;">New Client Lead Detected</h1>
      </td>
    </tr>

    <!-- Body content -->
    <tr>
      <td style="padding:32px;">
        <div style="display:inline-block;padding:5px 12px;border-radius:6px;background-color:rgba(255,255,255,0.06);border:1px solid ${priorityColor};font-size:12px;font-weight:700;color:${priorityColor};margin-bottom:20px;">
          Lead Priority: ${escapeHtml(priority || 'Qualified Lead')}
        </div>

        <!-- Client & Inquiry Summary -->
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:24px;border-collapse:collapse;">
          <tr>
            <td style="padding:10px 0;border-bottom:1px solid #1e171a;font-size:11px;text-transform:uppercase;letter-spacing:1.2px;color:#8f8280;font-weight:700;width:130px;">Client Name</td>
            <td style="padding:10px 0;border-bottom:1px solid #1e171a;font-size:15px;color:#ffffff;font-weight:600;">${escapeHtml(name || 'Not provided yet')}</td>
          </tr>
          <tr>
            <td style="padding:10px 0;border-bottom:1px solid #1e171a;font-size:11px;text-transform:uppercase;letter-spacing:1.2px;color:#8f8280;font-weight:700;">Client Email</td>
            <td style="padding:10px 0;border-bottom:1px solid #1e171a;font-size:15px;color:#ff4d5a;">
              ${email ? `<a href="mailto:${escapeHtml(email)}" style="color:#ff4d5a;text-decoration:none;font-weight:600;">${escapeHtml(email)}</a>` : '<span style="color:#8f8280;">Pending handoff to contact form</span>'}
            </td>
          </tr>
          <tr>
            <td style="padding:10px 0;border-bottom:1px solid #1e171a;font-size:11px;text-transform:uppercase;letter-spacing:1.2px;color:#8f8280;font-weight:700;">Interested Service</td>
            <td style="padding:10px 0;border-bottom:1px solid #1e171a;font-size:15px;color:#ffffff;font-weight:500;">${escapeHtml(service || 'General Project')}</td>
          </tr>
          <tr>
            <td style="padding:10px 0;border-bottom:1px solid #1e171a;font-size:11px;text-transform:uppercase;letter-spacing:1.2px;color:#8f8280;font-weight:700;">Project Type</td>
            <td style="padding:10px 0;border-bottom:1px solid #1e171a;font-size:15px;color:#d5ccc6;">${escapeHtml(projectType || 'Custom Inquiry')}</td>
          </tr>
          <tr>
            <td style="padding:10px 0;border-bottom:1px solid #1e171a;font-size:11px;text-transform:uppercase;letter-spacing:1.2px;color:#8f8280;font-weight:700;">Timeline</td>
            <td style="padding:10px 0;border-bottom:1px solid #1e171a;font-size:14px;color:#d5ccc6;">${escapeHtml(timeline || 'Flexible / Not stated')}</td>
          </tr>
          <tr>
            <td style="padding:10px 0;border-bottom:1px solid #1e171a;font-size:11px;text-transform:uppercase;letter-spacing:1.2px;color:#8f8280;font-weight:700;">Detected At</td>
            <td style="padding:10px 0;border-bottom:1px solid #1e171a;font-size:13px;color:#a89f9b;">${formattedDate}</td>
          </tr>
        </table>

        <!-- AI Assistant Summary Box -->
        <div style="padding:20px;background-color:#0b0809;border:1px solid #2a1f23;border-radius:12px;margin-bottom:20px;">
          <p style="margin:0 0 8px 0;font-size:11px;text-transform:uppercase;letter-spacing:1.5px;color:#ff4d5a;font-weight:700;">AI Conversation Summary</p>
          <p style="margin:0;font-size:14px;line-height:1.65;color:#e8e0da;">${escapeHtml(summary || requirements || 'Client initiated inquiry via Hasnain\'s Assistant.')}</p>
        </div>

        <!-- Recommended Action Box -->
        <div style="padding:16px 20px;background-color:rgba(72,199,142,0.08);border:1px solid rgba(72,199,142,0.3);border-radius:12px;margin-bottom:32px;">
          <p style="margin:0 0 4px 0;font-size:11px;text-transform:uppercase;letter-spacing:1.2px;color:#48c78e;font-weight:700;">Recommended Next Step</p>
          <p style="margin:0;font-size:13px;color:#d5f3e4;">${escapeHtml(recommendedAction || 'Review client requirements and reach out directly or await contact form submission.')}</p>
        </div>

        <!-- Footer table with logo at bottom-right -->
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #261d21;padding-top:22px;">
          <tr>
            <td align="left" style="vertical-align:middle;">
              <strong style="display:block;font-size:13px;color:#ffffff;letter-spacing:0.5px;">HXSN Assistant</strong>
              <span style="display:block;font-size:11px;color:#7e7472;margin-top:2px;">Private Lead Qualification System</span>
            </td>
            <td align="right" style="vertical-align:middle;text-align:right;">
              <a href="${siteUrl}" target="_blank" style="display:inline-block;text-decoration:none;">
                <img src="cid:hasnain_logo" onerror="this.onerror=null;this.src='${publicLogoUrl}';" alt="H.X.S.N Digital Technologies Logo" width="48" height="48" style="display:block;border-radius:10px;border:1px solid #3d272b;background-color:#0a0809;" />
              </a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildContactEmailText({ referenceId, name, email, company, subject, service, projectType, message, budget, timeline, websiteUrl, contactMethod, whatsapp, attachmentName, source }) {
  const fields = [
    ['Inquiry reference', referenceId],
    ['Client name', name],
    ['Email address', email],
    ['Company', company],
    ['Service requested', service],
    projectType && projectType !== service ? ['Project type', projectType] : null,
    ['Subject', subject],
    ['Budget', budget],
    ['Timeline', timeline],
    ['Contact method', whatsapp ? `${contactMethod || 'WhatsApp'} — ${whatsapp}` : contactMethod],
    ['Website', websiteUrl],
    ['Attachment', attachmentName],
    ['Source', source || 'Portfolio Contact Form']
  ]
    .filter(item => Array.isArray(item) && item[1] != null && String(item[1]).trim() !== '')
    .map(([label, value]) => `${label}: ${String(value).trim()}`);
  return ['New Project Enquiry | H.X.S.N Digital Technologies', '', ...fields, '', 'Client message:', String(message || '').trim()].join('\n');
}

function buildClientConfirmationEmailHtml({ referenceId, name, subject, service, message, budget, timeline, siteUrl }) {
  const baseUrl = (siteUrl || getSafeSiteUrl()).replace(/\/+$/, '');
  const publicLogoUrl = `${baseUrl}/images/logo.png`;
  const clientName = String(name || 'there').trim();
  const rows = [
    referenceId && `<tr><td style="padding:9px 0;border-bottom:1px solid #241c1f;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#9c8f93;width:36%;">Reference ID</td><td style="padding:9px 0;border-bottom:1px solid #241c1f;font-size:14px;color:#ffffff;font-weight:700;">${escapeHtml(referenceId)}</td></tr>`,
    service && `<tr><td style="padding:9px 0;border-bottom:1px solid #241c1f;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#9c8f93;width:36%;">Service</td><td style="padding:9px 0;border-bottom:1px solid #241c1f;font-size:14px;color:#ff5e6a;font-weight:700;">${escapeHtml(service)}</td></tr>`,
    subject && `<tr><td style="padding:9px 0;border-bottom:1px solid #241c1f;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#9c8f93;width:36%;">Subject</td><td style="padding:9px 0;border-bottom:1px solid #241c1f;font-size:14px;color:#f5f0f1;">${escapeHtml(subject)}</td></tr>`,
    budget && `<tr><td style="padding:9px 0;border-bottom:1px solid #241c1f;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#9c8f93;width:36%;">Budget</td><td style="padding:9px 0;border-bottom:1px solid #241c1f;font-size:14px;color:#f5f0f1;">${escapeHtml(budget)}</td></tr>`,
    timeline && `<tr><td style="padding:9px 0;border-bottom:1px solid #241c1f;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#9c8f93;width:36%;">Timeline</td><td style="padding:9px 0;border-bottom:1px solid #241c1f;font-size:14px;color:#f5f0f1;">${escapeHtml(timeline)}</td></tr>`
  ].filter(Boolean).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="dark light">
  <title>Enquiry Received | H.X.S.N Digital Technologies</title>
</head>
<body style="margin:0;padding:24px 12px;background-color:#070506;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#f5f0f1;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:620px;margin:0 auto;background-color:#120e10;border:1px solid #2b2125;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="padding:24px 28px;background-color:#0c090a;border-bottom:3px solid #e3131b;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td style="vertical-align:middle;width:54px;">
              <img src="${escapeHtml(publicLogoUrl)}" alt="H.X.S.N Digital Technologies Logo" width="44" height="44" style="display:block;border-radius:10px;border:1px solid #3a272b;background-color:#070506;">
            </td>
            <td style="vertical-align:middle;padding-left:14px;">
              <strong style="display:block;color:#ffffff;font-size:15px;letter-spacing:1.2px;text-transform:uppercase;">H.X.S.N Digital Technologies</strong>
              <span style="display:block;margin-top:3px;color:#ff5e6a;font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;">Enquiry Confirmation</span>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:28px;">
        <h1 style="margin:0 0 12px;color:#ffffff;font-size:22px;line-height:1.3;font-weight:800;">Thank you, ${escapeHtml(clientName)}.</h1>
        <p style="margin:0 0 20px;color:#c9bfc2;font-size:14px;line-height:1.65;">Your project enquiry has been saved with H.X.S.N Digital Technologies. Below is a summary of what you submitted for your records.</p>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:20px;border-collapse:collapse;">
          ${rows}
        </table>
        ${message ? `<div style="padding:16px 18px;background-color:#0b0809;border:1px solid #2b2125;border-left:4px solid #e3131b;border-radius:10px;margin-bottom:22px;">
          <p style="margin:0 0 6px;font-size:11px;text-transform:uppercase;letter-spacing:1.2px;color:#ff5e6a;font-weight:700;">Your Project Summary</p>
          <div style="font-size:13px;line-height:1.65;color:#e9e1e3;white-space:pre-wrap;word-break:break-word;">${escapeHtml(String(message).trim())}</div>
        </div>` : ''}
        <p style="margin:0 0 22px;color:#c9bfc2;font-size:14px;line-height:1.65;"><strong>Next steps:</strong> Muhammad Hasnain will review your project goals and requirements and follow up via your preferred contact method with practical questions or proposed next steps.</p>
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:24px;">
          <tr>
            <td align="center" bgcolor="#e3131b" style="border-radius:10px;">
              <a href="${escapeHtml(baseUrl)}/" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 22px;font-size:12px;font-weight:700;color:#ffffff;text-decoration:none;letter-spacing:0.6px;text-transform:uppercase;">Visit Portfolio</a>
            </td>
            <td style="width:12px;"></td>
            <td align="center" style="border-radius:10px;border:1px solid #3c2f34;">
              <a href="${LINKEDIN_URL}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 20px;font-size:12px;font-weight:700;color:#f5f0f1;text-decoration:none;letter-spacing:0.5px;">Connect on LinkedIn</a>
            </td>
          </tr>
        </table>
        <p style="margin:0;padding-top:16px;border-top:1px solid #261d21;font-size:12px;color:#8f8286;">H.X.S.N Digital Technologies &bull; <a href="${escapeHtml(baseUrl)}/" style="color:#ff5e6a;text-decoration:none;">${escapeHtml(baseUrl)}/</a></p>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildClientConfirmationEmailText({ referenceId, name, subject, service, message, siteUrl }) {
  const baseUrl = (siteUrl || getSafeSiteUrl()).replace(/\/+$/, '');
  return [
    `Thank you, ${String(name || 'there').trim()}.`,
    'Your project enquiry has been saved with H.X.S.N Digital Technologies.',
    '',
    referenceId ? `Reference ID: ${referenceId}` : null,
    service ? `Service: ${service}` : null,
    subject ? `Subject: ${subject}` : null,
    '',
    message ? `Your Project Summary:\n${String(message).trim()}` : null,
    '',
    'Next steps: Muhammad Hasnain will review your requirements and follow up via your preferred contact method.',
    `Portfolio: ${baseUrl}/`,
    `LinkedIn: ${LINKEDIN_URL}`
  ].filter(Boolean).join('\n');
}

/**
 * Sends an email using either Resend API or SMTP (Nodemailer)
 */
async function sendEmail({ to, replyTo, subject, html, text, timeoutMs = 10000 }) {
  const recipient = sanitizeEmailHeader((typeof to === 'string' && to.trim()) ? to.trim() : cleanEnvValue(process.env.CONTACT_EMAIL));
  const cleanSubject = sanitizeEmailHeader(subject);
  const cleanReplyTo = sanitizeEmailHeader(replyTo);
  if (!recipient) throw new Error('Email recipient is not configured. Set CONTACT_EMAIL or pass an explicit recipient.');
  // Keep legacy fallback keys supported while preferring cleaned RESEND_API_KEY.
  const resendApiKey = cleanEnvValue(process.env.RESEND_API_KEY) || cleanEnvValue(process.env.API_key) || cleanEnvValue(process.env.API_KEY);
  const fromEmail = cleanEnvValue(process.env.RESEND_FROM) || 'H.X.S.N Digital Technologies <onboarding@resend.dev>';
  const logo = getLogoAttachment();
  let resendError = null;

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
      const fetchOptions = {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json'
        },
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
      const safeErr = redactSecrets(err.name === 'TimeoutError' ? 'Resend request timed out' : err.message);
      console.error('RESEND NETWORK ERROR:', safeErr);
      resendError = Object.assign(new Error(safeErr), { code: 'EMAIL_NETWORK_ERROR' });
    }
  }

  // 2. SMTP / Nodemailer (Fallback if Resend failed or not configured)
  const smtpHost = cleanEnvValue(process.env.SMTP_HOST);
  const smtpUser = cleanEnvValue(process.env.SMTP_USER);
  const smtpPass = cleanEnvValue(process.env.SMTP_PASS);
  if (smtpHost && smtpUser && smtpPass) {
    const nodemailer = require('nodemailer');
    const smtpPort = Number(cleanEnvValue(process.env.SMTP_PORT)) || 465;
    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: (cleanEnvValue(process.env.SMTP_SECURE) === 'true') || smtpPort === 465,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
      auth: {
        user: smtpUser,
        pass: smtpPass
      }
    });

    const info = await transporter.sendMail({
      from: `"H.X.S.N Digital Technologies" <${smtpUser}>`,
      to: recipient,
      replyTo: cleanReplyTo || undefined,
      subject: cleanSubject,
      html,
      text
    });

    if (info?.messageId) {
      return { provider: 'smtp', id: info.messageId };
    }
    throw Object.assign(new Error('SMTP server did not return a message ID.'), { code: 'EMAIL_PROVIDER_ERROR' });
  }

  if (resendError) {
    throw resendError;
  }

  throw Object.assign(
    new Error('No email service configured. Please configure RESEND_API_KEY (or the existing API_key) or SMTP credentials in the project environment.'),
    { code: 'EMAIL_NOT_CONFIGURED' }
  );
}

/**
 * Dispatch Contact Form admin notification email
 */
async function sendContactFormEmail({ referenceId, name, email, company, subject, service, projectType, message, budget, timeline, websiteUrl, contactMethod, whatsapp, attachmentName, source }) {
  const siteUrl = getSafeSiteUrl();
  const emailDetails = { referenceId, name, email, company, subject, service, projectType, message, budget, timeline, websiteUrl, contactMethod, whatsapp, attachmentName, source };
  const html = buildContactEmailHtml({ ...emailDetails, siteUrl });
  const text = buildContactEmailText(emailDetails);
  return sendEmail({
    to: cleanEnvValue(process.env.CONTACT_EMAIL),
    replyTo: email,
    subject: `New Project Enquiry | H.X.S.N Digital Technologies${referenceId ? ` [${referenceId}]` : ''}`,
    html,
    text
  });
}

async function sendClientConfirmationEmail({ referenceId, name, email, subject, service, message, budget, timeline }) {
  const siteUrl = getSafeSiteUrl();
  const supportCheck = canSendExternalConfirmation(email);
  if (!supportCheck.supported) {
    return { skipped: true, reason: supportCheck.reason };
  }
  const html = buildClientConfirmationEmailHtml({ referenceId, name, subject, service, message, budget, timeline, siteUrl });
  const text = buildClientConfirmationEmailText({ referenceId, name, subject, service, message, siteUrl });
  return sendEmail({
    to: email,
    replyTo: cleanEnvValue(process.env.CONTACT_EMAIL),
    subject: `Enquiry Received${referenceId ? ` [${referenceId}]` : ''} | H.X.S.N Digital Technologies`,
    html,
    text
  });
}

async function sendNewsletterConfirmationEmail({ email, confirmationUrl, unsubscribeUrl }) {
  const safeEmail = escapeHtml(email);
  const safeConfirmationUrl = escapeHtml(confirmationUrl);
  const safeUnsubscribeUrl = escapeHtml(unsubscribeUrl);
  return sendEmail({
    to: email,
    subject: 'Confirm your H.X.S.N newsletter subscription',
    text: `Please confirm your H.X.S.N newsletter subscription: ${confirmationUrl}\n\nIf you did not request this, ignore this email. Unsubscribe: ${unsubscribeUrl}`,
    html: `<div style="font-family:Arial,sans-serif;max-width:560px;padding:28px;border:1px solid #ded9d5;border-radius:16px;color:#241f1d"><p style="color:#d71920;font-weight:700;letter-spacing:1px">H.X.S.N NEWSLETTER</p><h2>Confirm your subscription</h2><p>Confirm <strong>${safeEmail}</strong> to receive occasional portfolio updates, digital insights and SEO notes.</p><p><a href="${safeConfirmationUrl}" style="display:inline-block;background:#d71920;color:#fff;padding:13px 18px;border-radius:7px;text-decoration:none">Confirm subscription</a></p><p style="font-size:12px;color:#6b625d">If you did not request this, ignore this email. <a href="${safeUnsubscribeUrl}">Unsubscribe</a></p></div>`
  });
}

async function sendNewsletterOwnerNotification({ email }) {
  const safeEmail = escapeHtml(email);
  return sendEmail({
    to: process.env.CONTACT_EMAIL,
    subject: `Confirmed newsletter subscriber | ${email}`,
    text: `A visitor confirmed the H.X.S.N newsletter subscription: ${email}`,
    html: `<div style="font-family:Arial,sans-serif;max-width:560px;padding:28px;border:1px solid #ded9d5;border-radius:16px;color:#241f1d"><p style="color:#d71920;font-weight:700;letter-spacing:1px">NEWSLETTER SUBSCRIPTION</p><h2>New confirmed subscriber</h2><p><a href="mailto:${safeEmail}">${safeEmail}</a> confirmed the newsletter from the portfolio footer.</p></div>`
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

  return await sendEmail({
    to: process.env.CONTACT_EMAIL || 'muhammadhasnayn007@gmail.com',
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
  buildAiLeadEmailHtml
};
