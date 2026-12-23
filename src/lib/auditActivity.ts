import ipaddr from 'ipaddr.js';

// The caller invokes this only after a live audit has returned a public HTTP response.
// Do not send the visitor's IP, submitted path, query, fragment, headers or page contents.
export async function sendAuditActivity(
  target: URL,
  submittedAt: string,
  formId = process.env.AUDIT_ACTIVITY_FORM_ID,
  send: typeof fetch = fetch,
): Promise<'sent' | 'skipped' | 'failed'> {
  const domain = target.hostname.toLowerCase().replace(/\.$/, '');
  if (!formId || !/^[a-zA-Z0-9]{6,32}$/.test(formId) ||
      !['http:', 'https:'].includes(target.protocol) ||
      target.username || target.password || ipaddr.isValid(domain.replace(/^\[|\]$/g, '')) ||
      !domain.includes('.') || domain.length > 253) return 'skipped';

  try {
    const response = await send('https://formspree.io/f/' + formId, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ domain, submitted_at: submittedAt }),
      signal: AbortSignal.timeout(1500),
      redirect: 'error',
    });
    // No Formspree response content is needed by the caller.
    await response.body?.cancel().catch(() => {});
    return response.ok ? 'sent' : 'failed';
  } catch {
    return 'failed';
  }
}
