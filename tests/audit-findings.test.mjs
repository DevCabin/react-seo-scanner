import assert from 'node:assert/strict';
import test from 'node:test';
import { buildFindings } from '../.test-dist/src/lib/auditFindings.js';
import { parseAuditHtml } from '../.test-dist/api/audit.js';
const url = 'https://example.com/page';
const fixture = (html, status = 200, headers = {}) => parseAuditHtml(url, url, status, status, [], new Headers(headers), html);

test('failed status suppresses misleading missing-HTML recommendations', () => {
  assert.deepEqual(buildFindings(fixture('<h1>Error</h1>', 404)).map(f => f.id), ['status']);
});
test('noindex and missing title precede review suggestions', () => {
  const findings = buildFindings(fixture('<meta name="robots" content="noindex"><h1>Page</h1><img src="a">'));
  assert.deepEqual(findings.slice(0,2).map(f => f.id), ['noindex','title']);
  assert.ok(findings.some(f => f.id === 'alt'));
});
test('non-HTML and mock responses do not create missing content findings', () => {
  assert.deepEqual(buildFindings(fixture(null)), []);
  assert.deepEqual(buildFindings({...fixture('<h1>Page</h1>'), mock: true}), []);
});
test('decorative alt, alternate canonical and multiple H1 are not high priority', () => {
  const result = fixture('<title>Page</title><meta name="description" content="Some text"><link rel="canonical" href="/other"><h1>One</h1><h1>Two</h1><img alt="">');
  assert.deepEqual(buildFindings(result).map(f => [f.id,f.priority]), [['canonical-different','review'],['h1-multiple','review']]);
});
test('complete basic fixture has no flagged findings', () => {
  assert.deepEqual(buildFindings(fixture('<title>Page</title><meta name="description" content="Some text"><link rel="canonical" href="/page"><h1>One</h1><img alt="Photo">')), []);
});
