// What GET /api/v2 returns, so an agent can learn the API from the API.
export function discovery({ baseUrl, apiRateLimit: apiRateMax, apiRateWindow }) {
  return {
    name: 'HTMLHosting API v2',
    version: '2.0.0',
    description: 'Authenticated JSON API for programmatic HTML hosting',
    authentication: {
      type: 'API Key',
      header: 'X-API-Key or Authorization: Bearer <key>',
      required: true
    },
    rateLimit: {
      requests: apiRateMax,
      windowMs: apiRateWindow,
      windowMinutes: Math.round(apiRateWindow / 60000)
    },
    endpoints: [
      {
        method: 'GET',
        path: '/api/v2',
        description: 'API discovery - list all endpoints',
        auth: false
      },
      {
        method: 'POST',
        path: '/api/v2/upload',
        description: 'Create new HTML page or ZIP project',
        auth: true,
        body: {
          html: 'string (required for HTML upload) - raw HTML content',
          zip: 'string (required for ZIP upload) - base64-encoded ZIP file',
          slug: 'string (optional) - custom URL slug',
          description: 'string (optional) - page description',
          duration: 'string (optional) - 1day|30days|6months|permanent',
          password: 'string (optional) - password protect the page'
        },
        response: {
          success: true,
          id: 'uuid',
          slug: 'string',
          url: 'full URL to hosted page',
          size: 'number (bytes)',
          expiresAt: 'ISO date or null',
          permanent: 'boolean',
          passwordProtected: 'boolean',
          uploadType: 'html|zip',
          fileCount: 'number'
        }
      },
      {
        method: 'PUT',
        path: '/api/v2/upload/:slug',
        description: 'Update existing page (must be owner)',
        auth: true,
        body: {
          html: 'string (required for HTML) - new HTML content',
          zip: 'string (required for ZIP) - base64-encoded ZIP file',
          description: 'string (optional) - update description',
          duration: 'string (optional) - update expiry',
          password: 'string|null (optional) - set/remove password'
        }
      },
      {
        method: 'GET',
        path: '/api/v2/file/:slug',
        description: 'Get file metadata',
        auth: true,
        response: {
          success: true,
          file: {
            id: 'uuid',
            slug: 'string',
            url: 'full URL',
            size: 'number',
            uploadTime: 'ISO date',
            expiryTime: 'ISO date or null',
            permanent: 'boolean',
            expired: 'boolean',
            accessCount: 'number',
            archived: 'boolean',
            passwordProtected: 'boolean',
            isOwner: 'boolean'
          }
        }
      },
      {
        method: 'DELETE',
        path: '/api/v2/file/:slug',
        description: 'Delete file (must be owner)',
        auth: true
      },
      {
        method: 'GET',
        path: '/api/v2/check-slug/:slug',
        description: 'Check if a slug is available',
        auth: true,
        response: {
          available: 'boolean',
          reason: 'string or null'
        }
      }
    ],
    examples: {
      uploadHtml: {
        curl: `curl -X POST ${baseUrl}/api/v2/upload -H "X-API-Key: YOUR_KEY" -H "Content-Type: application/json" -d '{"html": "<html><body>Hello</body></html>", "slug": "my-page"}'`
      },
      uploadZip: {
        note: 'ZIP must be base64 encoded and contain index.html at root',
        curl: `curl -X POST ${baseUrl}/api/v2/upload -H "X-API-Key: YOUR_KEY" -H "Content-Type: application/json" -d '{"zip": "BASE64_ENCODED_ZIP", "slug": "my-project"}'`
      }
    }
  };
}
