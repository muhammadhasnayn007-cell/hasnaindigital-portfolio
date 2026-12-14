const { authenticate } = require('./admin-auth');
const { getDashboardResetAt } = require('../lib/dashboard-reset');

const VALID_INQUIRY_STATUSES = ['new', 'viewed', 'contacted', 'in_discussion', 'qualified', 'converted', 'closed', 'archived', 'spam'];
const EXTENDED_COLS = 'id, reference_id, full_name, email, company, phone, preferred_contact_method, project_type, project_title, current_website_url, description, budget, timeline, status, attachment_path, ai_summary, admin_notes, follow_up_at, is_read, is_test, converted_client_id, converted_project_id, created_at, updated_at';
const LEGACY_COLS = 'id, reference_id, full_name, email, company, phone, preferred_contact_method, project_type, project_title, current_website_url, description, budget, timeline, status, attachment_path, ai_summary, admin_notes, follow_up_at, created_at, updated_at';

function isMissingColumnError(err) {
  const msg = String(err?.message || '').toLowerCase();
  return err?.code === '42703' || err?.code === 'PGRST204' || msg.includes('column') && msg.includes('does not exist');
}

module.exports = async function handler(req, res) {
  if (typeof res.setHeader === 'function') res.setHeader('Cache-Control', 'no-store');
  const auth = await authenticate(req);
  if (!auth) return res.status(401).json({ success: false, error: 'Administrator authentication required.' });
  try {
    if (req.method === 'GET') {
      const search = typeof req.query?.search === 'string' ? req.query.search.trim().replace(/[%_,]/g, ' ').slice(0, 100) : '';
      const status = typeof req.query?.status === 'string' ? req.query.status : '';
      const includeTest = req.query?.includeTest === '1';
      const isHistory = req.query?.history === '1';
      const dashboardResetAt = await getDashboardResetAt(auth.admin);
      const buildQuery = (cols, filterTest) => {
        let q = auth.admin.from('project_inquiries').select(cols).order('created_at', { ascending: false }).limit(200);
        if (filterTest) q = q.not('is_test', 'is', true);
        if (dashboardResetAt) {
          q = isHistory ? q.lt('created_at', dashboardResetAt) : q.gte('created_at', dashboardResetAt);
        }
        if (status && VALID_INQUIRY_STATUSES.includes(status)) q = q.eq('status', status);
        if (search) q = q.or(`full_name.ilike.%${search}%,email.ilike.%${search}%,reference_id.ilike.%${search}%,project_title.ilike.%${search}%`);
        return q;
      };
      let { data, error } = await buildQuery(EXTENDED_COLS, !includeTest);
      if (error && isMissingColumnError(error)) {
        ({ data, error } = await buildQuery(LEGACY_COLS, false));
      }
      if (error) throw error;
      const inquiries = data || [];
      const inquiryIds = inquiries.map(inquiry => inquiry.id);
      let deliveriesByInquiry = new Map();
      if (inquiryIds.length) {
        let { data: deliveries, error: deliveryError } = await auth.admin
          .from('notification_deliveries')
          .select('id, inquiry_id, delivery_type, status, attempt_count, provider_id, last_error, delivered_at, updated_at')
          .in('inquiry_id', inquiryIds);
        if (deliveryError && isMissingColumnError(deliveryError)) {
          ({ data: deliveries, error: deliveryError } = await auth.admin
            .from('notification_deliveries')
            .select('inquiry_id, delivery_type, status, delivered_at, updated_at')
            .in('inquiry_id', inquiryIds));
        }
        if (deliveryError) {
          console.warn('[v0] Notification deliveries lookup skipped:', deliveryError.message);
        } else {
          for (const delivery of deliveries || []) {
            const list = deliveriesByInquiry.get(delivery.inquiry_id) || [];
            list.push(delivery);
            deliveriesByInquiry.set(delivery.inquiry_id, list);
          }
        }
      }
      return res.status(200).json({
        success: true,
        inquiries: inquiries.map(inquiry => {
          const list = deliveriesByInquiry.get(inquiry.id) || [];
          return {
            ...inquiry,
            notification_delivery: list[0] || null,
            notification_deliveries: list
          };
        })
      });
    }
    if (req.method === 'PATCH') {
      const id = typeof req.body?.id === 'string' ? req.body.id : '';
      const status = typeof req.body?.status === 'string' ? req.body.status : undefined;
      const adminNotes = typeof req.body?.admin_notes === 'string' ? req.body.admin_notes.slice(0, 5000) : undefined;
      const isRead = typeof req.body?.is_read === 'boolean' ? req.body.is_read : undefined;
      const isTest = typeof req.body?.is_test === 'boolean' ? req.body.is_test : undefined;
      const followUpAt = req.body?.follow_up_at === null || (typeof req.body?.follow_up_at === 'string' && req.body.follow_up_at) ? req.body.follow_up_at : undefined;
      if (!id) return res.status(400).json({ success: false, error: 'Valid inquiry ID is required.' });
      if (status !== undefined && !VALID_INQUIRY_STATUSES.includes(status)) {
        return res.status(400).json({ success: false, error: 'Invalid inquiry status.' });
      }
      const update = {};
      if (status !== undefined) update.status = status;
      if (adminNotes !== undefined) update.admin_notes = adminNotes;
      if (isRead !== undefined) update.is_read = isRead;
      if (isTest !== undefined) update.is_test = isTest;
      if (followUpAt !== undefined) update.follow_up_at = followUpAt;
      if (!Object.keys(update).length) return res.status(400).json({ success: false, error: 'No fields to update.' });
      const { data, error } = await auth.admin.from('project_inquiries').update(update).eq('id', id).select('id, reference_id, status, admin_notes, updated_at').single();
      if (error) throw error;
      return res.status(200).json({ success: true, inquiry: data });
    }
    if (req.method === 'DELETE') {
      const id = typeof req.body?.id === 'string'
        ? req.body.id.trim()
        : (typeof req.query?.id === 'string' ? req.query.id.trim() : '');
      if (!id) return res.status(400).json({ success: false, error: 'Valid inquiry ID is required.' });
      const { data, error } = await auth.admin
        .from('project_inquiries')
        .delete()
        .eq('id', id)
        .select('id, reference_id')
        .maybeSingle();
      if (error) throw error;
      if (!data) return res.status(404).json({ success: false, error: 'Enquiry not found.' });
      return res.status(200).json({ success: true, deletedId: data.id, referenceId: data.reference_id });
    }
    return res.status(405).json({ success: false, error: 'Method not allowed.' });
  } catch (error) {
    console.error('[v0] Admin inquiries failed:', error.message);
    return res.status(500).json({ success: false, error: 'Unable to load or update inquiries.' });
  }
};
