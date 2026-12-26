// Server E2E Integration Test for Hasnain Digital Marketer
const assert = require('assert');
const http = require('http');

process.env.PORT = '3001';
process.env.NODE_ENV = 'production';
process.env.AVAILABILITY_STATUS = 'Available for Projects';

console.log('Starting Express server on port 3001 for integration test...');
require('../server.js');

function postJson(path, body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: 3001,
        path,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(data)
        }
      },
      res => {
        let resBody = '';
        res.on('data', chunk => (resBody += chunk));
        res.on('end', () => {
          try {
            resolve({ status: res.status, statusCode: res.statusCode, data: JSON.parse(resBody) });
          } catch (e) {
            resolve({ status: res.status, statusCode: res.statusCode, text: resBody });
          }
        });
      }
    );
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

function get(path) {
  return new Promise((resolve, reject) => {
    http.get({ hostname: '127.0.0.1', port: 3001, path }, res => {
      let body = '';
      res.on('data', chunk => (body += chunk));
      res.on('end', () => {
        try {
          resolve({ statusCode: res.statusCode, headers: res.headers, location: res.headers.location, data: JSON.parse(body) });
        } catch {
          resolve({ statusCode: res.statusCode, headers: res.headers, location: res.headers.location, text: body });
        }
      });
    }).on('error', reject);
  });
}

setTimeout(async () => {
  try {
    console.log('\n=== RUNNING E2E SERVER INTEGRATION TESTS ===');

    // 1. Health check
    const health = await get('/api/health');
    assert.strictEqual(health.statusCode, 200, 'Health endpoint should return 200');
    assert.strictEqual(health.data.status, 'ok');
    assert.strictEqual(health.data.brand, 'H.X.S.N Digital Technologies');
    assert.strictEqual(health.data.availability, 'Available for Projects');
    console.log('✓ [PASS] GET /api/health returned 200 with correct brand and availability');

    // 2. Contact form validation
    const invalidContact = await postJson('/api/contact', { name: 'A', email: 'not-an-email' });
    assert.strictEqual(invalidContact.statusCode, 400, 'Invalid contact should return 400');
    assert.strictEqual(invalidContact.data.success, false);
    console.log('✓ [PASS] POST /api/contact rejected invalid data with 400');

    // 3. Contact honeypot
    const botContact = await postJson('/api/contact', { _honey: 'bot-input', name: 'Bot', email: 'bot@spam.com' });
    assert.strictEqual(botContact.statusCode, 200, 'Honeypot should silently return 200');
    assert.strictEqual(botContact.data.success, true);
    console.log('✓ [PASS] POST /api/contact honeypot silently accepted spam bot');

    // 4. Chatbot interaction (English)
    const chatEn = await postJson('/api/chat', {
      sessionId: 'test_session_e2e',
      message: 'Hello, what services do you provide?',
      history: []
    });
    assert.strictEqual(chatEn.statusCode, 200, 'Chat endpoint should return 200');
    assert.strictEqual(chatEn.data.success, true);
    assert.ok(chatEn.data.reply.length > 20, 'Reply should be substantive');
    console.log('✓ [PASS] POST /api/chat handled English greeting successfully');

    // 5. Chatbot project discovery & lead qualification (Roman Urdu)
    const chatLead = await postJson('/api/chat', {
      sessionId: 'test_session_e2e_lead',
      message: 'Mujhe ek modern business website banwani hai SEO ke sath, kitna kharcha hoga?',
      history: []
    });
    assert.strictEqual(chatLead.statusCode, 200);
    assert.strictEqual(chatLead.data.success, true);
    assert.ok(chatLead.data.handoffAvailable === true || chatLead.data.leadStatus === 'Qualified Lead', 'Should qualify project lead');
    console.log('✓ [PASS] POST /api/chat recognized project inquiry in Roman Urdu & flagged for handoff');

    // 6. Static asset serving
    const htmlRes = await get('/');
    assert.strictEqual(htmlRes.statusCode, 200);
    assert.ok(htmlRes.text.includes('H.X.S.N Digital Technologies'));
    assert.ok(htmlRes.text.includes("HXSN Assistant"));
    console.log('✓ [PASS] GET / serves index.html with Hasnain\'s Assistant widget');

    const homeRedirect = await get('/index.html');
    assert.strictEqual(homeRedirect.statusCode, 301, 'The duplicate homepage path should redirect permanently');
    assert.strictEqual(homeRedirect.location, '/', 'The homepage redirect should use the canonical path');
    console.log('✓ [PASS] GET /index.html redirects to the canonical homepage');

    const serviceRedirect = await get('/seo-services/index.html');
    assert.strictEqual(serviceRedirect.statusCode, 301, 'The duplicate service index should redirect permanently');
    assert.strictEqual(serviceRedirect.location, '/seo-services/', 'The service redirect should use its canonical path');
    console.log('✓ [PASS] Service index redirects to its canonical route');

    const legacyAdmin = await get('/admin.html');
    assert.strictEqual(legacyAdmin.statusCode, 301, 'Legacy /admin.html should redirect permanently');
    assert.strictEqual(legacyAdmin.location, '/hxsn-dashboard', 'Legacy /admin.html should redirect to /hxsn-dashboard');
    assert.strictEqual(legacyAdmin.headers['x-robots-tag'], 'noindex, nofollow', 'Legacy admin route should send a noindex header');
    const unauthDash = await get('/hxsn-dashboard');
    assert.strictEqual(unauthDash.statusCode, 302, 'Unauthenticated /hxsn-dashboard should redirect to /hxsn-login');
    assert.strictEqual(unauthDash.location, '/hxsn-login', 'Unauthenticated /hxsn-dashboard should redirect to /hxsn-login');
    const adminPage = await get('/hxsn-login');
    assert.strictEqual(adminPage.statusCode, 200, 'Branded /hxsn-login page should remain available');
    assert.strictEqual(adminPage.headers['x-robots-tag'], 'noindex, nofollow', 'Admin login page should send a noindex response header');
    console.log('✓ [PASS] Branded /hxsn-login & /hxsn-dashboard routing, legacy redirect, and noindex headers verified');

    const missingPage = await get('/route-that-does-not-exist');
    assert.strictEqual(missingPage.statusCode, 404, 'Unknown public routes should return 404');
    assert.match(missingPage.text, /PAGE NOT FOUND/i, 'Unknown public routes should render the custom 404 page');
    const directNotFound = await get('/404.html');
    assert.strictEqual(directNotFound.statusCode, 404, 'The custom 404 document should not return 200 directly');
    const missingApi = await get('/api/route-that-does-not-exist');
    assert.strictEqual(missingApi.statusCode, 404, 'Unknown API routes should return 404');
    assert.strictEqual(missingApi.data.success, false, 'Unknown API routes should retain a JSON error response');
    console.log('✓ [PASS] Unknown page and API routes return correct 404 responses');

    console.log('\n=================================================');
    console.log(' ALL E2E SERVER INTEGRATION TESTS PASSED!');
    console.log('=================================================\n');

    process.exit(0);
  } catch (err) {
    console.error('✕ E2E TEST FAILED:', err);
    process.exit(1);
  }
}, 1200);
