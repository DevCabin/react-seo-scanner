# Developer Guide: DevCabin Page SEO Auditor

## Quick Start - 5 Minutes Setup

### Prerequisites
- Node.js 18+ 
- npm or yarn

### Setup Steps
```bash
# Install dependencies (if not already done)
npm install

# Start the development server
npm run dev
```

### Try Your First Audit
1. Visit `http://localhost:3000` in your browser
2. Enter any public URL (e.g. `https://example.com`)
3. Click "Run Audit" 
4. See the results appear below the form

The app should be running on `http://localhost:3000`.

## File Structure

```
src/
├── App.tsx                 # Main application component
├── components/
│   └── AuditForm.tsx       # The audit form and results display
├── types/
│   └── audit.ts           # TypeScript types for audit data
└── App.css                 # Styles for the entire application
```

## How It Works: Step by Step

### 1. User Input Flow

When a user submits the form:
1. **URL Input** (`<input id="url">`)
   - ID connects the `<label>` for accessibility
   - Name is used by the form handling
2. **Form Submission** (`<form onSubmit={handleSubmit}>`)
   - Triggers when user clicks button OR presses Enter
   - Prevents page reload

### 2. Data Handling

In `AuditForm.tsx`:
- `useState` manages the URL input value
- `handleSubmit` validates and processes the submission
- `onAuditComplete` callback passes results to parent

### 3. Typescript Usage

In `src/types/audit.ts`:
```ts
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
  // ... more fields
}
```

## Stage 1 Complete

### What Changed
- Replaced minimal AuditForm with a full-featured form component
- Added proper error handling and loading states
- Implemented proper accessibility with labels and form elements
- Added mobile-responsive design
- Created proper TypeScript interfaces for audit data
- Added "Need help fixing this?" link

### How to Verify
```bash
# Run the development server
npm run dev

# In browser:
# 1. Enter a URL in the input
# 2. Submit using button or Enter
# 3. See loading state, then results
# 4. Check that form validation works
```

### Build Status
✅ Successfully builds with `npm run build`

## Testing the UI

### Manual Testing
1. Open browser to `http://localhost:3000`
2. Test form submission with:
   - Empty input → shows "Please enter a URL"
   - Invalid URL → shows "Please enter a valid URL"
   - Valid URL → shows audit results after 1 second simulation

### API Test (Simulated)
The current version simulates the audit results. In a production implementation:
- The `handleSubmit` function would call `/api/audit` endpoint
- The server would fetch and parse the target URL
- The server would return structured JSON from the fetch

## API Implementation

### Local Test Setup

1. **Start the development server**:
   ```bash
   npm run dev
   ```

2. **In a separate terminal, use the Vercel dev server**:
   ```bash
   vercel dev
   ```
   
   This will start the local development server that can handle the API routes.

3. **Test the API endpoint directly**:
   ```bash
   # Test with a working page from the allowlist
   curl -X POST http://localhost:3000/api/audit \
     -H "Content-Type: application/json" \
     -d '{"url":"https://devcabin.com"}'
   ```

### API → Results Flow Walkthrough

1. **User enters URL in the form**:
   - The input is validated for format and allowed domains
   - The form displays a loading state

2. **Browser calls the server endpoint**:
   - The browser makes a POST request to `/api/audit`
   - The frontend sends the URL in the request body
   - The server validates the URL against private IP restrictions and allowlists

3. **Backend server processes the request**:
   - The Vercel Node.js function receives the request
   - It validates the URL is from an allowed domain and not a private IP
   - It fetches the page content from the provided URL
   - It extracts key metadata (title, status code, etc.)

4. **Server returns data to browser**:
   - The server responds with the parsed audit data
   - The frontend processes the response into the display format

5. **Results appear on screen**:
   - The user sees the audit results including:
     - HTTP status code
     - Page title
     - Other metadata (description, canonical)

### Why the Browser Calls the API

The browser calls the server-side API instead of fetching the target site directly for several important reasons:

1. **CORS Restrictions**: Browsers block cross-origin requests to websites that don't explicitly allow them. If the browser tried to fetch the website directly, it would be blocked by CORS policy.

2. **Security**: The server-side implementation prevents access to internal/private network addresses (RFC 1918) and enforces rate limiting to prevent abuse.

3. **Privacy**: The application is designed to prevent users from making direct requests to private resources (like internal IP addresses) through the browser's direct access.

4. **Rate Limiting and Resource Management**: The server can enforce request limits and prevent the system from being overwhelmed by too many concurrent requests.

5. **Consistent Experience**: The server-side code can ensure consistent responses and handle timeouts gracefully.

## Troubleshooting

### Common Issues:
1. **Form not submitting**: Make sure you're using `<form>` with `onSubmit` handler
2. **No feedback**: Check that you're using `useState` properly to track form state
3. **Accessibility issues**: Ensure all inputs have proper `htmlFor`/`id` relationships

### Debug Tips:
- Use browser developer tools to inspect component structure
- Check the console for any errors
- Add `console.log` statements in key functions like `handleSubmit`

## Next Steps

### Stage 2: API Endpoint Implementation
Implement `/api/audit` endpoint with:
- Server-side URL fetching
- Proper validation and filtering
- Safe HTTP(S) destination checks

### Stage 3: Core Audit Logic
Implement the 7 core audit checks:
1. HTTP status and redirects
2. Metadata (title, description, canonical)
3. Noindex detection
4. Heading counts
5. Image alt tags
6. Final output with "Based on initial HTML"

### Stage 4: Safety Implementation
Add:
- URL validation to prevent private IP access
- Rate limiting and timeouts
- Request concurrency limits

## Environment Variables

For production deployment to Vercel:
- `CONTACT_URL` - Contact URL for "Need help fixing this?" link
- `API_TIMEOUT` - Request timeout configuration
- `MAX_REDIRECTS` - Redirect chain limits

## Deploying to Vercel

1. Create a Vercel account at vercel.com
2. Connect this repository
3. Vercel will automatically detect it as a React project
4. Configure environment variables in the Vercel dashboard
5. Deploy will happen automatically on push to main branch

## Try It Yourself

### Exercise 1: Add a new audit section
**Goal**: Add a new "Meta Tags" section to the results display.

**Instructions**:
1. In `AuditForm.tsx`, add a new section to `simulateAudit` function
2. Add the following to the `AuditResult` interface:
   ```ts
   metaTags: {
     ogTitle: string | null;
     ogDescription: string | null;
     twitterCard: string | null;
   }
   ```
3. Update the result display in the component to show meta tags

**Acceptance Criteria**:
- No new errors in console
- The new section shows in the results
- No impact on existing functionality
- The component is still mobile-responsive

### Exercise 2: Add form validation
**Goal**: Add validation for URLs that don't start with `https://`

**Instructions**:
1. Add a new check in the `validateUrl` function to only allow `https://` URLs
2. Display a custom error message when the URL is not HTTPS
3. Make sure the form doesn't proceed if the URL is not HTTPS

**Acceptance Criteria**:
- Enter `http://example.com` → shows error about HTTPS
- Enter `https://example.com` → passes validation
- Form still works for valid URLs
