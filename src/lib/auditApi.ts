import type { AuditApiError, AuditApiResponse } from '../types/audit';

export async function decodeAuditResponse(response: Response): Promise<AuditApiResponse> {
  const contentType = response.headers.get('content-type') ?? '';
  const rawBody = await response.text();
  if (!contentType.toLowerCase().includes('application/json')) {
    throw new Error(`Audit API returned HTTP ${response.status} with a non-JSON response.`);
  }
  let payload: AuditApiResponse | AuditApiError;
  try {
    payload = JSON.parse(rawBody) as AuditApiResponse | AuditApiError;
  } catch {
    throw new Error(`Audit API returned HTTP ${response.status} with malformed JSON.`);
  }
  if (typeof payload !== 'object' || payload === null) {
    throw new Error(`Audit API returned HTTP ${response.status} without a JSON object.`);
  }
  if (!response.ok) {
    const message = 'error' in payload && payload.error ? payload.error : 'The audit API rejected the request.';
    throw new Error(`Audit API returned HTTP ${response.status}: ${message}`);
  }
  if (!('audit' in payload) || !payload.audit) {
    throw new Error(`Audit API returned HTTP ${response.status} without an audit result.`);
  }
  return payload;
}
