# DevCabin SEO Scanner Developer Guide

## Setup and commands

Prerequisites: Node.js 18+ and npm.

```bash
npm install
npm run dev          # Vite UI at http://localhost:3000
npm run typecheck    # TypeScript check for the UI and Vercel handler
npm test             # Compile and run the API regression tests
npm run build        # Production UI build
vercel dev           # UI plus the root /api/audit function
```

The repository does not deploy or push changes as part of local development. Live fetching is disabled unless `LIVE_AUDITS_ENABLED=true` is explicitly set in the server environment.

## Project layout

```text
api/audit.ts                 Vercel Node function
src/components/AuditForm.tsx Form, API error handling, and report rendering
src/lib/auditApi.ts          Typed response decoding
src/types/audit.ts           Shared API/UI response types
tests/audit-api.test.mjs     Handler and response regression tests
```

## Form → API → results flow

1. `AuditForm` validates that the input is an HTTP(S) URL. The native `<form onSubmit>` path means clicking **Run Audit** and pressing Enter use the same handler.
2. The browser sends `POST /api/audit` with `{ "url": "..." }`.
3. `api/audit.ts` accepts POST only, parses JSON safely, rate-limits requests, and returns JSON. With live mode off, a valid request returns `{ mock: true, audit: ... }`; unmeasured fields are explicitly `Not checked`.
4. `decodeAuditResponse` checks Content-Type, reads the body once, handles malformed JSON, and includes the HTTP status in API errors. An API 404/error is never treated as the target page’s status.
5. The UI renders the one shared `AuditResult` shape. A target page returning HTTP 404 is a valid audit finding and is shown as `404 (valid target finding)`.

## Live fetching safety

The first live feature counts H1, H2 and H3 elements in the HTML returned by a public HTTP(S) page. It also shows heading text and basic response status and redirects. The same parsed HTML supplies the title and meta description from the document head. Missing tags are shown as “Not found”; present but blank values are shown as “Empty.” The HTML canonical is the author-declared URL, resolved against the returned page (or its base URL); it is not Google's canonical selection. The report shows the raw X-Robots-Tag response header, including for non-HTML files, and looks for noindex or none in generic or Googlebot web rules from HTML meta tags and response headers. “Not detected” does not establish indexing. Image checks count HTML img elements in the same returned document, without requesting image assets. Missing alt means the attribute is absent; empty alt means the attribute is present but blank or whitespace-only. Empty alt can be correct for decorative images. CSS backgrounds, SVG image elements, and JavaScript-inserted images are outside this check. Whole-site checks are not part of this step. Counts of zero were measured; “Not checked” means no HTML could be evaluated or the feature was not run. The parser does not execute JavaScript.

To test the API locally with your own public site, use `LIVE_AUDITS_ENABLED=true vercel dev`. Leave the flag off in production until the deployment has been tested and a deployment-level rate limit is in place. The in-memory limit is per instance. No domain allowlist is required: every request and redirect must use a public address and a standard HTTP(S) port; each connection uses a checked DNS answer rather than resolving again. Requests share a ten-second deadline and HTML is capped at 500 KB. The fixture tests do not contact any website.

## Troubleshooting for a junior developer

### `npm install` fails

Check Node with `node --version`, then confirm npm can reach its registry. If dependencies are already present, `npm run typecheck`, `npm test`, and `npm run build` can still run offline.

### The page loads but an audit fails

Open browser DevTools → Network and inspect `/api/audit`. An API error includes its HTTP status. A `404` from the API means the app/function is missing or rejecting the request; a successful JSON response whose `audit.status.finalStatus` is `404` means the target page itself returned 404.

### `GET /api/audit` returns 405

That is expected. The endpoint accepts POST only. Test it with:

```bash
curl -i http://localhost:3000/api/audit
curl -i -X POST http://localhost:3000/api/audit \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://example.com"}'
```

The second command should return 200 JSON labelled `mock: true` while live mode is off.

### The result says “Not checked”

That is intentional for mock mode or a field not measured in the returned HTML. Do not replace it with a guessed zero, false, empty list, or indexing claim.

### TypeScript or build errors appear after an edit

Run `npm run typecheck` first. It reports the source of type errors without starting a server. Then run `npm test` and `npm run build` to catch handler and bundle issues.

## Security regression tests

Run `npm test` before changing URL validation, DNS, redirects, streaming, or the results UI. `tests/audit-security.test.mjs` replaces DNS and HTTP with fixtures. It checks that private destinations are rejected before connecting, every redirect gets rechecked, the socket uses the vetted address, and the response is cancelled at the size or time limit. It also renders the same `AuditReport` component the form uses to check that page-derived text remains text. These tests do not contact any sites or verify the deployed Vercel firewall.

## Prioritized findings
The report now derives a small list of findings from its already-measured result. See `src/lib/auditFindings.ts` (pure TypeScript, no network calls) and `src/components/AuditReport.tsx` (renders the list). A failed HTTP response takes precedence over page-content recommendations, and mock/unavailable readings do not become defects. Noindex is conditional on intent; alternate canonicals and multiple H1s are review items. This is not an SEO score, crawl, or index-coverage report.

Expected audit restrictions return a deliberate public explanation. Unexpected network or runtime diagnostics return a generic error rather than revealing internal error messages.

## Optional extra checks
The form's checkbox adds `extraChecks: true` to the POST body. The API runs up to seven additional requests only after a successful HTML response: robots.txt (GET, plain text capped at 64 KB), one same-origin sitemap declared there or the standard /sitemap.xml (HEAD), and at most five distinct same-origin internal links (HEAD). Queries, downloads, obvious action URLs, fragment-only and duplicate links are skipped. Secondary requests do not follow redirects; they use the same ten-second deadline, DNS validation and pinned connections. Failed or exhausted checks are explicitly Not checked. HTTP status alone does not verify robots rules or sitemap validity. The scanner never crawls deeper links.

## Activity notifications
Set the server-only environment variable `AUDIT_ACTIVITY_FORM_ID` to the separate activity Formspree form's ID. Leave it unset for local development. When a live audit gets a result, the API sends only the submitted domain and server-generated UTC timestamp, once per completed audit, to the fixed Formspree host. It skips IP literals and mock/blocked/failed scans. Notification failures are logged generically and never fail the scan; no retries. Formspree shares the submission quota across forms, so monitor usage to protect genuine inquiries. The scan form displays a disclosure about the activity log. Never use the SEO inquiry form ID for this setting.
