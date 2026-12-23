import type { AuditResult } from '../types/audit.js';

export type Finding = { id: string; priority: 'high' | 'review'; title: string; action: string };

// Use reported measurements only. No score, and no claim that Google has indexed a URL.
export function buildFindings(result: AuditResult): Finding[] {
  if (result.mock) return [];
  const findings: Finding[] = [];
  const add = (id: string, priority: Finding['priority'], title: string, action: string) =>
    findings.push({ id, priority, title, action });
  const status = result.status.finalStatus;
  if (typeof status !== 'number') return findings;
  if (status < 200 || status >= 300) {
    const priority = status === 404 || status === 410 || status >= 500 ? 'high' : 'review';
    add('status', priority, 'Page returned HTTP ' + status,
      'Check whether this response is intended. If the page should be public, resolve the response before optimizing its content.');
    return findings;
  }
  if (result.robots.noindex === true) {
    add('noindex', 'high', 'Noindex directive detected', 'If you want this page to appear in Google Search, review and remove the unintended noindex directive. Some pages are intentionally excluded.');
  }
  if (result.metadata.title === 'Not found' || result.metadata.title === 'Empty') {
    add('title', 'high', 'Missing or empty page title', 'Write a unique, descriptive title for this page.');
  }
  if (result.metadata.canonical === 'Empty' || result.metadata.canonical === 'Invalid URL') {
    add('canonical-invalid', 'review', 'Canonical tag needs attention', 'Check that the declared canonical points to a valid preferred page URL.');
  } else if (result.metadata.canonical === 'Not found') {
    add('canonical-missing', 'review', 'No HTML canonical declared', 'Consider whether an explicit preferred URL would help consolidate duplicate versions.');
  } else if (result.metadata.canonical !== 'Not checked' && typeof result.status.finalUrl === 'string' && result.status.finalUrl !== 'Not checked') {
    try {
      const declared = new URL(result.metadata.canonical);
      const final = new URL(result.status.finalUrl);
      declared.hash = ''; final.hash = '';
      if (declared.href !== final.href) add('canonical-different', 'review', 'Canonical points to a different URL', 'Confirm this is the intended preferred version. A different canonical is not necessarily an error.');
    } catch { /* The detailed report still displays the observed value. */ }
  }
  if (result.metadata.description === 'Not found' || result.metadata.description === 'Empty') {
    add('description', 'review', 'Missing or empty meta description', 'Write a concise description that gives searchers a reason to visit.');
  }
  if (result.headings.h1 === 0) add('h1-missing', 'review', 'No H1 heading in the returned HTML', 'Check the rendered page and give the main content a clear heading.');
  if (typeof result.headings.h1 === 'number' && result.headings.h1 > 1) {
    add('h1-multiple', 'review', 'Multiple H1 headings', 'Review the heading structure for clarity. Multiple H1s are not automatically an SEO error.');
  }
  if (typeof result.images.withoutAlt === 'number' && result.images.withoutAlt > 0) {
    add('alt', 'review', `${result.images.withoutAlt} image(s) missing alt attributes`, 'Add meaningful alt text to informative images and empty alt to decorative images.');
  }
  const broken = result.extraChecks?.links.filter(link => link.status === 404 || link.status === 410).length ?? 0;
  if (broken > 0) add('broken-links', 'review', `${broken} sampled internal link(s) returned 404 or 410`, 'Update or remove the broken destination, or restore the intended page. This is only a small sample.');
  return findings;
}
