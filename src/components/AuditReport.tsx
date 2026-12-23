import { type AuditResult, NOT_CHECKED } from '../types/audit.js';
import { buildFindings } from '../lib/auditFindings.js';

const display = (value: unknown): string => value === NOT_CHECKED || value === null || value === undefined ? NOT_CHECKED : String(value);
const listDisplay = (value: unknown): string => Array.isArray(value) ? (value.length ? value.join(', ') : 'None found') : display(value);

const headingDisplay = (count: number | typeof NOT_CHECKED, labels: string[] | typeof NOT_CHECKED): string =>
  count === NOT_CHECKED ? NOT_CHECKED : count === 0 ? '0' : `${count} (${listDisplay(labels)})`;

export default function AuditReport({ result }: { result: AuditResult }) {
  const findings = buildFindings(result);
  const measured = !result.mock && typeof result.status.finalStatus === 'number';
  return (
    <div className="audit-result">
      <h2>Audit Results {result.mock && <small>(Mock data)</small>}</h2>
      <section className="findings-summary" aria-labelledby="findings-title">
        <h3 id="findings-title">Start here</h3>
        {findings.length ? (
          <ul className="finding-list">
            {findings.map((finding) => (
              <li key={finding.id} className={`finding finding-${finding.priority}`}>
                <span className="finding-priority">{finding.priority === 'high' ? 'Priority' : 'Review'}</span>
                <strong>{finding.title}</strong>
                <p>{finding.action}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p>{!measured ? 'No live findings yet.' : result.unavailable.length > 0 ? 'Some checks were unavailable. Review the report below.' : 'No issues flagged by these basic checks. This does not guarantee rankings or indexing.'}</p>
        )}
      </section>
      <div className="result-summary">
        <p><strong>URL:</strong> {result.url}</p>
        <p><strong>Initial status:</strong> {display(result.status.originalStatus)}</p>
        <p><strong>Target status:</strong> {display(result.status.finalStatus)}{typeof result.status.finalStatus === 'number' && result.status.finalStatus === 404 ? ' (valid target finding)' : ''}</p>
        <p><strong>Title:</strong> {display(result.metadata.title)}</p>
        <p><strong>Final URL:</strong> {display(result.status.finalUrl)}</p>
        <p><strong>Redirects:</strong> {display(result.status.redirects)}</p>
        {Array.isArray(result.status.hops) && result.status.hops.length > 0 && (
          <ol aria-label="Redirect hops">{result.status.hops.map((hop, index) => <li key={index}>{hop.status} {hop.url}</li>)}</ol>
        )}
      </div>
      <div className="result-details">
        <h3>Metadata & robots</h3>
        <p><strong>Description:</strong> {display(result.metadata.description)}</p>
        <p><strong>Canonical (HTML):</strong> {display(result.metadata.canonical)}</p>
        <p><strong>Noindex (Google web):</strong> {result.robots.noindex === true ? 'Detected' : result.robots.noindex === false ? 'Not detected' : NOT_CHECKED}{result.robots.noindexSources?.length ? ' (' + result.robots.noindexSources.join(', ') + ')' : ''}</p>
        <p><strong>X-Robots-Tag:</strong> {display(result.robots.xRobotsTag)}</p>
      </div>
      <div className="result-headings">
        <h3>Headings</h3>
        <p><strong>H1:</strong> {headingDisplay(result.headings.h1, result.headings.h1Text)}</p>
        <p><strong>H2:</strong> {headingDisplay(result.headings.h2, result.headings.h2Text)}</p>
        <p><strong>H3:</strong> {headingDisplay(result.headings.h3, result.headings.h3Text)}</p>
      </div>
      <div className="result-images">
        <h3>Images</h3>
        <p><strong>Total:</strong> {display(result.images.total)}</p>
        <p><strong>Missing alt:</strong> {display(result.images.withoutAlt)}</p>
        <p><strong>Empty alt:</strong> {display(result.images.withEmptyAlt)}</p>
        {typeof result.images.withEmptyAlt === 'number' && result.images.withEmptyAlt > 0 && (
          <p><small>Empty alt can be intentional for decorative images.</small></p>
        )}
      </div>
      {result.extraChecks && (
        <section className="result-details">
          <h3>Extra checks</h3>
          <p><strong>robots.txt:</strong> {result.extraChecks.robots.url} — {display(result.extraChecks.robots.status)} {result.extraChecks.robots.note}</p>
          <p><strong>Sitemap ({result.extraChecks.sitemap.source}):</strong> {result.extraChecks.sitemap.url} — {display(result.extraChecks.sitemap.status)} {result.extraChecks.sitemap.note}</p>
          <h3>Internal link sample ({result.extraChecks.links.length})</h3>
          {result.extraChecks.links.length === 0 ? <p>No eligible links found in the returned HTML.</p> : (
            <ul>{result.extraChecks.links.map(link => (
              <li key={link.url}>{link.url} — {display(link.status)} {link.status === 404 || link.status === 410 ? '(broken URL)' : ''} {link.note}</li>
            ))}</ul>
          )}
          <p><small>{result.extraChecks.note}</small></p>
        </section>
      )}
      {result.warnings.map((warning) => <p className="result-warning" key={warning}>{warning}</p>)}
      <p className="need-help">Need help fixing this? <a href="https://www.devcabin.com/seo#audit" target="_blank" rel="noopener noreferrer">Talk to DevCabin</a></p>
    </div>
  );
}
