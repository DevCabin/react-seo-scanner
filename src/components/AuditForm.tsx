import { useState } from 'react';
import { AuditResult, NOT_CHECKED } from '../types/audit';
import { decodeAuditResponse } from '../lib/auditApi';

interface AuditFormProps { onAuditComplete: (result: AuditResult) => void; }

const display = (value: unknown): string => value === NOT_CHECKED || value === null || value === undefined ? NOT_CHECKED : String(value);
const listDisplay = (value: unknown): string => Array.isArray(value) ? (value.length ? value.join(', ') : 'None found') : display(value);

const headingDisplay = (count: number | typeof NOT_CHECKED, labels: string[] | typeof NOT_CHECKED): string =>
  count === NOT_CHECKED ? NOT_CHECKED : count === 0 ? '0' : `${count} (${listDisplay(labels)})`;

const AuditForm = ({ onAuditComplete }: AuditFormProps) => {
  const [url, setUrl] = useState('');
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
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }),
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
        {error && <div className="error-message" role="alert">{error}</div>}
      </form>

      {lastResult && (
        <div className="audit-result">
          <h2>Audit Results {lastResult.mock && <small>(Mock data)</small>}</h2>
          <div className="result-summary">
            <p><strong>URL:</strong> {lastResult.url}</p>
            <p><strong>Target status:</strong> {display(lastResult.status.finalStatus)}{typeof lastResult.status.finalStatus === 'number' && lastResult.status.finalStatus === 404 ? ' (valid target finding)' : ''}</p>
            <p><strong>Title:</strong> {display(lastResult.metadata.title)}</p>
            <p><strong>Final URL:</strong> {display(lastResult.status.finalUrl)}</p>
            <p><strong>Redirects:</strong> {display(lastResult.status.redirects)}</p>
            {Array.isArray(lastResult.status.hops) && lastResult.status.hops.length > 0 && (
              <ol aria-label="Redirect hops">{lastResult.status.hops.map((hop, index) => <li key={index}>{hop.status} {hop.url}</li>)}</ol>
            )}
          </div>
          <div className="result-details">
            <h3>Metadata & robots</h3>
            <p><strong>Description:</strong> {display(lastResult.metadata.description)}</p>
            <p><strong>Canonical (HTML):</strong> {display(lastResult.metadata.canonical)}</p>
            <p><strong>Noindex (Google web):</strong> {lastResult.robots.noindex === true ? 'Detected' : lastResult.robots.noindex === false ? 'Not detected' : NOT_CHECKED}{lastResult.robots.noindexSources?.length ? ' (' + lastResult.robots.noindexSources.join(', ') + ')' : ''}</p>
            <p><strong>X-Robots-Tag:</strong> {display(lastResult.robots.xRobotsTag)}</p>
          </div>
          <div className="result-headings">
            <h3>Headings</h3>
            <p><strong>H1:</strong> {headingDisplay(lastResult.headings.h1, lastResult.headings.h1Text)}</p>
            <p><strong>H2:</strong> {headingDisplay(lastResult.headings.h2, lastResult.headings.h2Text)}</p>
            <p><strong>H3:</strong> {headingDisplay(lastResult.headings.h3, lastResult.headings.h3Text)}</p>
          </div>
          <div className="result-images">
            <h3>Images</h3>
            <p><strong>Total:</strong> {display(lastResult.images.total)}</p>
            <p><strong>Missing alt:</strong> {display(lastResult.images.withoutAlt)}</p>
            <p><strong>Empty alt:</strong> {display(lastResult.images.withEmptyAlt)}</p>
            {typeof lastResult.images.withEmptyAlt === 'number' && lastResult.images.withEmptyAlt > 0 && (
              <p><small>Empty alt can be intentional for decorative images.</small></p>
            )}
          </div>
          {lastResult.warnings.map((warning) => <p className="result-warning" key={warning}>{warning}</p>)}
          <p className="need-help">Need help fixing this? <a href="https://devcabin.com/contact" target="_blank" rel="noopener noreferrer">Talk to DevCabin</a></p>
        </div>
      )}
    </div>
  );
};

export default AuditForm;
