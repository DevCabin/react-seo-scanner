import type { AuditApiResponse, AuditHop, AuditResult } from '../src/types/audit';

declare const process: { env: Record<string, string | undefined> };
declare const require: (moduleName: string) => { promises: { lookup: (hostname: string, options: { all: boolean }) => Promise<Array<{ address: string }>> } };

type RequestLike = { method?: string; body?: unknown; headers?: Record<string, string | string[] | undefined> };
type ResponseLike = { status: (code: number) => ResponseLike; json: (body: unknown) => void; setHeader?: (name: string, value: string) => void };

const NOT_CHECKED = 'Not checked' as const;
const LIVE_AUDITS_ENABLED = process.env.LIVE_AUDITS_ENABLED === 'true';
const ALLOWED_HOSTNAMES = new Set(['devcabin.com']);
const MAX_REDIRECTS = 5;
const MAX_RESPONSE_BYTES = 500_000;
const REQUEST_TIMEOUT_MS = 10_000;
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 10;
const requestLog = new Map<string, number[]>();

export const config = { api: { bodyParser: false } };

function json(res: ResponseLike, statusCode: number, body: unknown) {
  res.setHeader?.('Content-Type', 'application/json; charset=utf-8');
  return res.status(statusCode).json(body);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseBody(body: unknown): Record<string, unknown> | null {
  if (isRecord(body)) return body;
  if (body instanceof Uint8Array) body = new TextDecoder().decode(body);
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
  const chunks: Uint8Array[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  const total = chunks.reduce((size, chunk) => size + chunk.byteLength, 0);
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(bytes);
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

function isPrivateAddress(address: string): boolean {
  const value = address.toLowerCase().replace(/^::ffff:/, '');
  return value === '::1' || value === 'localhost' || value === '0.0.0.0'
    || /^10\.|^127\.|^169\.254\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(value)
    || /^(fc|fd|fe8|fe9|fea|feb)/.test(value);
}

async function assertPublicDestination(url: URL): Promise<void> {
  if (!ALLOWED_HOSTNAMES.has(url.hostname.toLowerCase())) throw new Error('Live audits are limited to exact controlled hostnames.');
  const dns = require('dns').promises;
  const addresses = await dns.lookup(url.hostname, { all: true });
  if (!addresses.length || addresses.some(({ address }) => isPrivateAddress(address))) throw new Error('The destination does not resolve to a public address.');
}

async function readLimitedBody(response: Response): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) throw new Error('Target response exceeded the size limit.');
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(bytes);
}

function textContent(value: string): string { return value.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim(); }
function allMatches(html: string, expression: RegExp): string[] { return [...html.matchAll(expression)].map((match) => textContent(match[1] ?? '')); }

export function parseAuditHtml(url: string, finalUrl: string, originalStatus: number, finalStatus: number, hops: AuditHop[], headers: Headers, html: string): AuditResult {
  const title = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const description = html.match(/<meta\b[^>]*name=["']description["'][^>]*content=["']([^"']*)["'][^>]*>/i)?.[1]
    ?? html.match(/<meta\b[^>]*content=["']([^"']*)["'][^>]*name=["']description["'][^>]*>/i)?.[1];
  const canonical = html.match(/<link\b[^>]*rel=["']canonical["'][^>]*href=["']([^"']*)["'][^>]*>/i)?.[1]
    ?? html.match(/<link\b[^>]*href=["']([^"']*)["'][^>]*rel=["']canonical["'][^>]*>/i)?.[1];
  const xRobotsTag = headers.get('x-robots-tag');
  const htmlNoindex = /<meta\b[^>]*name=["']robots["'][^>]*content=["'][^"']*noindex[^"']*["'][^>]*>/i.test(html)
    || /<meta\b[^>]*content=["'][^"']*noindex[^"']*["'][^>]*name=["']robots["'][^>]*>/i.test(html);
  const h1Text = allMatches(html, /<h1\b[^>]*>([\s\S]*?)<\/h1>/gi);
  const h2Text = allMatches(html, /<h2\b[^>]*>([\s\S]*?)<\/h2>/gi);
  const h3Text = allMatches(html, /<h3\b[^>]*>([\s\S]*?)<\/h3>/gi);
  const images = [...html.matchAll(/<img\b([^>]*)>/gi)].map((match) => match[1] ?? '');
  const withoutAlt = images.filter((attributes) => !/\balt\s*=/.test(attributes)).length;
  const withEmptyAlt = images.filter((attributes) => /\balt\s*=\s*["']\s*["']/.test(attributes)).length;
  return {
    url, mock: false,
    status: { originalUrl: url, finalUrl, originalStatus, finalStatus, redirects: hops.length, hops },
    metadata: { title: title === undefined ? NOT_CHECKED : textContent(title), description: description === undefined ? NOT_CHECKED : description.trim(), canonical: canonical === undefined ? NOT_CHECKED : canonical.trim() },
    robots: { noindex: htmlNoindex || (xRobotsTag?.toLowerCase().includes('noindex') ?? false), xRobotsTag: xRobotsTag ?? NOT_CHECKED },
    headings: { h1: h1Text.length, h2: h2Text.length, h3: h3Text.length, h1Text, h2Text, h3Text },
    images: { total: images.length, withoutAlt, withEmptyAlt }, warnings: [], unavailable: [], timestamp: new Date().toISOString(),
  };
}

async function fetchLiveAudit(input: URL): Promise<AuditApiResponse> {
  let current = input;
  const hops: AuditHop[] = [];
  let originalStatus = 0;
  let response: Response | null = null;
  let html = '';
  for (let attempt = 0; attempt <= MAX_REDIRECTS; attempt += 1) {
    await assertPublicDestination(current);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      response = await fetch(current, { redirect: 'manual', signal: controller.signal });
      if (attempt === 0) originalStatus = response.status;
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) break;
        if (attempt === MAX_REDIRECTS) throw new Error('The target exceeded the redirect limit.');
        hops.push({ url: current.toString(), status: response.status });
        current = new URL(location, current);
        continue;
      }
      const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
      if (contentType.includes('text/html') || contentType.includes('application/xhtml+xml')) {
        html = await readLimitedBody(response);
      }
      break;
    } finally { clearTimeout(timeout); }
  }
  if (!response) throw new Error('No response received.');
  return { mock: false, audit: parseAuditHtml(input.toString(), current.toString(), originalStatus, response.status, hops, response.headers, html) };
}

function clientKey(req: RequestLike): string {
  const forwarded = req.headers?.['x-forwarded-for'];
  return Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(',')[0]?.trim() || 'anonymous';
}
function allowRequest(key: string): boolean {
  const now = Date.now();
  const recent = (requestLog.get(key) ?? []).filter((time) => now - time < RATE_WINDOW_MS);
  if (recent.length >= RATE_LIMIT) return false;
  recent.push(now); requestLog.set(key, recent); return true;
}

export default async function handler(req: RequestLike, res: ResponseLike) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  if (!allowRequest(clientKey(req))) return json(res, 429, { error: 'Rate limit exceeded. Try again later.' });
  const body = parseBody(await readRequestBody(req));
  const target = parseHttpUrl(body?.url);
  if (!body || !target) return json(res, 400, { error: 'Request body must contain a valid HTTP(S) url.' });
  try {
    if (!LIVE_AUDITS_ENABLED) return json(res, 200, mockAudit(target.toString()));
    if (!ALLOWED_HOSTNAMES.has(target.hostname.toLowerCase())) return json(res, 400, { error: 'This hostname is not enabled for live audits.' });
    return json(res, 200, await fetchLiveAudit(target));
  } catch (error) {
    return json(res, 502, { error: error instanceof Error ? error.message : 'Audit failed.' });
  }
}
