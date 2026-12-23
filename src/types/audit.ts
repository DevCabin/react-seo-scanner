export const NOT_CHECKED = 'Not checked' as const;
export type Measured<T> = T | typeof NOT_CHECKED;

export interface AuditHop {
  url: string;
  status: number;
}

export interface SampleCheck {
  url: string;
  status: Measured<number>;
  note?: string;
}
export interface ExtraChecks {
  robots: SampleCheck;
  sitemap: SampleCheck & { source: 'robots.txt' | 'standard path' };
  links: SampleCheck[];
  note: string;
}

export interface AuditResult {
  url: string;
  mock: boolean;
  status: {
    originalUrl: string;
    finalUrl: Measured<string>;
    originalStatus: Measured<number>;
    finalStatus: Measured<number>;
    redirects: Measured<number>;
    hops: Measured<AuditHop[]>;
  };
  metadata: {
    title: Measured<string>;
    description: Measured<string>;
    canonical: Measured<string>;
  };
  robots: {
    noindex: Measured<boolean>;
    noindexSources?: string[];
    xRobotsTag: Measured<string>;
  };
  headings: {
    h1: Measured<number>;
    h2: Measured<number>;
    h3: Measured<number>;
    h1Text: Measured<string[]>;
    h2Text: Measured<string[]>;
    h3Text: Measured<string[]>;
  };
  images: {
    total: Measured<number>;
    withoutAlt: Measured<number>;
    withEmptyAlt: Measured<number>;
  };
  extraChecks?: ExtraChecks;
  warnings: string[];
  unavailable: string[];
  timestamp: string;
}

export interface AuditApiResponse {
  mock: boolean;
  audit: AuditResult;
}

export interface AuditApiError {
  error: string;
}
