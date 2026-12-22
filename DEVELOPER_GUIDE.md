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

Live mode is deliberately off by default. When enabled, it currently allows only the exact hostname `devcabin.com`; suffixes and subdomains are not accepted. Each initial URL and redirect destination is revalidated, DNS results are checked for private/link-local/loopback addresses, redirects are manual and capped at five, requests have a ten-second timeout, response bodies are streamed with a 500 KB cap, and requests are rate-limited in memory.

The live parser reads returned HTML as text and never executes page scripts. It measures HTTP status, title, final URL, redirect chain, description, canonical, HTML/header noindex, H1–H3 counts/text, and missing versus empty image alt attributes. Whole-site crawling, robots.txt, sitemap, and link sampling are intentionally not part of this pass.

The safeguards are covered by code paths and mockable pure parsing tests. External DNS, redirect, timeout, and streamed-size behavior are not exercised against the network in the local suite, so live mode remains off unless those checks are explicitly reviewed and verified in a controlled environment.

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
