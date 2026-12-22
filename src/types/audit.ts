// Audit types for the SEO scanner

export interface AuditResult {
  url: string;
  status: {
    originalUrl: string;
    finalUrl: string;
    originalStatus: number | null;
    finalStatus: number | null;
    redirects: number;
    hops: Array<{
      url: string;
      status: number;
    }>;
  };
  metadata: {
    title: string | null;
    description: string | null;
    canonical: string | null;
  };
  robots: {
    noindex: boolean;
    xRobotsTag: string | null;
  };
  headings: {
    h1: number;
    h2: number;
    h3: number;
    h1Text: string[];
    h2Text: string[];
    h3Text: string[];
  };
  images: {
    total: number;
    withoutAlt: number;
    withEmptyAlt: number;
  };
  extraChecks?: {
    robotsTxt?: {
      reachable: boolean;
      error?: string;
    };
    sitemap?: {
      reachable: boolean;
      error?: string;
    };
    sampleLinks?: {
      links: string[];
      errors: string[];
    };
  };
  warnings: string[];
  unavailable: string[];
  timestamp: string;
}