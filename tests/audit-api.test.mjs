import assert from 'node:assert/strict';
import test from 'node:test';
import handlerModule from '../.test-dist/api/audit.js';
import { decodeAuditResponse } from '../.test-dist/src/lib/auditApi.js';
import { fetchLiveAudit, parseAuditHtml } from '../.test-dist/api/audit.js';

const handler = handlerModule.default ?? handlerModule;

function invoke(method, body) {
  let statusCode;
  let responseBody;
  return handler(
    { method, body, headers: { 'x-forwarded-for': `test-${Math.random()}` } },
    { status(code) { statusCode = code; return this; }, json(bodyValue) { responseBody = bodyValue; }, setHeader() {} },
  ).then(() => ({ statusCode, body: responseBody }));
}

test('GET is rejected with JSON 405', async () => {
  const result = await invoke('GET');
  assert.equal(result.statusCode, 405);
  assert.equal(result.body.error, 'Method not allowed');
});

test('malformed JSON is rejected with JSON 400', async () => {
  const result = await invoke('POST', '{not json');
  assert.equal(result.statusCode, 400);
  assert.match(result.body.error, /valid HTTP\(S\) url/);
});

test('valid POST returns clearly labelled mock data without fetching', async () => {
  const result = await invoke('POST', JSON.stringify({ url: 'https://example.com/page' }));
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.mock, true);
  assert.equal(result.body.audit.mock, true);
  assert.equal(result.body.audit.status.finalStatus, 'Not checked');
});

test('text 404 responses are distinct from API errors', async () => {
  await assert.rejects(
    decodeAuditResponse(new Response('not found', { status: 404, headers: { 'content-type': 'text/plain' } })),
    /HTTP 404 with a non-JSON response/,
  );
});

test('malformed JSON responses include the HTTP status', async () => {
  await assert.rejects(
    decodeAuditResponse(new Response('{bad', { status: 502, headers: { 'content-type': 'application/json' } })),
    /HTTP 502 with malformed JSON/,
  );
});

test('JSON API errors include the HTTP status and server message', async () => {
  await assert.rejects(
    decodeAuditResponse(new Response(JSON.stringify({ error: 'upstream failed' }), { status: 500, headers: { 'content-type': 'application/json' } })),
    /HTTP 500: upstream failed/,
  );
});

test('successful JSON audits decode as one typed response', async () => {
  const response = await decodeAuditResponse(new Response(JSON.stringify({ mock: true, audit: { mock: true } }), { headers: { 'content-type': 'application/json' } }));
  assert.equal(response.mock, true);
  assert.equal(response.audit.mock, true);
});

test('a target HTTP 404 remains a valid measured finding', () => {
  const audit = parseAuditHtml('https://devcabin.com/missing', 'https://devcabin.com/missing', 404, 404, [], new Headers({ 'content-type': 'text/html' }), '<title>Not Found</title><h1>Missing</h1>');
  assert.equal(audit.status.finalStatus, 404);
  assert.deepEqual(audit.headings.h1Text, ['Missing']);
});

test('live heading result counts parsed HTML, not examples inside scripts or templates', async () => {
  const fixture = '<!doctype html><h1>First &amp; main</h1><H2>One <em>nested</em></H2><h2>Two</h2><!-- <h3>ignore</h3> --><script>const sample = "<h3>fake</h3>";</script><template><h3>inert</h3></template>';
  const { audit, mock } = await fetchLiveAudit(new URL('https://www.w3.org/'), async () => ({
    status: 200, headers: new Headers({ 'content-type': 'text/html' }), html: fixture,
  }));
  assert.equal(mock, false);
  assert.deepEqual(audit.headings, { h1: 1, h2: 2, h3: 0, h1Text: ['First & main'], h2Text: ['One nested', 'Two'], h3Text: [] });
  assert.equal(audit.metadata.title, 'Not found');
  assert.equal(audit.images.total, 0);
});

test('a non-HTML response has no measured heading counts', async () => {
  const { audit } = await fetchLiveAudit(new URL('https://www.w3.org/'), async () => ({
    status: 200, headers: new Headers({ 'content-type': 'application/pdf' }), html: null,
  }));
  assert.equal(audit.headings.h1, 'Not checked');
});

test('cross-host public redirect is counted before parsing the final page', async () => {
  const seen = [];
  const { audit } = await fetchLiveAudit(new URL('https://www.w3.org/start'), async (url) => {
    seen.push(url.hostname);
    return seen.length === 1
      ? { status: 301, headers: new Headers({ location: 'https://www.iana.org/finish' }), html: null }
      : { status: 200, headers: new Headers(), html: '<h3>Final page</h3>' };
  });
  assert.deepEqual(seen, ['www.w3.org', 'www.iana.org']);
  assert.equal(audit.status.redirects, 1);
  assert.equal(audit.status.originalStatus, 301);
  assert.equal(audit.headings.h3, 1);
});

test('reads title and meta description from the same HTML as headings', () => {
  const html = `<html><head>
    <TITLE>  Mugs &amp; More </TITLE>
    <meta property="og:description" content="Social preview">
    <meta content=" Coffee &amp; tea " NAME="DESCRIPTION">
    <meta name=description content="Duplicate">
    </head><body><svg><title>Icon label</title></svg><h1>Shop</h1></body></html>`;
  const audit = parseAuditHtml('https://example.com/', 'https://example.com/', 200, 200, [], new Headers(), html);
  assert.deepEqual(audit.metadata, { title: 'Mugs & More', description: 'Coffee & tea', canonical: 'Not found' });
  assert.equal(audit.headings.h1, 1);
});

test('distinguishes absent metadata from empty fields and unmeasured responses', () => {
  const audit = (html) => parseAuditHtml('https://example.com/', 'https://example.com/', 200, 200, [], new Headers(), html);
  assert.deepEqual(audit('<h1>Shop</h1>').metadata, { title: 'Not found', description: 'Not found', canonical: 'Not found' });
  assert.deepEqual(audit('<title> </title><meta name="description" content="">').metadata,
    { title: 'Empty', description: 'Empty', canonical: 'Not found' });
  assert.deepEqual(audit(null).metadata, { title: 'Not checked', description: 'Not checked', canonical: 'Not checked' });
});

test('reads the declared HTML canonical and resolves relative URLs without requesting them', () => {
  const audit = parseAuditHtml('https://example.com/old', 'https://example.com/a/current', 301, 200, [], new Headers(),
    '<head><base href="/catalog/"><link rel="alternate CANONICAL" href="mugs"></head>');
  assert.equal(audit.metadata.canonical, 'https://example.com/catalog/mugs');
});

test('reports HTML and HTTP noindex sources while preserving the raw header', () => {
  const audit = parseAuditHtml('https://example.com/', 'https://example.com/', 200, 200, [],
    new Headers({ 'x-robots-tag': 'Googlebot: noindex, nofollow' }),
    '<head><meta name="Robots" content="none"></head><body><meta name=googlebot content=NOINDEX></body>');
  assert.deepEqual(audit.robots, { noindex: true, xRobotsTag: 'Googlebot: noindex, nofollow',
    noindexSources: ['meta robots', 'meta googlebot', 'X-Robots-Tag'] });
});

test('does not treat other crawler rules or noimageindex as Google web noindex', () => {
  const audit = parseAuditHtml('https://example.com/', 'https://example.com/', 200, 200, [],
    new Headers({ 'x-robots-tag': 'otherbot: nofollow, noindex' }),
    '<meta name=googlebot-news content=noindex><meta name=robots content=noimageindex>');
  assert.equal(audit.robots.noindex, false);
  assert.deepEqual(audit.robots.noindexSources, []);
});

test('checks HTTP-only noindex on a non-HTML resource and keeps header lines separate', () => {
  const audit = parseAuditHtml('https://example.com/a.pdf', 'https://example.com/a.pdf', 200, 200, [],
    new Headers({ 'x-robots-tag': 'otherbot: nofollow, noindex' }), null, ['otherbot: nofollow', 'noindex']);
  assert.equal(audit.robots.noindex, true);
  assert.deepEqual(audit.robots.noindexSources, ['X-Robots-Tag']);
  assert.equal(audit.metadata.canonical, 'Not checked');
});

test('counts HTML images and separates missing alt from blank alt', () => {
  const html = `<img src="missing.png" data-alt="not the alt attribute">
    <IMG src="decorative.png" ALT="">
    <img src="whitespace.png" alt="  ">
    <picture><source srcset="mug.webp"><img src="mug.png" alt="Coffee mug"></picture>
    <img src="lazy.png" loading="lazy" alt="Mug handle">
    <svg><image href="vector.svg"></image></svg>
    <template><img src="not-on-page.png"></template>
    <!-- <img src="comment.png"> -->
    <script>const example = '<img src="example.png">';</script>`;
  const audit = parseAuditHtml('https://example.com/', 'https://example.com/', 200, 200, [], new Headers(), html);
  assert.deepEqual(audit.images, { total: 5, withoutAlt: 1, withEmptyAlt: 2 });
});

test('returns measured zeros for HTML without images and skips non-HTML files', () => {
  const audit = (html) => parseAuditHtml('https://example.com/', 'https://example.com/', 200, 200, [], new Headers(), html);
  assert.deepEqual(audit('<p>No images</p>').images, { total: 0, withoutAlt: 0, withEmptyAlt: 0 });
  assert.deepEqual(audit(null).images, { total: 'Not checked', withoutAlt: 'Not checked', withEmptyAlt: 'Not checked' });
});

test('JSON null error and success responses do not crash the decoder', async () => {
  for (const status of [200, 502]) {
    await assert.rejects(decodeAuditResponse(new Response('null', { status, headers: { 'content-type': 'application/json' } })), /without a JSON object/);
  }
});
