# Complete Backend Diagnostic Report (JARVIS, Gemini AI, Vercel & Supabase)

**Live Website:** `https://hasnaindigital-portfolio.vercel.app/`  
**Vercel Project:** `prj_uUyOua2EwOorWmp9H9BxDd5NqPBL` (`team_2T96NhNR7sglVvOy38HIDK8d`)  
**Supabase Host:** `cbwrxgzxsgudrsguvynt.supabase.co`  
**Audit Date:** 2026-12-12 (Local fixes verified via `npm run quality`; **not yet deployed** pending user approval)

---

## 1. Executive Status Summary

| Component | Status | Evidence & Notes |
| :--- | :--- | :--- |
| **Gemini API** | **FAIL (Live Prod) / UNVERIFIED (Direct Key)** | Live Vercel `/api/chat` logs show Gemini rejected requests with `400 INVALID_ARGUMENT: * GenerateContentRequest.model: unexpected model name format` due to `GEMINI_MODEL="Gemini_API_Key"`. `GEMINI_API_KEY` is marked `sensitive` in Vercel, so its value cannot be decrypted via Vercel API for an isolated local call; live confirmation requires deploying the fix or testing in Vercel. |
| **Gemini Model** | **FAIL (Live Prod) / PASS (Local Fix)** | Vercel `GEMINI_MODEL` is set to `"Gemini_API_Key"`. Local `lib/ai.js` now validates via `resolveGeminiModel()` (falling back to `gemini-2.5-flash` / `gemini-2.5-flash-lite`), and `callAiGateway()` no longer hardcodes non-existent `google/gemini-3.5-flash-lite`. |
| **Vercel Environment** | **FAIL (AI Vars) / PASS (Supabase & Mail)** | `GEMINI_MODEL` is invalid (`"Gemini_API_Key"`), and `AI_GATEWAY_API_KEY` / `OPENAI_API_KEY` exist only in `development` (not `production`/`preview`). `GEMINI_API_KEY`, `SUPABASE_*`, `RESEND_API_KEY`, `RESEND_FROM`, `CONTACT_EMAIL`, and `SITE_URL` are present in `production`. |
| **Vercel Backend** | **PASS (Routing & Health) / FAIL (Live Chat Fallback)** | `GET /api/health` returns `200 OK`; latest production deployment `dpl_6unS3MGosGx26zuxrKRZkee8m7yJ` is `READY` with clean build logs. Live `POST /api/chat` returns `200` but falls back to the old static fallback because `dpl_6unS3MGosGx26zuxrKRZkee8m7yJ` is still running pre-fix code. |
| **Supabase Connection** | **PASS** | Connected to `cbwrxgzxsgudrsguvynt.supabase.co` with `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` verified active. |
| **Supabase Database** | **PASS** | Core tables operational (`project_inquiries`: 45 rows, `notification_deliveries`: 42 rows, `analytics_events`: 248 rows, `newsletter_subscribers`: 0 rows). Private bucket `inquiry-attachments` (`public: false`) accessible. RLS blocks `anon` reads on all 4 private tables (0 rows returned). |
| **AI Knowledge Base** | **PASS (Static JSON) / NOT APPLICABLE (Supabase)** | The AI Assistant does **not** use Supabase (`chat_history` and `ai_knowledge_base` tables do not exist in Supabase — `PGRST205`). It uses `lib/knowledge.json`, now expanded and synchronized with all public portfolio pages. |
| **Chatbot Responses** | **PASS (Local Fix) / FAIL (Un-deployed Live)** | Local `npm run quality` (`test/ai-assistant-50-test.js`) passed **56/56** cases across English, Urdu, Roman Urdu, Hindi/mixed, typos, services, general knowledge, and hallucination guards. Live site still serves pre-fix deployment until approved to deploy. |
| **Conversation Memory** | **PASS (Local Fix)** | Client passes conversation `history` to `POST /api/chat`, and `extractConversationContext()` in `lib/ai.js` tracks active topics and resolves pronouns (`"Can he build an e-commerce website?"` → `"How much will it cost?"`). |

---

## 2. Root Cause of the Repeated Fallback Message

When querying live production (`POST https://hasnaindigital-portfolio.vercel.app/api/chat` with `"Tell me about your owner."`), the live server returned:
> `"I don't have verified information about that in Hasnain's portfolio yet. You can check the relevant portfolio section or contact Hasnain through the Contact section for more details."`

Live Vercel runtime logs (`dpl_6unS3MGosGx26zuxrKRZkee8m7yJ`) captured the exact failure on `/api/chat`:
```json
{
  "level": "error",
  "message": "[v0] AI Gateway request failed: The AI assistant is temporarily unavailable. Please try again later or use the Contact Form. {\"error\":{\"code\":400,\"message\":\"* GenerateContentRequest.model: unexpected model name format\",\"status\":\"INVALID_ARGUMENT\"}}"
}
```

**Combined Root Causes:**
1. `AI_GATEWAY_API_KEY` is missing in Vercel `production` (only set for `development`), so Vercel AI Gateway fails or is skipped.
2. `GEMINI_API_KEY` is configured in `production`, **but** `GEMINI_MODEL` in Vercel is set to `"Gemini_API_Key"`. The deployed code passed that literal string to Google's `GenerateContentRequest.model`, causing Google Gemini API to return `400 INVALID_ARGUMENT`.
3. `callAiGateway()` in `lib/ai.js` also hardcoded `google/gemini-3.5-flash-lite` (not a valid Gemini model) and redundantly fell through to an unauthenticated AI Gateway call when `callDirectGemini` threw.
4. Every live chat request therefore fell into the old `fallbackSemanticAssistant()`, which lacked coverage for owner/brand/Roman Urdu/general-knowledge questions and returned the repetitive dead-end message.

---

## 3. Fixes Implemented (Local Codebase)

1. **`lib/ai.js`:**
   - Added `resolveGeminiModel()` to validate `GEMINI_MODEL` against `/^gemini-[a-z0-9.-]+$/i` and safely default to `gemini-2.5-flash` (with `gemini-2.5-flash-lite` fallback) whenever `GEMINI_MODEL` is invalid (such as `"Gemini_API_Key"`).
   - Fixed `callAiGateway()` so when `AI_GATEWAY_API_KEY` / `VERCEL_OIDC_TOKEN` are absent and `GEMINI_API_KEY` is present, a direct Gemini failure does not waste time making a duplicate unauthenticated Gateway call + second Gemini call; updated Gateway default model from `google/gemini-3.5-flash-lite` to `process.env.AI_GATEWAY_MODEL || 'google/gemini-2.5-flash'`.
   - Upgraded `getSystemPrompt()`, `retrieveRelevantKnowledge()`, `normalizeQueryText()`, `extractConversationContext()`, `buildGeneralKnowledgeAnswer()`, and `fallbackSemanticAssistant()`.
2. **`lib/knowledge.json`:**
   - Expanded and synchronized with all public portfolio pages, services, education, projects, FAQs, and updated LinkedIn URL.
3. **`test/ai-assistant-50-test.js` & `package.json`:**
   - Added 56-case automated AI test suite into `npm test` / `npm run quality`.

---

## 4. Verification Results

Executed `npm run quality` after final edits (`exit code 0`):
- **12 test suites:** All passed (`test/api-test.js`: 15/15, `test/server-test.js`, `test/serverless-test.js`, `test/contact-delivery-test.js`, `test/static-asset-test.js`, `test/security-hardening-test.js`, `test/admin-report-test.js`, `test/analytics-consent-test.js`, `test/loader-regression-test.js`, `test/gemini-test.js`, `test/seo-test.js`, `test/ai-assistant-50-test.js`: **56/56**).
- **`npm run lint`:** `Syntax checks passed for 41 JavaScript files.`
- **`npm run build`:** `Production inputs validated for Vercel function packaging.`
- **`npm audit --omit=dev --audit-level=high`:** `found 0 vulnerabilities`

---

## 5. Required Actions (Awaiting Your Approval)

1. **Deploy Updated Code to Production:** Push local Brand SEO + AI Assistant + Backend fixes to Vercel (`main`) so `https://hasnaindigital-portfolio.vercel.app/` runs the fixed code.
2. **Clean Up `GEMINI_MODEL` in Vercel:** Update `GEMINI_MODEL` in Vercel (`production`, `preview`, `development`) from `"Gemini_API_Key"` to `gemini-2.5-flash` (though `resolveGeminiModel()` already protects against it in code).
3. **Post-Deploy Live Smoke Test:** Once deployed, run a live `POST /api/chat` test and inspect Vercel runtime logs to confirm `GEMINI_API_KEY` generates real Gemini responses (`200 OK` without `AI Gateway request failed` errors).
