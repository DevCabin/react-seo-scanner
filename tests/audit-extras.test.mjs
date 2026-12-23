import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchLiveAudit, runExtraChecks } from '../.test-dist/api/audit.js';
const origin = 'https://example.com';
const page = new URL(origin + '/page');
const response = (status, html = null, extra = {}) => ({ status, headers: new Headers(), html, ...extra });

test('checks only bounded, distinct, same-origin targets and declared sitemap', async () => {
  const calls = [];
  const load = async (url, signal, options) => {
    calls.push([url.href, options]);
    if (url.pathname === '/robots.txt') return response(200, null, { robotsText: 'Sitemap: https://other.example/map.xml\nSitemap: /maps/site.xml' });
    return response(url.pathname === '/missing' ? 404 : 200);
  };
  const html = '<a href="#fragment">a</a><a href="/missing">b</a><a href="/missing#again">c</a><a href="https://other.example">d</a><a href="?logout=1">e</a><a href="/logout">f</a>' +
    Array.from({length: 8}, (_, i) => `<a href="/link${i}">link</a>`).join('');
  const result = await runExtraChecks(page, html, new AbortController().signal, load);
  assert.equal(result.sitemap.url, origin + '/maps/site.xml');
  assert.equal(result.sitemap.source, 'robots.txt');
  assert.equal(result.links.length, 5);
  assert.equal(result.links[0].status, 404);
  assert.equal(calls.length, 7);
  assert.ok(calls.every(([url]) => url.startsWith(origin + '/')));
  assert.ok(calls.slice(1).every(([,options]) => options.method === 'HEAD'));
});

test('fallback sitemap and unsupported HEAD are clearly labelled; redirects not followed', async () => {
  const calls = [];
  const load = async (url) => {
    calls.push(url.pathname);
    return response(url.pathname === '/robots.txt' ? 404 : url.pathname === '/sitemap.xml' ? 405 : 302);
  };
  const result = await runExtraChecks(page, '<a href="/redirect">link</a>', new AbortController().signal, load);
  assert.equal(result.sitemap.source, 'standard path');
  assert.equal(result.sitemap.status, 'Not checked');
  assert.equal(result.links[0].status, 302);
  assert.match(result.links[0].note, /not followed/);
  assert.deepEqual(calls, ['/robots.txt','/sitemap.xml','/redirect']);
});

test('exhausted deadline leaves extras unmeasured without further requests', async () => {
  const controller = new AbortController(); controller.abort();
  const result = await runExtraChecks(page, '<a href="/x">link</a>', controller.signal, async () => { throw new Error('should never call'); });
  assert.equal(result.robots.status, 'Not checked');
  assert.equal(result.sitemap.status, 'Not checked');
  assert.equal(result.links[0].status, 'Not checked');
});
test('extra failures preserve main audit and are opt-in', async () => {
  let calls = 0;
  const load = async () => {
    calls++;
    if (calls === 1) return response(200, '<title>Works</title><h1>Page</h1><a href="/x">link</a>');
    throw new Error('network failure');
  };
  const result = await fetchLiveAudit(page, load, true);
  assert.equal(result.audit.metadata.title, 'Works');
  assert.equal(result.audit.extraChecks.robots.status, 'Not checked');
  assert.equal(result.audit.extraChecks.links[0].status, 'Not checked');
  calls = 0;
  const noExtras = await fetchLiveAudit(page, load);
  assert.equal(calls, 1);
  assert.equal(noExtras.audit.extraChecks, undefined);
});
