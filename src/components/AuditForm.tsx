import { useState } from 'react';
import type { AuditResult } from '../types/audit';
import AuditReport from './AuditReport';
import { decodeAuditResponse } from '../lib/auditApi';

interface AuditFormProps { onAuditComplete: (result: AuditResult) => void; }

const AuditForm = ({ onAuditComplete }: AuditFormProps) => {
  const [url, setUrl] = useState('');
  const [includeExtras, setIncludeExtras] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<AuditResult | null>(null);

  const validateUrl = (inputUrl: string): boolean => {
    try {
      const parsed = new URL(inputUrl);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch { return false; }
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!url.trim()) { setError('Please enter a URL.'); return; }
    if (!validateUrl(url)) { setError('Please enter a valid URL (include http:// or https://).'); return; }
    setError(null); setIsLoading(true);
    try {
      const response = await fetch('/api/audit', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, extraChecks: includeExtras }),
      });
      const payload = await decodeAuditResponse(response);
      setLastResult(payload.audit); onAuditComplete(payload.audit);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Audit failed.');
    } finally { setIsLoading(false); }
  };

  return (
    <div className="audit-form-container">
      <form onSubmit={handleSubmit} className="audit-form">
        <div className="form-group">
          <label htmlFor="url">Page URL:</label>
          <input id="url" name="url" type="url" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://example.com/page" className="url-input" disabled={isLoading} />
        </div>
        <button type="submit" className="audit-button" disabled={isLoading}>{isLoading ? 'Auditing...' : 'Run Audit'}</button>
        <div className="checkbox-group">
          <label><input type="checkbox" checked={includeExtras} onChange={event => setIncludeExtras(event.target.checked)} disabled={isLoading} /> Include robots.txt, sitemap and a sample of internal links</label>
        </div>
        <p className="audit-privacy-note">We record the submitted website’s domain and time for activity tracking via Formspree. We do not send the page path, query string, or your contact information to this log. No email address is required.</p>
        {error && <div className="error-message" role="alert">{error}</div>}
      </form>

      {lastResult && <AuditReport result={lastResult} />}
    </div>
  );
};

export default AuditForm;
