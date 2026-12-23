import type { AuditApiResponse, AuditHop, AuditResult, ExtraChecks, SampleCheck } from '../src/types/audit';

import { Resolver } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { parse, type DefaultTreeAdapterMap } from 'parse5';
import ipaddr from 'ipaddr.js';
import { sendAuditActivity } from '../src/lib/auditActivity.js';

type RequestLike = { method?: string; body?: unknown; headers?: Record<string, string | string[] | undefined> };
type ResponseLike = { status: (code: number) => ResponseLike; json: (body: unknown) => void; setHeader?: (name: string, value: string) => void };

const NOT_CHECKED = 'Not checked' as const;
const LIVE_AUDITS_ENABLED = process.env.LIVE_AUDITS_ENABLED === 'true';
const MAX_REDIRECTS = 5;
const MAX_RESPONSE_BYTES = 500_000;
const REQUEST_TIMEOUT_MS = 10_000;
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 10;
const requestLog = new Map<string, number[]>();
// Only intentionally authored diagnostic messages may leave the API.
class AuditFailure extends Error {}
export function publicAuditError(error: unknown): string {
  if (error instanceof AuditFailure) return error.message;
  if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
    return 'The target did not respond within the audit time limit.';
  }
  return 'The target could not be audited. Check that it is publicly reachable and try again.';
}

export const config = { api: { bodyParser: false } };

function json(res: ResponseLike, statusCode: number, body: unknown) {
  res.setHeader?.('Content-Type', 'application/json; charset=utf-8');
  return res.status(statusCode).json(body);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseBody(body: unknown): Record<string, unknown> | null {
  if (body instanceof Uint8Array) body = new TextDecoder().decode(body);
  if (isRecord(body)) return body;
  if (typeof body !== 'string') return null;
  try {
    const parsed: unknown = JSON.parse(body);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function readRequestBody(req: RequestLike): Promise<unknown> {
  try {
    if (req.body !== undefined) return req.body;
  } catch {
    // Vercel's request-body getter can throw on malformed JSON before exposing the stream.
    // Convert that platform exception into the handler's normal 400 path.
    return '__MALFORMED_JSON__';
  }
  const stream = req as RequestLike & AsyncIterable<Uint8Array>;
  if (typeof stream[Symbol.asyncIterator] !== 'function') return undefined;
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    const bytes = Buffer.from(chunk);
    total += bytes.length;
    if (total > 8192) throw new Error('Request body is too large.');
    chunks.push(bytes);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseHttpUrl(value: unknown): URL | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const parsed = new URL(value);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) return null;
    return parsed;
  } catch { return null; }
}

function mockAudit(url: string): AuditApiResponse {
  const audit: AuditResult = {
    url, mock: true,
    status: { originalUrl: url, finalUrl: NOT_CHECKED, originalStatus: NOT_CHECKED, finalStatus: NOT_CHECKED, redirects: NOT_CHECKED, hops: NOT_CHECKED },
    metadata: { title: NOT_CHECKED, description: NOT_CHECKED, canonical: NOT_CHECKED },
    robots: { noindex: NOT_CHECKED, xRobotsTag: NOT_CHECKED },
    headings: { h1: NOT_CHECKED, h2: NOT_CHECKED, h3: NOT_CHECKED, h1Text: NOT_CHECKED, h2Text: NOT_CHECKED, h3Text: NOT_CHECKED },
    images: { total: NOT_CHECKED, withoutAlt: NOT_CHECKED, withEmptyAlt: NOT_CHECKED },
    warnings: ['Live fetching is disabled; this is mock data.'],
    unavailable: ['All target-page measurements'], timestamp: new Date().toISOString(),
  };
  return { mock: true, audit };
}

function isPublicAddress(address: string): boolean {
  try {
    const ip = ipaddr.parse(address);
    if (ip.range() !== 'unicast') return false;
    if (ip instanceof ipaddr.IPv6) return ip.match(ipaddr.IPv6.parse('2000::'), 3);
    return true;
  } catch {
    return false;
  }
}

export function isAllowedAuditUrl(url: URL): boolean {
  if (!['https:', 'http:'].includes(url.protocol) || url.port || url.username || url.password) return false;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (ipaddr.isValid(host)) return isPublicAddress(host);
  const domain = host.replace(/\.$/, '');
  return domain.includes('.') && !/\.(?:localhost|local|internal|test|invalid|example|home\.arpa)$/i.test(domain)
    && domain.split('.').every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

type HtmlNode = DefaultTreeAdapterMap['node'];
type Element = DefaultTreeAdapterMap['element'];
const isElement = (node: HtmlNode): node is Element => 'tagName' in node;

function nodesIn(root: HtmlNode): HtmlNode[] {
  const result: HtmlNode[] = [];
  const pending = [root];
  while (pending.length) {
    const node = pending.pop()!;
    if (isElement(node) && ['script', 'style', 'template'].includes(node.tagName)) continue;
    result.push(node);
    if ('childNodes' in node) for (let i = node.childNodes.length - 1; i >= 0; i--) pending.push(node.childNodes[i]);
  }
  return result;
}
const visibleText = (node: HtmlNode) => nodesIn(node).flatMap((part) => 'value' in part ? [part.value] : []).join('').replace(/\s+/g, ' ').trim();

// A header can apply to all crawlers or name one crawler before its rules.
const headerRulesWithValues = new Set(['max-snippet', 'max-image-preview', 'max-video-preview', 'unavailable_after']);
function headerHasWebNoindex(line: string): boolean {
  let scope = '';
  for (const chunk of line.toLowerCase().split(',')) {
    let rule = chunk.trim();
    const prefix = rule.match(/^([\w*-]+)\s*:\s*(.*)$/);
    if (prefix && !headerRulesWithValues.has(prefix[1])) {
      scope = prefix[1];
      rule = prefix[2].trim();
    }
    if ((!scope || scope === '*' || scope === 'googlebot') && (rule === 'noindex' || rule === 'none')) return true;
  }
  return false;
}

export function parseAuditHtml(url: string, finalUrl: string, originalStatus: number, finalStatus: number, hops: AuditHop[], headers: Headers, html: string | null, robotsHeaders?: readonly string[]): AuditResult {
  const xRobotsTag = headers.get('x-robots-tag');
  const headerNoindex = (robotsHeaders ?? (xRobotsTag === null ? [] : [xRobotsTag])).some(headerHasWebNoindex);
  const base = { url, mock: false, status: { originalUrl: url, finalUrl, originalStatus, finalStatus, redirects: hops.length, hops }, timestamp: new Date().toISOString() };
  if (html === null) return {
    ...base,
    metadata: { title: NOT_CHECKED, description: NOT_CHECKED, canonical: NOT_CHECKED },
    robots: { noindex: headerNoindex, xRobotsTag: xRobotsTag ?? 'Not present', noindexSources: headerNoindex ? ['X-Robots-Tag'] : [] },
    headings: { h1: NOT_CHECKED, h2: NOT_CHECKED, h3: NOT_CHECKED, h1Text: NOT_CHECKED, h2Text: NOT_CHECKED, h3Text: NOT_CHECKED },
    images: { total: NOT_CHECKED, withoutAlt: NOT_CHECKED, withEmptyAlt: NOT_CHECKED },
    warnings: ['The response was not HTML, so page-content checks were skipped.'], unavailable: ['HTML checks'],
  };

  const document = parse(html);
  const root = document.childNodes.filter(isElement).find((node) => node.tagName === 'html');
  const head = root?.childNodes.filter(isElement).find((node) => node.tagName === 'head');
  const headElements = head?.childNodes.filter(isElement) ?? [];
  const attribute = (node: Element, name: string) => node.attrs.find((attr) => attr.name === name)?.value;
  const title = headElements.find((node) => node.tagName === 'title');
  const description = headElements
    .filter((node) => node.tagName === 'meta' && attribute(node, 'name')?.trim().toLowerCase() === 'description')
    .map((node) => attribute(node, 'content'))
    .find((content) => content !== undefined);
  const elements = nodesIn(document).filter(isElement);
  const images = elements.filter((node) => node.tagName === 'img' && node.namespaceURI === 'http://www.w3.org/1999/xhtml');
  const imageAlts = images.map((image) => attribute(image, 'alt'));
  const imageCounts = {
    total: images.length,
    withoutAlt: imageAlts.filter((alt) => alt === undefined).length,
    withEmptyAlt: imageAlts.filter((alt) => alt !== undefined && alt.trim() === '').length,
  };
  const canonicalTags = headElements.filter((node) => node.tagName === 'link'
    && (attribute(node, 'rel') ?? '').toLowerCase().split(/\s+/).includes('canonical'));
  const canonicalHref = canonicalTags[0] ? attribute(canonicalTags[0], 'href')?.trim() : undefined;
  const baseHref = headElements.find((node) => node.tagName === 'base' && attribute(node, 'href') !== undefined);
  let canonical = 'Not found';
  const warnings = ['Results use the server’s HTML response, not JavaScript-rendered content.'];
  if (canonicalTags.length > 1) warnings.push('Multiple HTML canonical tags found; showing the first.');
  if (canonicalTags.length > 0) {
    canonical = 'Empty';
    if (canonicalHref) {
      try {
        const assetBase = baseHref ? new URL(attribute(baseHref, 'href')!, finalUrl) : finalUrl;
        const candidate = new URL(canonicalHref, assetBase);
        canonical = ['http:', 'https:'].includes(candidate.protocol) ? candidate.href : 'Invalid URL';
      } catch { canonical = 'Invalid URL'; }
    }
  }

  const noindexSources: string[] = [];
  for (const node of elements) {
    if (node.tagName !== 'meta') continue;
    const name = attribute(node, 'name')?.trim().toLowerCase();
    if (name !== 'robots' && name !== 'googlebot') continue;
    const rules = (attribute(node, 'content') ?? '').toLowerCase().split(/[\s,]+/);
    if ((rules.includes('noindex') || rules.includes('none')) && !noindexSources.includes('meta ' + name)) noindexSources.push('meta ' + name);
  }
  if (headerNoindex) noindexSources.push('X-Robots-Tag');
  const headings = (level: string) => elements.filter((node) => node.tagName === level).map(visibleText);
  const [h1Text, h2Text, h3Text] = ['h1','h2','h3'].map(headings);
  return {
    ...base,
    metadata: {
      title: title ? visibleText(title) || 'Empty' : 'Not found',
      description: description === undefined ? 'Not found' : description.trim() || 'Empty',
      canonical,
    },
    robots: { noindex: noindexSources.length > 0, xRobotsTag: xRobotsTag ?? 'Not present', noindexSources },
    headings: { h1: h1Text.length, h2: h2Text.length, h3: h3Text.length, h1Text, h2Text, h3Text },
    images: imageCounts, warnings, unavailable: [],
  };
}

type PageOptions = { method?: 'GET' | 'HEAD'; readRobots?: boolean };
type PageResponse = { status: number; headers: Headers; html: string | null; robotsHeaders?: string[]; robotsText?: string };

async function getPage(url: URL, signal: AbortSignal, options: PageOptions = {}) {
  if (!isAllowedAuditUrl(url)) throw new AuditFailure('Only public HTTP(S) destinations on standard ports can be audited.');
  signal.throwIfAborted();
  const host = url.hostname.replace(/^\[|\]$/g, '');
  let addresses: string[];
  if (ipaddr.isValid(host)) {
    addresses = [host];
  } else {
    const resolver = new Resolver({ timeout: 2000, tries: 1 });
    const cancel = () => resolver.cancel();
    signal.addEventListener('abort', cancel, { once: true });
    try {
      const records = await Promise.allSettled([resolver.resolve4(host), resolver.resolve6(host)]);
      addresses = records.flatMap((record) => record.status === 'fulfilled' ? record.value : []);
    } finally {
      signal.removeEventListener('abort', cancel);
    }
  }
  if (!addresses.length || addresses.some((address) => !isPublicAddress(address))) {
    throw new AuditFailure('The target did not resolve exclusively to public addresses.');
  }
  signal.throwIfAborted();
  const address = addresses[0];
  const family = ipaddr.parse(address).kind() === 'ipv6' ? 6 : 4;
  const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise<PageResponse>((resolve, reject) => {
    const outbound = request(url, {
      signal, agent: false, family, method: options.method ?? 'GET',
      lookup: (_hostname, _options, callback) => callback(null, address, family),
      headers: { 'User-Agent': 'DevCabin SEO Auditor', Accept: options.readRobots ? 'text/plain' : 'text/html, application/xhtml+xml', 'Accept-Encoding': 'identity' },
    }, (response) => {
      void (async () => {
        const status = response.statusCode;
        if (status === undefined) throw new AuditFailure('The target returned no HTTP status.');
        const headers = new Headers();
        for (const [name, value] of Object.entries(response.headers)) {
          if (Array.isArray(value)) value.forEach((part) => headers.append(name, part));
          else if (typeof value === 'string') headers.set(name, value);
        }
        const robotsHeaders = response.headersDistinct['x-robots-tag'] ?? [];
        const mime = headers.get('content-type')?.split(';')[0].trim().toLowerCase();
        const isHtml = !options.readRobots && options.method !== 'HEAD' && (mime === 'text/html' || mime === 'application/xhtml+xml') && ![301,302,303,307,308].includes(status);
        const isRobots = options.readRobots === true && status === 200 && mime === 'text/plain';
        if (!isHtml && !isRobots) {
          response.destroy();
          resolve({ status, headers, html: null, robotsHeaders });
          return;
        }
        const encoding = headers.get('content-encoding')?.toLowerCase();
        if (encoding && encoding !== 'identity') { response.destroy(); throw new AuditFailure('The target returned unsupported content encoding.'); }
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const value of response) {
          const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
          size += chunk.length;
          if (size > (isRobots ? 64_000 : MAX_RESPONSE_BYTES)) { response.destroy(); throw new AuditFailure('Target response exceeded the size limit.'); }
          chunks.push(chunk);
        }
        const body = Buffer.concat(chunks).toString('utf8');
        resolve({ status, headers, html: isHtml ? body : null, robotsHeaders, ...(isRobots ? { robotsText: body } : {}) });
      })().catch(reject);
    });
    outbound.once('error', reject);
    outbound.end();
  });
}

// Extra checks are a bounded opt-in sample. They never follow redirects or fetch another origin.
const MAX_SAMPLE_LINKS = 5;
const MAX_EXTRA_REQUESTS = 2 + MAX_SAMPLE_LINKS;

function sampleLinks(html: string | null, pageUrl: URL): URL[] {
  if (!html) return [];
  const elements = nodesIn(parse(html)).filter(isElement);
  const baseNode = elements.find(node => node.tagName === 'base' && node.attrs.some(a => a.name === 'href'));
  let assetBase = pageUrl;
  try { if (baseNode) assetBase = new URL(baseNode.attrs.find(a => a.name === 'href')!.value, pageUrl); } catch { /* use page URL */ }
  const seen = new Set<string>();
  const original = new URL(pageUrl.href); original.hash = '';
  const candidates: URL[] = [];
  for (const node of elements) {
    if (node.tagName !== 'a' || node.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue;
    const href = node.attrs.find(a => a.name === 'href')?.value.trim();
    if (!href || href.startsWith('#') || node.attrs.some(a => a.name === 'download')) continue;
    try {
      const link = new URL(href, assetBase);
      link.hash = '';
      if (link.origin !== pageUrl.origin || !isAllowedAuditUrl(link) || link.search ||
          /(?:^|\/)(?:logout|signout|checkout|cart|delete|remove|unsubscribe)(?:\/|$)/i.test(link.pathname) ||
          link.href === original.href || seen.has(link.href)) continue;
      seen.add(link.href); candidates.push(link);
      if (candidates.length === MAX_SAMPLE_LINKS) break;
    } catch { /* ignore invalid URL */ }
  }
  return candidates;
}

export async function runExtraChecks(pageUrl: URL, html: string | null, signal: AbortSignal, loadPage: typeof getPage = getPage): Promise<ExtraChecks> {
  let remaining = MAX_EXTRA_REQUESTS;
  const check = async (url: URL, options: PageOptions): Promise<{ result: SampleCheck; text?: string }> => {
    if (remaining === 0 || signal.aborted) return { result: { url: url.href, status: NOT_CHECKED, note: 'Audit time or request budget exhausted.' } };
    if (url.origin !== pageUrl.origin || !isAllowedAuditUrl(url)) return { result: { url: url.href, status: NOT_CHECKED, note: 'Destination outside this page’s public origin.' } };
    remaining--;
    try {
      const response = await loadPage(url, signal, options);
      if (options.method === 'HEAD' && [405,501].includes(response.status)) {
        return { result: { url: url.href, status: NOT_CHECKED, note: 'Server does not support HEAD requests.' } };
      }
      const note = [301,302,303,307,308].includes(response.status) ? 'Redirect not followed in this sample.'
        : options.readRobots && response.status === 200 && response.robotsText === undefined ? 'HTTP 200; plain-text robots.txt not confirmed.'
        : undefined;
      return { result: { url: url.href, status: response.status, ...(note ? { note } : {}) }, text: response.robotsText };
    } catch {
      return { result: { url: url.href, status: NOT_CHECKED, note: 'Request could not be completed.' } };
    }
  };
  const robots = await check(new URL('/robots.txt', pageUrl), { readRobots: true });
  let sitemapUrl = new URL('/sitemap.xml', pageUrl);
  let sitemapSource: ExtraChecks['sitemap']['source'] = 'standard path';
  const declared = robots.text?.split(/\r?\n/).flatMap(line => {
    const match = line.match(/^\s*sitemap\s*:\s*(\S+)/i);
    return match ? [match[1]] : [];
  }) ?? [];
  for (const value of declared) {
    try {
      const candidate = new URL(value, pageUrl);
      candidate.hash = '';
      if (candidate.origin === pageUrl.origin && isAllowedAuditUrl(candidate) && !candidate.search) {
        sitemapUrl = candidate; sitemapSource = 'robots.txt'; break;
      }
    } catch { /* skip invalid or external declaration */ }
  }
  const sitemap = await check(sitemapUrl, { method: 'HEAD' });
  const links: SampleCheck[] = [];
  for (const link of sampleLinks(html, pageUrl)) {
    links.push((await check(link, { method: 'HEAD' })).result);
  }
  return { robots: robots.result, sitemap: { ...sitemap.result, source: sitemapSource }, links,
    note: 'HTTP availability only. Robots rules, XML validity and indexing are not evaluated. Up to five distinct same-origin links without query strings are sampled using HEAD; redirects are not followed.' };
}

export async function fetchLiveAudit(input: URL, loadPage: typeof getPage = getPage, includeExtras = false): Promise<AuditApiResponse> {
  const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  let current = input;
  const hops: AuditHop[] = [];
  let originalStatus: number | undefined;
  for (;;) {
    if (!isAllowedAuditUrl(current)) throw new AuditFailure('Only public HTTP(S) destinations on standard ports can be audited.');
    const page = await loadPage(current, signal);
    originalStatus ??= page.status;
    const location = page.headers.get('location');
    if (location && [301,302,303,307,308].includes(page.status)) {
      if (hops.length >= MAX_REDIRECTS) throw new AuditFailure('The target exceeded the redirect limit.');
      hops.push({ url: current.href, status: page.status });
      current = new URL(location, current);
      continue;
    }
    const audit = parseAuditHtml(input.href, current.href, originalStatus, page.status, hops, page.headers, page.html, page.robotsHeaders);
    if (includeExtras && page.status >= 200 && page.status < 300 && page.html !== null) {
      audit.extraChecks = await runExtraChecks(current, page.html, signal, loadPage);
    } else if (includeExtras) {
      audit.warnings.push('Extra checks skipped because the final response was not a successful HTML page.');
    }
    return { mock: false, audit };
  }
}

function clientKey(req: RequestLike): string {
  const forwarded = req.headers?.['x-forwarded-for'];
  return Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(',')[0]?.trim() || 'anonymous';
}
function allowRequest(key: string): boolean {
  const now = Date.now();
  for (const [id, times] of requestLog) if (now - times[times.length - 1] >= RATE_WINDOW_MS) requestLog.delete(id);
  if (!requestLog.has(key) && requestLog.size >= 1000) return false;
  const recent = (requestLog.get(key) ?? []).filter((time) => now - time < RATE_WINDOW_MS);
  if (recent.length >= RATE_LIMIT) return false;
  recent.push(now); requestLog.set(key, recent); return true;
}

export default async function handler(req: RequestLike, res: ResponseLike) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  if (!allowRequest(clientKey(req))) return json(res, 429, { error: 'Rate limit exceeded. Try again later.' });
  let body: ReturnType<typeof parseBody>;
  try { body = parseBody(await readRequestBody(req)); }
  catch { return json(res, 400, { error: 'Request body could not be read.' }); }
  const target = parseHttpUrl(body?.url);
  if (!body || !target) return json(res, 400, { error: 'Request body must contain a valid HTTP(S) url.' });
  try {
    if (!LIVE_AUDITS_ENABLED) return json(res, 200, mockAudit(target.toString()));
    if (!isAllowedAuditUrl(target)) return json(res, 400, { error: 'Only public HTTP(S) destinations on standard ports can be audited.' });
    const submittedAt = new Date().toISOString();
    const result = await fetchLiveAudit(target, getPage, body.extraChecks === true);
    const notice = await sendAuditActivity(target, submittedAt);
    if (notice === 'failed') console.warn('Audit activity notification could not be delivered.');
    return json(res, 200, result);
  } catch (error) {
    return json(res, 502, { error: publicAuditError(error) });
  }
}
