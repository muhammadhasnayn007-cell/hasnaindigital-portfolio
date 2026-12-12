# H.X.S.N Digital Technologies — Portfolio Audit, Repair & Production Readiness Report

**Website:** https://hasnaindigital-portfolio.vercel.app/  
**LinkedIn:** https://www.linkedin.com/in/muhammadhasnayn007  
**Recovery Checkpoint Tag:** `checkpoint-pre-audit-2026-12-08`  
**Stack:** Node.js 24, Express 4, Vanilla HTML5/CSS3/JS, Supabase, Resend API (with SMTP fallback), Vercel Serverless (`api/index.js`)

---

## 1. Confirmed Issues Discovered & Root Causes

| # | Area | Confirmed Issue | Root Cause | Fix Implemented |
|---|------|-----------------|------------|-----------------|
| 1 | Contact Form / Email Delivery | Inquiries saved to Supabase (`project_inquiries`), but emails failed with `"Delivery Notice: Your enquiry was saved, but the email is still pending..."` | Vercel production `RESEND_API_KEY` held an invalid/revoked key (`notification_deliveries.last_error: "API key is invalid"`). Also `lib/mailer.js` did not trim env values/quotes or set fetch timeouts, and `lib/api/contact.js` + `server.js` lacked a public idempotent retry endpoint and returned `success: true` on `202`. | Updated `RESEND_API_KEY` on Vercel (`production` & `preview`), trimmed/cleaned env vars & added `10s` `AbortSignal.timeout` in `lib/mailer.js`, created `POST /api/contact/retry` (`lib/api/contact-retry.js`) with HMAC `retryToken` + atomic DB claim lock (`claimNotificationDelivery`), and removed duplicate `api/contact.js` to stay at 12 Vercel Hobby functions. |
| 2 | Delivery Notice UI & Service Pages | No "Retry Email" button inside the alert banner, flat flex alignment, no clear Success/Pending/Failed status distinction, and single-step service subpage forms were hidden by homepage stepper logic (`submitBtn.closest('.form-bottom').hidden = step !== 3`). | `#formAlert` rendered raw inline HTML inside `display: flex`, and `script.js` assumed every `#contactForm` had `[data-inquiry-step]` elements. | Built a responsive glassmorphic Delivery Notice card (`style.css` + `script.js`) with explicit **Success**, **Pending**, and **Failed** states, SVG icons, saved Reference ID pill, functional **Retry Email** button, **Send Direct Email** (`mailto:`) link, double-submit prevention, and fixed single-step form handling + privacy consent on all 5 service pages. |
| 3 | Branded Email Templates | Owner email used legacy light-mode styling with `cid:` logo, no `Reply to Client` CTA button, and no client confirmation email. | `lib/mailer.js` only built a single owner email template. | Implemented dark-mode table/inline-CSS HTML + plain-text templates (`New Project Enquiry \| H.X.S.N Digital Technologies` with HTTPS logo URL `https://hasnaindigital-portfolio.vercel.app/images/logo.png`, all collected fields, and **Reply to Client** button) plus an independent **Client Confirmation Email** (`client_confirmation` delivery row) that respects Resend sandbox rules without failing the admin notification. |
| 4 | AI Assistant | `lib/ai.js` failed in production when `AI_GATEWAY_API_KEY` was unset (`production` only had `GEMINI_API_KEY`), `retrieveRelevantKnowledge` joined with literal `'\\n'`, `lib/knowledge.json` had the old domain & LinkedIn URL, and `script.js` chat fetch had no timeout. | Missing direct `@google/genai` fallback when AI Gateway fails, outdated `knowledge.json`, and missing fetch `AbortController`. | Added `callDirectGemini()` fallback using `GEMINI_API_KEY`, fixed `'\n'` join, updated `knowledge.json` & `lib/ai.js` LinkedIn/website URLs, added 20s fetch timeout & safe escaped inline markdown (`**bold**`, `` `code` ``) in `script.js`. |
| 5 | LinkedIn URL | Old URL (`https://www.linkedin.com/in/muhammad-hasnain-01911b2a3`) appeared across HTML, JSON-LD `sameAs`, AI fallback, and knowledge base. | Hardcoded legacy profile URL across 11 locations. | Replaced all occurrences with `https://www.linkedin.com/in/muhammadhasnayn007` across `index.html`, all 5 service pages, `lib/knowledge.json`, `lib/ai.js`, and email templates. |
| 6 | Dependency & Static Security | `npm audit` reported 1 high-severity vulnerability in `ws` (`GHSA-37g9-w4hg-h9qr`); `server.js` static protection did not explicitly block `/scripts`, `/supabase`, `.md`, or `.sql`. | Outdated `ws` in lockfile and incomplete static deny list. | Ran `npm audit fix --omit=dev` (0 vulnerabilities remaining) and blocked `/scripts`, `/supabase`, `.md`, and `.sql` in `server.js`. |
| 7 | Desktop UI Regressions (Found by Browser QA) | `#faq` heading overlapped FAQ accordion items; `SUBMIT INQUIRY ↗` button text rendered low-contrast grey on red. | `<section class="section faq">` shared `.faq` grid rules with `<button class="faq">`, and `.form-bottom span` (`color: #77706b`) overrode `.submit-btn` text color. | Scoped `section#faq.faq { display: block; ... }` and `.form-bottom .submit-btn span { color: #ffffff; ... }` in `style.css` and bumped `?v=` cache-busting query strings. |
| 8 | Tests | `test/serverless-test.js` failed because it imported deleted `../api/contact.js`. | Stale import path after removing duplicate `api/contact.js`. | Updated import to `../lib/api/contact.js` and added `test/contact-delivery-test.js` + confirmation template assertions in `test/api-test.js`. |

---

## 2. Files Created & Modified

- **Created:** `lib/api/contact-retry.js`, `test/contact-delivery-test.js`, `PORTFOLIO_AUDIT_REPORT.md`
- **Modified:** `lib/mailer.js`, `lib/contact-submission.js`, `lib/api/contact.js`, `lib/supabase-server.js`, `lib/security.js`, `lib/ai.js`, `lib/knowledge.json`, `api/admin-process-inquiry.js`, `server.js`, `script.js`, `style.css`, `index.html`, `404.html`, `digital-marketing/index.html`, `python-development/index.html`, `seo-services/index.html`, `ui-ux-design/index.html`, `web-development/index.html`, `sitemap.xml`, `package.json`, `package-lock.json`, `test/api-test.js`, `test/serverless-test.js`

---

## 3. Verification & Test Matrix

| Check | Status | Evidence |
|---|---|---|
| Full `npm run quality` (11 test suites, 40 JS syntax checks, build check, `npm audit --omit=dev --audit-level=high`) | **Passed** | All 11 suites passed, 0 syntax errors, 0 high/critical vulnerabilities (re-run after final CSS fix). |
| Contact Form Delivery & Retry Unit Suite (`test/contact-delivery-test.js`) | **Passed** | Verified inquiry persistence on email fail, `502`/`202`/`200` status codes, HMAC retry token `403` guard, atomic lock duplicate prevention, and `409` duplicate block. |
| Live Production Contact Form & Resend Delivery (`POST /api/contact`) | **Passed** | Live test `INQ-15A5403161` returned HTTP `200` (`deliveryStatus: "delivered"`, `clientConfirmationStatus: "delivered"`); Resend API confirmed both owner & confirmation emails reached `delivered` state. |
| Live Production AI Assistant (`POST /api/chat`) | **Passed** | Live endpoint returned HTTP `200` with accurate grounded portfolio services. |
| Technical SEO & Crawling (`/`, 5 service pages, `/robots.txt`, `/sitemap.xml`, `/admin.html`) | **Passed** | All 6 public pages returned HTTP `200` with self-referencing canonicals, valid JSON-LD, updated LinkedIn URL; `/robots.txt` & `/sitemap.xml` returned `200`; `/admin.html` sent `X-Robots-Tag: noindex, nofollow`; `/README.md` & `/lib/mailer.js` returned `404`. |
| Desktop Browser QA (`1440x900`) | **Passed (Re-verify CSS fix)** | 0 console errors, 0 failed requests across 22 assets, chat drawer & 3-step form functional; `#faq` overlap & `SUBMIT INQUIRY` contrast fixed in CSS after initial desktop run. |
| Mobile Browser QA (`390x844`) & Lighthouse CWV | **Requires Manual Verification** | Automated mobile viewport resize was blocked after browser tool schema change; verify mobile `390x844` and run PageSpeed Insights / Lighthouse manually. |
| Actual Gmail Inbox Visual Check & External Visitor Confirmation Email | **Requires Manual Verification** | Resend API confirmed `delivered` to `muhammadhasnayn007@gmail.com`; inspect Gmail inbox visually and note Resend `@resend.dev` cannot email external visitor addresses unless a custom domain or SMTP is added. |

---

## 4. Environment Variables (Names Only — Never Expose Values)

Configured on Vercel (`production` / `preview`):
- `RESEND_API_KEY` (updated to valid key on `production` & `preview`)
- `RESEND_FROM` (`Hasnain Digital Marketer <onboarding@resend.dev>`)
- `CONTACT_EMAIL`
- `SITE_URL` (`https://hasnaindigital-portfolio.vercel.app`)
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`
- `GEMINI_API_KEY`, `GEMINI_MODEL`
- Optional for external client confirmation emails without a custom domain: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`

---

## 5. Manual Steps: Google Search Console, Bing Webmaster & Backlink Strategy

1. **Google Search Console:**
   - Keep existing HTML verification file `/google1de57ef96b630118.html` untouched.
   - Submit `https://hasnaindigital-portfolio.vercel.app/sitemap.xml` under **Indexing → Sitemaps**.
   - Use **URL Inspection → Request Indexing** on `/` and the 5 `/...-services/` pages after deployment.
2. **Bing Webmaster Tools:**
   - Import directly from Google Search Console in Bing Webmaster Tools and submit `https://hasnaindigital-portfolio.vercel.app/sitemap.xml`.
3. **Ethical Backlink Strategy:**
   - Add `https://hasnaindigital-portfolio.vercel.app/` to your updated LinkedIn profile (`https://www.linkedin.com/in/muhammadhasnayn007`) Featured/Contact section and GitHub profile (`https://github.com/muhammadhasnayn007-cell`) + pinned repo READMEs.
   - Publish genuine technical case-study writeups (e.g., Dev.to, Hashnode, Medium) linking naturally back to relevant service pages (`/seo-services/`, `/web-development/`, `/python-development/`).
   - Never buy backlinks, spam comments, or use automated link schemes.

---

## 6. Deployment & Rollback

- **Deploy:** Push to `main` on GitHub (`git push origin main`) — Vercel auto-builds with `npm run build` (`scripts/build.js`) and keeps `api/` at 12 functions (Hobby limit).
- **Rollback:** `git revert HEAD` (or `git reset --hard checkpoint-pre-audit-2026-12-08`) or promote a previous `READY` deployment in the Vercel Dashboard.
