const { authenticate } = require('../../api/admin-auth');
const { getSupabaseAdmin } = require('../supabase-server');
const { isValidEmail } = require('../security');
const { retryInquiryNotification } = require('../contact-submission');
const { getDashboardResetAt, setDashboardResetAt } = require('../dashboard-reset');
const { recordSecurityEvent } = require('../security-monitor');

const AVAILABILITY_LABELS = {
  available: 'Available for Projects',
  limited: 'Limited Availability',
  booked: 'Currently Booked',
  unavailable: 'Unavailable'
};

const DEFAULT_SETTINGS = {
  id: 'default',
  display_name: 'Muhammad Hasnain',
  brand_name: 'HXSN Digital Technologies',
  title: 'Digital Marketer & Web Developer',
  bio: 'Founder of HXSN Digital Technologies. Providing digital marketing, technical SEO, web development, UI/UX design, and Python automation.',
  location: 'Pakistan',
  avatar_url: '/images/hasnain-photo-640.webp',
  contact_email: 'muhammadhasnayn007@gmail.com',
  contact_phone: '',
  social_links: {
    linkedin: 'https://www.linkedin.com/in/muhammadhasnayn007',
    website: 'https://hasnaindigital-portfolio.vercel.app/'
  },
  availability_status: 'available'
};

function isMissingTableError(err) {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return code === '42P01' || code === 'PGRST205' || msg.includes('does not exist') || msg.includes('could not find the table');
}

function cleanStr(val, max = 300) {
  return typeof val === 'string' ? val.trim().slice(0, max) : '';
}

function genCode(prefix) {
  return `${prefix}-${new Date().getUTCFullYear()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

async function handleClients(req, res) {
  const auth = await authenticate(req);
  if (!auth) return res.status(401).json({ success: false, error: 'Administrator authentication required.' });

  try {
    if (req.method === 'GET') {
      const search = cleanStr(req.query?.search, 100).replace(/[%_,]/g, ' ');
      const status = cleanStr(req.query?.status, 30);
      const isHistory = req.query?.history === '1';
      const resetAt = await getDashboardResetAt(auth.admin);
      let q = auth.admin.from('clients').select('*').order('created_at', { ascending: false }).limit(200);
      if (resetAt) q = isHistory ? q.lt('created_at', resetAt) : q.gte('created_at', resetAt);
      if (status && ['active', 'inactive', 'archived'].includes(status)) q = q.eq('status', status);
      if (search) q = q.or(`full_name.ilike.%${search}%,email.ilike.%${search}%,company.ilike.%${search}%,client_code.ilike.%${search}%`);
      const { data, error } = await q;
      if (error) {
        if (isMissingTableError(error)) return res.status(200).json({ success: true, clients: [], schemaReady: false });
        throw error;
      }
      return res.status(200).json({ success: true, clients: data || [], schemaReady: true });
    }

    if (req.method === 'POST') {
      const fullName = cleanStr(req.body?.full_name, 120);
      const email = cleanStr(req.body?.email, 160).toLowerCase();
      const sourceInquiryId = cleanStr(req.body?.source_inquiry_id, 64) || null;
      if (!fullName || !isValidEmail(email)) {
        return res.status(400).json({ success: false, error: 'Valid client name and email are required.' });
      }
      const { data: existing, error: exErr } = await auth.admin
        .from('clients')
        .select('id, client_code, full_name, email')
        .or(sourceInquiryId ? `source_inquiry_id.eq.${sourceInquiryId},email.ilike.${email}` : `email.ilike.${email}`)
        .neq('status', 'archived')
        .limit(1);
      if (exErr) {
        if (isMissingTableError(exErr)) return res.status(503).json({ success: false, schemaReady: false, error: 'Clients table migration pending in Supabase.' });
        throw exErr;
      }
      if (existing && existing.length) {
        return res.status(409).json({ success: false, error: `Client already exists (${existing[0].client_code}).`, client: existing[0] });
      }
      const services = Array.isArray(req.body?.associated_services)
        ? req.body.associated_services.map((s) => cleanStr(s, 80)).filter(Boolean).slice(0, 10)
        : (cleanStr(req.body?.service, 80) ? [cleanStr(req.body.service, 80)] : []);

      const payload = {
        client_code: genCode('CL'),
        full_name: fullName,
        email,
        phone: cleanStr(req.body?.phone, 40) || null,
        company: cleanStr(req.body?.company, 120) || null,
        country: cleanStr(req.body?.country, 80) || null,
        associated_services: services,
        status: ['active', 'inactive'].includes(req.body?.status) ? req.body.status : 'active',
        private_notes: cleanStr(req.body?.private_notes, 4000) || null,
        source_inquiry_id: sourceInquiryId,
        last_contact_at: new Date().toISOString()
      };
      const { data, error } = await auth.admin.from('clients').insert(payload).select('*').single();
      if (error) throw error;
      if (sourceInquiryId) {
        await auth.admin.from('project_inquiries').update({ status: 'converted', converted_client_id: data.id }).eq('id', sourceInquiryId);
      }
      return res.status(201).json({ success: true, client: data });
    }

    if (req.method === 'PATCH') {
      const id = cleanStr(req.body?.id, 64);
      if (!id) return res.status(400).json({ success: false, error: 'Client ID is required.' });
      const update = { updated_at: new Date().toISOString() };
      if (typeof req.body?.full_name === 'string' && req.body.full_name.trim()) update.full_name = cleanStr(req.body.full_name, 120);
      if (typeof req.body?.email === 'string' && isValidEmail(req.body.email.trim())) update.email = cleanStr(req.body.email, 160).toLowerCase();
      if (typeof req.body?.phone === 'string') update.phone = cleanStr(req.body.phone, 40) || null;
      if (typeof req.body?.company === 'string') update.company = cleanStr(req.body.company, 120) || null;
      if (typeof req.body?.country === 'string') update.country = cleanStr(req.body.country, 80) || null;
      if (typeof req.body?.private_notes === 'string') update.private_notes = cleanStr(req.body.private_notes, 4000);
      if (['active', 'inactive', 'archived'].includes(req.body?.status)) update.status = req.body.status;
      if (Array.isArray(req.body?.associated_services)) {
        update.associated_services = req.body.associated_services.map((s) => cleanStr(s, 80)).filter(Boolean).slice(0, 10);
      }
      const { data, error } = await auth.admin.from('clients').update(update).eq('id', id).select('*').single();
      if (error) throw error;
      return res.status(200).json({ success: true, client: data });
    }

    return res.status(405).json({ success: false, error: 'Method not allowed.' });
  } catch (err) {
    console.error('[v0] Admin clients error:', err.message);
    return res.status(500).json({ success: false, error: 'Unable to process client request.' });
  }
}

async function handleProjects(req, res) {
  const auth = await authenticate(req);
  if (!auth) return res.status(401).json({ success: false, error: 'Administrator authentication required.' });

  try {
    if (req.method === 'GET') {
      const status = cleanStr(req.query?.status, 30);
      const isHistory = req.query?.history === '1';
      const resetAt = await getDashboardResetAt(auth.admin);
      let q = auth.admin.from('projects').select('*, clients(id, full_name, client_code, email)').order('created_at', { ascending: false }).limit(200);
      if (resetAt) q = isHistory ? q.lt('created_at', resetAt) : q.gte('created_at', resetAt);
      if (status && ['pending', 'in_progress', 'in_review', 'on_hold', 'completed', 'cancelled', 'archived'].includes(status)) {
        q = q.eq('status', status);
      }
      const { data, error } = await q;
      if (error) {
        if (isMissingTableError(error)) return res.status(200).json({ success: true, projects: [], schemaReady: false });
        throw error;
      }
      return res.status(200).json({ success: true, projects: data || [], schemaReady: true });
    }

    if (req.method === 'POST') {
      const name = cleanStr(req.body?.name, 160);
      if (!name) return res.status(400).json({ success: false, error: 'Project name is required.' });
      const sourceInquiryId = cleanStr(req.body?.source_inquiry_id, 64) || null;
      if (sourceInquiryId) {
        const { data: existing, error: exErr } = await auth.admin.from('projects').select('id, project_code').eq('source_inquiry_id', sourceInquiryId).limit(1);
        if (exErr && isMissingTableError(exErr)) {
          return res.status(503).json({ success: false, schemaReady: false, error: 'Projects table migration pending in Supabase.' });
        }
        if (existing && existing.length) {
          return res.status(409).json({ success: false, error: `Project already created from this enquiry (${existing[0].project_code}).` });
        }
      }
      const progress = Math.max(0, Math.min(100, Number(req.body?.progress || 0) || 0));
      const budget = req.body?.agreed_budget !== undefined && req.body?.agreed_budget !== '' ? Number(req.body.agreed_budget) : null;
      const payload = {
        project_code: genCode('PRJ'),
        name,
        client_id: cleanStr(req.body?.client_id, 64) || null,
        source_inquiry_id: sourceInquiryId,
        service_category: cleanStr(req.body?.service_category, 80) || 'Web Development',
        description: cleanStr(req.body?.description, 4000) || null,
        start_date: cleanStr(req.body?.start_date, 20) || null,
        deadline: cleanStr(req.body?.deadline, 20) || null,
        agreed_budget: Number.isFinite(budget) ? budget : null,
        currency: cleanStr(req.body?.currency, 10) || 'USD',
        progress,
        priority: ['low', 'medium', 'high', 'urgent'].includes(req.body?.priority) ? req.body.priority : 'medium',
        status: ['pending', 'in_progress', 'in_review', 'on_hold', 'completed', 'cancelled', 'archived'].includes(req.body?.status) ? req.body.status : 'pending',
        deliverables: cleanStr(req.body?.deliverables, 2000) || null,
        private_notes: cleanStr(req.body?.private_notes, 4000) || null
      };
      const { data, error } = await auth.admin.from('projects').insert(payload).select('*, clients(id, full_name, client_code, email)').single();
      if (error) {
        if (isMissingTableError(error)) return res.status(503).json({ success: false, schemaReady: false, error: 'Projects table migration pending in Supabase.' });
        throw error;
      }
      if (sourceInquiryId) {
        await auth.admin.from('project_inquiries').update({ status: 'converted', converted_project_id: data.id }).eq('id', sourceInquiryId);
      }
      return res.status(201).json({ success: true, project: data });
    }

    if (req.method === 'PATCH') {
      const id = cleanStr(req.body?.id, 64);
      if (!id) return res.status(400).json({ success: false, error: 'Project ID is required.' });
      const update = { updated_at: new Date().toISOString() };
      if (typeof req.body?.name === 'string' && req.body.name.trim()) update.name = cleanStr(req.body.name, 160);
      if (typeof req.body?.service_category === 'string') update.service_category = cleanStr(req.body.service_category, 80);
      if (typeof req.body?.description === 'string') update.description = cleanStr(req.body.description, 4000);
      if (req.body?.deadline !== undefined) update.deadline = cleanStr(req.body.deadline, 20) || null;
      if (req.body?.progress !== undefined) update.progress = Math.max(0, Math.min(100, Number(req.body.progress) || 0));
      if (['low', 'medium', 'high', 'urgent'].includes(req.body?.priority)) update.priority = req.body.priority;
      if (['pending', 'in_progress', 'in_review', 'on_hold', 'completed', 'cancelled', 'archived'].includes(req.body?.status)) {
        update.status = req.body.status;
        if (req.body.status === 'completed' && update.progress === undefined) update.progress = 100;
      }
      if (typeof req.body?.deliverables === 'string') update.deliverables = cleanStr(req.body.deliverables, 2000);
      if (typeof req.body?.private_notes === 'string') update.private_notes = cleanStr(req.body.private_notes, 4000);
      const { data, error } = await auth.admin.from('projects').update(update).eq('id', id).select('*, clients(id, full_name, client_code, email)').single();
      if (error) throw error;
      return res.status(200).json({ success: true, project: data });
    }

    return res.status(405).json({ success: false, error: 'Method not allowed.' });
  } catch (err) {
    console.error('[v0] Admin projects error:', err.message);
    return res.status(500).json({ success: false, error: 'Unable to process project request.' });
  }
}

async function handleSchedules(req, res) {
  const auth = await authenticate(req);
  if (!auth) return res.status(401).json({ success: false, error: 'Administrator authentication required.' });

  try {
    if (req.method === 'GET') {
      const isHistory = req.query?.history === '1';
      const resetAt = await getDashboardResetAt(auth.admin);
      let q = auth.admin.from('admin_schedules').select('*').order('scheduled_at', { ascending: true }).limit(200);
      if (resetAt && typeof q.lt === 'function' && typeof q.gte === 'function') {
        q = isHistory ? q.lt('created_at', resetAt) : q.gte('created_at', resetAt);
      }
      const { data, error } = await q;
      if (error) {
        if (isMissingTableError(error)) return res.status(200).json({ success: true, schedules: [], schemaReady: false });
        throw error;
      }
      return res.status(200).json({ success: true, schedules: data || [], schemaReady: true });
    }

    if (req.method === 'POST') {
      const title = cleanStr(req.body?.title, 160);
      const scheduledAt = cleanStr(req.body?.scheduled_at, 64);
      if (!title || !scheduledAt || Number.isNaN(Date.parse(scheduledAt))) {
        return res.status(400).json({ success: false, error: 'Valid title and date/time are required.' });
      }
      const payload = {
        title,
        event_type: ['meeting', 'follow_up', 'deadline', 'reminder'].includes(req.body?.event_type) ? req.body.event_type : 'meeting',
        scheduled_at: new Date(scheduledAt).toISOString(),
        notes: cleanStr(req.body?.notes, 2000) || null,
        inquiry_id: cleanStr(req.body?.inquiry_id, 64) || null,
        client_id: cleanStr(req.body?.client_id, 64) || null,
        project_id: cleanStr(req.body?.project_id, 64) || null,
        status: 'scheduled'
      };
      const { data, error } = await auth.admin.from('admin_schedules').insert(payload).select('*').single();
      if (error) {
        if (isMissingTableError(error)) return res.status(503).json({ success: false, schemaReady: false, error: 'Schedules table migration pending in Supabase.' });
        throw error;
      }
      return res.status(201).json({ success: true, schedule: data });
    }

    if (req.method === 'PATCH') {
      const id = cleanStr(req.body?.id, 64);
      if (!id) return res.status(400).json({ success: false, error: 'Schedule ID is required.' });
      const update = { updated_at: new Date().toISOString() };
      if (['scheduled', 'completed', 'cancelled'].includes(req.body?.status)) update.status = req.body.status;
      if (typeof req.body?.notes === 'string') update.notes = cleanStr(req.body.notes, 2000);
      const { data, error } = await auth.admin.from('admin_schedules').update(update).eq('id', id).select('*').single();
      if (error) throw error;
      return res.status(200).json({ success: true, schedule: data });
    }

    return res.status(405).json({ success: false, error: 'Method not allowed.' });
  } catch (err) {
    console.error('[v0] Admin schedules error:', err.message);
    return res.status(500).json({ success: false, error: 'Unable to process schedule request.' });
  }
}

async function handleSettings(req, res) {
  const auth = await authenticate(req);
  if (!auth) return res.status(401).json({ success: false, error: 'Administrator authentication required.' });

  try {
    if (req.method === 'GET') {
      const resetAt = await getDashboardResetAt(auth.admin);
      const { data, error } = await auth.admin.from('owner_settings').select('*').eq('id', 'default').maybeSingle();
      if (error) {
        if (isMissingTableError(error)) return res.status(200).json({ success: true, settings: DEFAULT_SETTINGS, dashboardResetAt: resetAt, schemaReady: false });
        throw error;
      }
      return res.status(200).json({ success: true, settings: data || DEFAULT_SETTINGS, dashboardResetAt: resetAt, schemaReady: true });
    }

    if (req.method === 'POST' && req.body?.action === 'start-fresh') {
      const resetAt = await setDashboardResetAt(auth.admin, auth.user?.email || '');
      void recordSecurityEvent({
        category: 'admin_account_event',
        severity: 'low',
        summary: 'Administrator triggered Start Fresh dashboard reset.',
        metadata: { resetAt, admin: auth.user?.email || 'owner' }
      });
      return res.status(200).json({ success: true, resetAt });
    }

    if (req.method === 'PATCH') {
      const update = { id: 'default', updated_at: new Date().toISOString() };
      if (typeof req.body?.display_name === 'string' && req.body.display_name.trim()) update.display_name = cleanStr(req.body.display_name, 100);
      if (typeof req.body?.title === 'string' && req.body.title.trim()) update.title = cleanStr(req.body.title, 140);
      if (typeof req.body?.bio === 'string') update.bio = cleanStr(req.body.bio, 1000);
      if (typeof req.body?.contact_email === 'string' && isValidEmail(req.body.contact_email.trim())) update.contact_email = cleanStr(req.body.contact_email, 160);
      if (typeof req.body?.contact_phone === 'string') update.contact_phone = cleanStr(req.body.contact_phone, 40);
      if (typeof req.body?.avatar_url === 'string' && /^(\/|https:\/\/)/.test(req.body.avatar_url.trim())) update.avatar_url = cleanStr(req.body.avatar_url, 300);
      if (['available', 'limited', 'booked', 'unavailable'].includes(req.body?.availability_status)) {
        update.availability_status = req.body.availability_status;
      }
      if (req.body?.social_links && typeof req.body.social_links === 'object') {
        update.social_links = {
          linkedin: cleanStr(req.body.social_links.linkedin, 200),
          website: cleanStr(req.body.social_links.website, 200)
        };
      }
      const { data, error } = await auth.admin.from('owner_settings').upsert(update, { onConflict: 'id' }).select('*').single();
      if (error) {
        if (isMissingTableError(error)) return res.status(503).json({ success: false, schemaReady: false, error: 'Owner settings table migration pending in Supabase.' });
        throw error;
      }
      return res.status(200).json({ success: true, settings: data });
    }

    return res.status(405).json({ success: false, error: 'Method not allowed.' });
  } catch (err) {
    console.error('[v0] Admin settings error:', err.message);
    return res.status(500).json({ success: false, error: 'Unable to update owner settings.' });
  }
}

async function handlePublicAvailability(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ success: false, error: 'Method not allowed.' });
  try {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
      return res.status(200).json({ success: true, availabilityStatus: 'available', label: AVAILABILITY_LABELS.available });
    }
    const { data, error } = await supabase.from('owner_settings').select('availability_status').eq('id', 'default').maybeSingle();
    if (error) {
      return res.status(200).json({ success: true, availabilityStatus: 'available', label: AVAILABILITY_LABELS.available });
    }
    const status = AVAILABILITY_LABELS[data?.availability_status] ? data.availability_status : 'available';
    return res.status(200).json({ success: true, availabilityStatus: status, label: AVAILABILITY_LABELS[status] });
  } catch {
    return res.status(200).json({ success: true, availabilityStatus: 'available', label: AVAILABILITY_LABELS.available });
  }
}

async function handleAdminEmailRetry(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Method not allowed.' });
  const auth = await authenticate(req);
  if (!auth) return res.status(401).json({ success: false, error: 'Administrator authentication required.' });

  const inquiryId = cleanStr(req.body?.inquiryId, 64);
  if (!inquiryId) return res.status(400).json({ success: false, error: 'Valid inquiryId is required.' });
  try {
    const result = await retryInquiryNotification(inquiryId);
    return res.status(result.emailSent ? 200 : 202).json({ success: true, ...result });
  } catch (err) {
    console.error('[v0] Admin email retry error:', err.message);
    return res.status(500).json({ success: false, error: 'Unable to retry email delivery.' });
  }
}

module.exports = {
  handleClients,
  handleProjects,
  handleSchedules,
  handleSettings,
  handlePublicAvailability,
  handleAdminEmailRetry,
  AVAILABILITY_LABELS,
  DEFAULT_SETTINGS
};
