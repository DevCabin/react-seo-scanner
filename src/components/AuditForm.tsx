import React, { useState, useRef } from 'react';
import { AuditResult } from '../types/audit';

interface AuditFormProps {
  onAuditComplete: (result: AuditResult) => void;
}

const AuditForm: React.FC<AuditFormProps> = ({ onAuditComplete }) => {
  const [url, setUrl] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<AuditResult | null>(null);
  const [showExtraChecks, setShowExtraChecks] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const validateUrl = (inputUrl: string): boolean => {
    try {
      const urlObj = new URL(inputUrl);
      return urlObj.protocol === 'http:' || urlObj.protocol === 'https:';
    } catch (e) {
      return false;
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    
    if (!url.trim()) {
      setError('Please enter a URL');
      return;
    }

    if (!validateUrl(url)) {
      setError('Please enter a valid URL (include http:// or https://)');
      return;
    }

    setError(null);
    setIsLoading(true);

    try {
      // Call the new API endpoint instead of simulating
      const response = await fetch('/api/audit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ url }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'Audit failed');
      }

      // Process the result to match expected format for the UI
      const formattedResult = {
        url: url,
        status: {
          originalUrl: result.originalUrl,
          finalUrl: result.finalUrl,
          originalStatus: result.originalStatus,
          finalStatus: result.finalStatus,
          redirects: result.redirects,
          hops: result.hops,
        },
        metadata: {
          title: result.title,
          description: result.description,
          canonical: result.canonical,
        },
        robots: {
          noindex: false,
          xRobotsTag: null,
        },
        headings: {
          h1: 0,
          h2: 0,
          h3: 0,
          h1Text: [],
          h2Text: [],
          h3Text: [],
        },
        images: {
          total: 0,
          withoutAlt: 0,
          withEmptyAlt: 0,
        },
        extraChecks: undefined,
        warnings: [],
        unavailable: [],
        timestamp: new Date().toISOString(),
      };

      setLastResult(formattedResult);
      onAuditComplete(formattedResult);
    } catch (err) {
      setError(`Audit failed: ${(err as Error).message}`);
    } finally {
      setIsLoading(false);
    }
  };

  const simulateAudit = async (inputUrl: string, extraChecks: boolean): Promise<AuditResult> => {
    // Simulate a network delay
    await new Promise(resolve => setTimeout(resolve, 1000));
    
    // Return a sample audit result
    return {
      url: inputUrl,
      status: {
        originalUrl: inputUrl,
        finalUrl: inputUrl,
        originalStatus: 200,
        finalStatus: 200,
        redirects: 0,
        hops: [],
      },
      metadata: {
        title: "Sample Page Title",
        description: "This is a sample description for the SEO audit.",
        canonical: inputUrl,
      },
      robots: {
        noindex: false,
        xRobotsTag: null,
      },
      headings: {
        h1: 1,
        h2: 3,
        h3: 5,
        h1Text: ["Sample H1 Heading"],
        h2Text: ["Sample H2 Heading 1", "Sample H2 Heading 2", "Sample H2 Heading 3"],
        h3Text: ["Sample H3 Heading 1", "Sample H3 Heading 2", "Sample H3 Heading 3", "Sample H3 Heading 4", "Sample H3 Heading 5"],
      },
      images: {
        total: 8,
        withoutAlt: 2,
        withEmptyAlt: 1,
      },
      extraChecks: extraChecks ? {
        robotsTxt: {
          reachable: true,
        },
        sitemap: {
          reachable: true,
        },
        sampleLinks: {
          links: ["https://example.com/link1", "https://example.com/link2", "https://example.com/link3"],
          errors: [],
        }
      } : undefined,
      warnings: [],
      unavailable: [],
      timestamp: new Date().toISOString(),
    };
  };

  return (
    <div className="audit-form-container">
      <form ref={formRef} onSubmit={handleSubmit} className="audit-form">
        <div className="form-group">
          <label htmlFor="url">Page URL:</label>
          <input
            id="url"
            name="url"
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.com/page"
            className="url-input"
            disabled={isLoading}
          />
        </div>
        
        <div className="checkbox-group">
          <label htmlFor="extraChecks">
            <input
              id="extraChecks"
              name="extraChecks"
              type="checkbox"
              checked={showExtraChecks}
              onChange={(e) => setShowExtraChecks(e.target.checked)}
              disabled={isLoading}
            />
            Include extra checks (robots.txt, sitemap, sample links)
          </label>
        </div>

        <button 
          type="submit" 
          className="audit-button"
          disabled={isLoading}
        >
          {isLoading ? 'Auditing...' : 'Run Audit'}
        </button>
        
        {error && <div className="error-message">{error}</div>}
      </form>

      {lastResult && (
        <div className="audit-result">
          <h2>Audit Results</h2>
          <div className="result-summary">
            <p><strong>URL:</strong> {lastResult.url}</p>
            <p><strong>Status:</strong> {lastResult.status.finalStatus || 'N/A'}</p>
            <p><strong>Title:</strong> {lastResult.metadata.title || 'No title found'}</p>
          </div>
          
          <div className="result-details">
            <h3>Metadata</h3>
            <p><strong>Description:</strong> {lastResult.metadata.description || 'No description found'}</p>
            <p><strong>Canonical:</strong> {lastResult.metadata.canonical || 'No canonical found'}</p>
          </div>
          
          <div className="result-headings">
            <h3>Headings</h3>
            <ul>
              <li>H1: {lastResult.headings.h1} ({lastResult.headings.h1Text.join(', ')})</li>
              <li>H2: {lastResult.headings.h2}</li>
              <li>H3: {lastResult.headings.h3}</li>
            </ul>
          </div>
          
          <div className="result-images">
            <h3>Images</h3>
            <ul>
              <li>Total: {lastResult.images.total}</li>
              <li>Without alt: {lastResult.images.withoutAlt}</li>
              <li>Empty alt: {lastResult.images.withEmptyAlt}</li>
            </ul>
          </div>
          
          <p className="need-help">
            Need help fixing this? <a href="https://devcabin.com/contact" target="_blank" rel="noopener noreferrer">Talk to DevCabin</a>
          </p>
        </div>
      )}
    </div>
  );
};

export default AuditForm;