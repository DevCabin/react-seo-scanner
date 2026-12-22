// src/pages/api/audit.ts
import { VercelRequest, VercelResponse } from '@vercel/node';
import fetch from 'node-fetch';

// Allowlist of domains we control for testing
const ALLOWED_DOMAINS = [
  'devcabin.com',
  'example.com' // Add domains you control here
];

// Private IP address ranges (RFC 1918)
const PRIVATE_IP_RANGES = [
  /^192\.168\..*/,
  /^10\..*/,
  /^172\.(1[6-9]|2[0-9]|3[0-1])\..*/,
  /^127\..*/,
  /^::1/,
  /^fe80:/,
  /^::ffff:127\./
];

// Validate if URL is from an allowed domain
function isAllowedDomain(url: string): boolean {
  try {
    const urlObj = new URL(url);
    return ALLOWED_DOMAINS.some(domain => 
      urlObj.hostname.endsWith(domain)
    );
  } catch {
    return false;
  }
}

// Validate if URL points to a private IP (RFC 1918)
function isPrivateIP(url: string): boolean {
  try {
    const urlObj = new URL(url);
    const hostname = urlObj.hostname;
    
    // Check against private IP patterns
    return PRIVATE_IP_RANGES.some(pattern => 
      pattern.test(hostname)
    );
  } catch {
    return true; // If we can't parse the URL, be safe and block
  }
}

// Validate URL for security
function validateUrl(url: string): boolean {
  if (!url) return false;
  
  // Check for private IPs
  if (isPrivateIP(url)) {
    return false;
  }
  
  // Check if domain is in allowlist
  return isAllowedDomain(url);
}

// Fetch and parse page to extract audit data
async function fetchPageData(url: string): Promise<any> {
  // Add timeout to prevent hanging requests
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000); // 10 second timeout

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      timeout: 10000,
    });
    
    clearTimeout(timeoutId);
    
    const statusCode = response.status;
    
    // Check if the response is actually HTML content (most common case)
    const contentType = response.headers.get('content-type') || '';
    const isHtml = contentType.includes('text/html') || contentType.includes('text/plain') || contentType.includes('application/xhtml+xml');
    
    // Read response body (limit size to prevent abuse)
    const html = await response.text();
    const contentLength = html.length;
    
    // Check content length (limit to 500KB)
    if (contentLength > 500000) {
      throw new Error('Response too large');
    }
    
    // Handle redirects properly
    const finalUrl = response.url || url;
    
    // Parse title from HTML
    const titleMatch = html.match(/<title[^>]*>([^<]*)<\/title>/i);
    const title = titleMatch ? titleMatch[1].trim() : null;
    
    return {
      originalUrl: url,
      finalUrl: finalUrl,
      originalStatus: null,
      finalStatus: statusCode,
      redirects: 0,
      hops: [],
      title: title,
      description: null, // Could extract from meta description
      canonical: null, // Could extract from canonical tag
    };
  } catch (error: any) {
    clearTimeout(timeoutId);
    // Return structured error info for debugging
    return {
      originalUrl: url,
      finalUrl: url,
      originalStatus: null,
      finalStatus: null,
      redirects: 0,
      hops: [],
      title: null,
      description: null,
      canonical: null,
      error: `Failed to fetch ${url}: ${error.message}`
    };
  }
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
) {
  // Only allow POST requests
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // Get URL from request body
  const { url } = req.body;
  
  if (!url) {
    return res.status(400).json({ error: 'URL is required' });
  }

  try {
    // Validate URL
    if (!validateUrl(url)) {
      return res.status(400).json({ 
        error: 'Invalid URL or domain not allowed. Only public URLs from allowed domains can be audited.' 
      });
    }
    
    // Fetch and parse page data
    const auditData = await fetchPageData(url);
    
    // Return the audit result with proper JSON response
    return res.status(200).json(auditData);
  } catch (error: any) {
    // Ensure we always return valid JSON
    return res.status(500).json({ 
      error: `Audit failed: ${error.message}` 
    });
  }
}