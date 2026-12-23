import assert from 'node:assert/strict';
import { Resolver } from 'node:dns/promises';
import { EventEmitter } from 'node:events';
import http from 'node:http';
import https from 'node:https';
import { syncBuiltinESMExports } from 'node:module';
import { Readable } from 'node:stream';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { fetchLiveAudit, parseAuditHtml } from '../.test-dist/api/audit.js';
import AuditReport from '../.test-dist/src/components/AuditReport.js';

const fixtureUrl = new URL('https://www.example.com/');
const publicAddress = '93.184.216.34';
const privateAddress = '127.0.0.1';

function fakeTransport(t, recordsByHost, respond) {
  const resolutions = [];
  const connections = [];
  t.mock.method(Resolver.prototype, 'resolve4', async function (hostname) {
    resolutions.push(hostname);
    assert.ok(Object.hasOwn(recordsByHost, hostname), 'Only declared DNS fixtures may be read');
    return recordsByHost[hostname];
  });
  t.mock.method(Resolver.prototype, 'resolve6', async () => []);
  const mockRequest = (url, options, callback) => {
    connections.push(url.hostname);
    const request = new EventEmitter();
    request.end = () => {
      options.lookup(url.hostname, {}, (error, address) => {
        assert.ifError(error);
        assert.equal(address, publicAddress, 'The request must use the vetted DNS answer');
      });
      const response = respond(url, options);
      options.signal.addEventListener('abort', () => response.destroy(options.signal.reason), { once: true });
      callback(response);
    };
    return request;
  };
  t.mock.method(http, 'request', mockRequest);
  t.mock.method(https, 'request', mockRequest);
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  return { resolutions, connections };
}

function reply(statusCode, headers, chunks = []) {
  const stream = Readable.from(chunks);
  Object.assign(stream, { statusCode, headers, headersDistinct: {} });
  return stream;
}

test('rejects a private URL before DNS or any connection', async (t) => {
  const trace = fakeTransport(t, {}, () => assert.fail('Unexpected connection'));
  await assert.rejects(fetchLiveAudit(new URL('https://' + privateAddress)), /Only public HTTP/);
  assert.deepEqual(trace.resolutions, []);
  assert.deepEqual(trace.connections, []);
});

test('rejects a private DNS answer before connecting', async (t) => {
  const trace = fakeTransport(t, { [fixtureUrl.hostname]: [privateAddress] }, () => assert.fail('Unexpected connection'));
  await assert.rejects(fetchLiveAudit(fixtureUrl), /did not resolve exclusively to public addresses/);
  assert.deepEqual(trace.resolutions, [fixtureUrl.hostname]);
  assert.deepEqual(trace.connections, []);
});

test('re-checks a redirect host and never connects to its private DNS address', async (t) => {
  const next = 'redirect.example.com';
  const trace = fakeTransport(t, { [fixtureUrl.hostname]: [publicAddress], [next]: [privateAddress] }, () =>
    reply(302, { location: 'https://' + next + '/' }));
  await assert.rejects(fetchLiveAudit(fixtureUrl), /did not resolve exclusively to public addresses/);
  assert.deepEqual(trace.resolutions, [fixtureUrl.hostname, next]);
  assert.deepEqual(trace.connections, [fixtureUrl.hostname]);
});

test('rejects an oversized HTML stream and destroys the response', async (t) => {
  const stream = reply(200, { 'content-type': 'text/html' }, [Buffer.alloc(250_000), Buffer.alloc(250_001)]);
  fakeTransport(t, { [fixtureUrl.hostname]: [publicAddress] }, () => stream);
  await assert.rejects(fetchLiveAudit(fixtureUrl), /response exceeded the size limit/i);
  assert.equal(stream.destroyed, true);
});

test('the request deadline also cancels an in-progress response body', async (t) => {
  const controller = new AbortController();
  t.mock.method(AbortSignal, 'timeout', (milliseconds) => {
    assert.equal(milliseconds, 10_000);
    return controller.signal;
  });
  const replyBody = new Readable({
    read() {
      this.push(Buffer.from('<h1>Partial response'));
      queueMicrotask(() => controller.abort(new DOMException('Audit deadline reached', 'TimeoutError')));
    },
  });
  Object.assign(replyBody, { statusCode: 200, headers: { 'content-type': 'text/html' }, headersDistinct: {} });
  fakeTransport(t, { [fixtureUrl.hostname]: [publicAddress] }, () => replyBody);
  await assert.rejects(fetchLiveAudit(fixtureUrl), { name: 'TimeoutError' });
  assert.equal(replyBody.destroyed, true);
});

test('the actual React report escapes tag-shaped input from the parsed page', () => {
  const audit = parseAuditHtml(fixtureUrl.href, fixtureUrl.href, 200, 200, [],
    new Headers({ 'x-robots-tag': '<custom-tag>Header</custom-tag>' }),
    '<title>&lt;custom-tag&gt;Title&lt;/custom-tag&gt;</title>'
      + '<meta name="description" content="&lt;custom-tag&gt;Description&lt;/custom-tag&gt;">'
      + '<h1>&lt;custom-tag&gt;Heading&lt;/custom-tag&gt;</h1>');
  const html = renderToStaticMarkup(createElement(AuditReport, { result: audit }));
  for (const text of ['Title', 'Description', 'Heading', 'Header']) {
    assert.ok(html.includes('&lt;custom-tag&gt;' + text + '&lt;/custom-tag&gt;'));
  }
  assert.ok(!html.includes('<custom-tag>'));
});

test('unexpected diagnostics are not exposed to the caller', async () => {
  const { publicAuditError } = await import('../.test-dist/api/audit.js');
  assert.doesNotMatch(publicAuditError(new Error('INTERNAL_TEST_MARKER: sensitive URL')), /INTERNAL_TEST_MARKER/);
  assert.match(publicAuditError(new DOMException('test', 'TimeoutError')), /time limit/);
});

test('extra requests use vetted DNS, GET for robots and HEAD for the bounded sample', async (t) => {
  const calls = [];
  const trace = fakeTransport(t, { [fixtureUrl.hostname]: [publicAddress] }, (url, options) => {
    calls.push([url.pathname, options.method]);
    if (url.pathname === '/') return reply(200, {'content-type': 'text/html'}, ['<title>Test</title><a href="/missing">link</a><a href="https://different.example/">external</a>']);
    if (url.pathname === '/robots.txt') return reply(200, {'content-type': 'text/plain'}, ['Sitemap: /map.xml']);
    if (url.pathname === '/map.xml') return reply(302, {location: 'https://different.example/'});
    return reply(404, {});
  });
  const result = await fetchLiveAudit(fixtureUrl, undefined, true);
  assert.equal(result.audit.extraChecks.links[0].status, 404);
  assert.equal(result.audit.extraChecks.sitemap.status, 302);
  assert.equal(result.audit.extraChecks.sitemap.source, 'robots.txt');
  assert.deepEqual(calls, [['/','GET'],['/robots.txt','GET'],['/map.xml','HEAD'],['/missing','HEAD']]);
  assert.deepEqual(trace.resolutions, Array(4).fill(fixtureUrl.hostname));
});
