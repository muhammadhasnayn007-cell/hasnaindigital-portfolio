const assert = require('assert');
const fs = require('fs');

const publicPages = [
  'index.html',
  'web-development/index.html',
  'seo-services/index.html',
  'digital-marketing/index.html',
  'python-development/index.html',
  'ui-ux-design/index.html',
  'ai-video-animation/index.html',
  'ugc-video-ads/index.html'
];

console.log('=== RUNNING PHASE 10 REGRESSION & ACCESSIBILITY CHECKS ===');

const scriptJs = fs.readFileSync('script.js', 'utf8');
const styleCss = fs.readFileSync('style.css', 'utf8');
const analyticsJs = fs.readFileSync('analytics-client.js', 'utf8');
const aiJs = fs.readFileSync('lib/ai.js', 'utf8');
const mailerJs = fs.readFileSync('lib/mailer.js', 'utf8');

// 1. Subpage querySelector('/') crash fix
assert(scriptJs.includes('/^#[a-zA-Z0-9_-]+$/.test(href)'), 'Must guard nav href before querySelector');
console.log('✓ [PASS] Regression: Nav href #id guard in script.js');

// 2. FAQ accordion & section.faq CSS collision fix
assert(scriptJs.includes("$$('button.faq')"), 'FAQ accordion must target button.faq only');
assert(styleCss.includes('section.faq,') && styleCss.includes('section#faq.faq'), 'CSS must reset section.faq on subpages');
console.log('✓ [PASS] Regression: FAQ button scoping and section.faq CSS reset');

// 3. Malformed SVG path fix on ui-ux-design/index.html
const uiUxHtml = fs.readFileSync('ui-ux-design/index.html', 'utf8');
assert(!uiUxHtml.includes('3.27.94.94c'), 'Malformed SVG path 3.27.94.94c must stay fixed');
console.log('✓ [PASS] Regression: Valid SVG path on ui-ux-design/index.html');

// 4. All 6 pages have #top, analytics-client.js, skip-link, single H1, zero missing alt
for (const page of publicPages) {
  const html = fs.readFileSync(page, 'utf8');
  assert(html.includes('id="top"'), `${page} must have id="top"`);
  assert(html.includes('/analytics-client.js'), `${page} must load analytics-client.js`);
  assert(html.includes('class="skip-link"') && html.includes('id="main-content"'), `${page} must include skip-link & main-content`);
  assert.strictEqual((html.match(/<h1\b/gi) || []).length, 1, `${page} must have exactly 1 <h1>`);
  const imgs = [...html.matchAll(/<img\b[^>]*>/gi)].map(m => m[0]);
  assert.strictEqual(imgs.filter(t => !/\balt=/i.test(t)).length, 0, `${page} images must have alt attributes`);
}
console.log('✓ [PASS] Regression: #top, analytics-client.js, skip-link, H1 & alt across all 6 pages');

// 5. Select dropdown alignment & accessibility
assert(scriptJs.includes("select.classList.add('is-enhanced')"), 'Custom select must mark native select as is-enhanced');
assert(styleCss.includes('.select-wrap select.is-enhanced') && styleCss.includes('.select-arrow') && styleCss.includes('display: none !important'), 'Native select and duplicate select-arrow must be hidden cleanly');
const serverJs = fs.readFileSync('server.js', 'utf8');
assert(serverJs.includes("filePath.endsWith('.html')") && serverJs.includes('max-age=0, must-revalidate'), 'HTML static responses must revalidate on CDN');
console.log('✓ [PASS] Regression: Service dropdown alignment & accessibility');

// 6. Hidden floating privacy button, footer privacy link & duplicate analytics guard
assert(styleCss.includes('.privacy-settings{display:none!important}'), 'Floating privacy-settings button must be hidden');
assert(publicPages.every((page) => fs.readFileSync(page, 'utf8').includes('data-privacy-settings')), 'All 6 pages must expose footer privacy settings link');
assert(analyticsJs.includes('__hxsnAnalyticsInitialized'), 'analytics-client.js must prevent duplicate initialization');
console.log('✓ [PASS] Regression: Hidden floating privacy-settings, footer link & duplicate init guard');

// 7. Serverless lead-alert timeout & mailer timeoutMs propagation
assert(aiJs.includes('timeoutMs: 3500') && mailerJs.includes('timeoutMs = 10000'), 'Lead alert must pass timeoutMs into sendEmail AbortSignal');
console.log('✓ [PASS] Regression: Serverless lead alert bounded timeoutMs');

// 8. Circular favicon assets, manifest & head tags across all HTML pages
const requiredFaviconFiles = [
  'favicon.ico',
  'favicon-16x16.png',
  'favicon-32x32.png',
  'apple-touch-icon.png',
  'android-chrome-192x192.png',
  'android-chrome-512x512.png',
  'site.webmanifest'
];
for (const f of requiredFaviconFiles) {
  assert(fs.existsSync(f), `Missing required favicon/manifest asset: ${f}`);
}
for (const htmlFile of [...publicPages, '404.html']) {
  const html = fs.readFileSync(htmlFile, 'utf8');
  assert(html.includes('/favicon.ico?v=20261222g'), `${htmlFile} must reference /favicon.ico?v=20261222g`);
  assert(html.includes('/favicon-32x32.png?v=20261222g'), `${htmlFile} must reference /favicon-32x32.png?v=20261222g`);
  assert(html.includes('/favicon-16x16.png?v=20261222g'), `${htmlFile} must reference /favicon-16x16.png?v=20261222g`);
  assert(html.includes('/apple-touch-icon.png?v=20261222g'), `${htmlFile} must reference /apple-touch-icon.png?v=20261222g`);
  assert(html.includes('/site.webmanifest?v=20261222g'), `${htmlFile} must reference /site.webmanifest?v=20261222g`);
  assert(!html.includes('/images/favicon.svg') && !html.includes('/images/favicon-neon-hxn.png') && !html.includes('vercel-storage.com'), `${htmlFile} must not reference outdated favicons`);
}
for (const adminFile of ['admin.html', 'reset-password.html']) {
  const html = fs.readFileSync(adminFile, 'utf8');
  assert(html.includes('/hxn-admin-favicon.ico?v=20261213n'), `${adminFile} must reference /hxn-admin-favicon.ico?v=20261213n`);
  assert(html.includes('/hxn-admin-favicon-32.png?v=20261213n'), `${adminFile} must reference /hxn-admin-favicon-32.png?v=20261213n`);
  assert(html.includes('/hxn-admin-apple-touch.png?v=20261213n'), `${adminFile} must reference /hxn-admin-apple-touch.png?v=20261213n`);
}
for (const page of publicPages) {
  const html = fs.readFileSync(page, 'utf8');
  assert(html.includes('/images/hxsn-digital-tech-logo-440.png?v=20261222l'), `${page} must use retina HXSN Digital Tech logo`);
  assert(html.includes('alt="HXSN Digital Tech"'), `${page} must have alt="HXSN Digital Tech"`);
  assert(!html.includes('/images/brand-monogram-128.png'), `${page} must not reference outdated circular monogram brand logo`);
  assert(!html.includes('/images/brand-logo-320.webp') && !html.includes('/images/brand-logo-320.png'), `${page} must not reference outdated rectangular brand logo`);
}
console.log('✓ [PASS] Regression: All 7 favicon/manifest assets and 8 HTML pages verified');

console.log('ALL PHASE 10 REGRESSION CHECKS PASSED!');
