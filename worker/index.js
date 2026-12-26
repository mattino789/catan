const BASE_PATH = '/catan';

const ALLOWED_ASSETS = new Set([
  '/index.html',
  '/styles.css',
  '/constants.js',
  '/board.js',
  '/engine.js',
  '/ai.js',
  '/renderer.js',
  '/audio.js',
  '/stats.js',
  '/main.js',
]);

const CSP_HEADER = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'none'",
  'upgrade-insecure-requests',
].join('; ');

function applySecurityHeaders(headers, pathname = '') {
  headers.delete('Access-Control-Allow-Origin');
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  headers.set('Content-Security-Policy', CSP_HEADER);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  headers.set('X-Permitted-Cross-Domain-Policies', 'none');
  if (pathname && !headers.has('Cache-Control')) {
    headers.set(
      'Cache-Control',
      pathname.endsWith('.html')
        ? 'public, max-age=300, stale-while-revalidate=3600'
        : 'public, max-age=3600, stale-while-revalidate=86400'
    );
  }
}

function plainResponse(body, status, method = 'GET', extraHeaders = {}) {
  const headers = new Headers({
    'Content-Type': 'text/plain; charset=utf-8',
    ...extraHeaders,
  });
  applySecurityHeaders(headers);
  return new Response(method === 'HEAD' ? null : body, { status, headers });
}

function hasPathTraversal(requestUrl) {
  const withoutOrigin = String(requestUrl).replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^/?#]*/, '');
  const rawPathname = withoutOrigin.split(/[?#]/)[0];
  const lower = rawPathname.toLowerCase();
  if (
    lower.includes('..') ||
    lower.includes('%2e%2e') ||
    lower.includes('%2e.') ||
    lower.includes('.%2e') ||
    lower.includes('\\') ||
    lower.includes('%5c') ||
    lower.includes('%00')
  ) {
    return true;
  }
  try {
    const decoded = decodeURIComponent(rawPathname);
    if (decoded.includes('..') || decoded.includes('\\') || decoded.includes('\0')) {
      return true;
    }
  } catch {
    return true;
  }
  return false;
}

function stripBasePath(pathname) {
  if (pathname === BASE_PATH) return '';
  if (pathname.startsWith(`${BASE_PATH}/`)) {
    return pathname.slice(BASE_PATH.length);
  }
  return pathname;
}

export default {
  async fetch(request, env) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return plainResponse('Method Not Allowed', 405, request.method, { Allow: 'GET, HEAD' });
    }

    if (hasPathTraversal(request.url)) {
      return plainResponse('Bad Request', 400, request.method);
    }

    let url;
    try {
      url = new URL(request.url);
    } catch {
      return plainResponse('Bad Request', 400, request.method);
    }

    if (url.hostname.toLowerCase().endsWith('.workers.dev')) {
      return plainResponse('Not Found', 404, request.method, {
        'X-Robots-Tag': 'noindex, nofollow',
      });
    }

    const hostname = url.hostname.toLowerCase();
    if (
      hostname === 'wyslucha.com' &&
      url.pathname !== BASE_PATH &&
      !url.pathname.startsWith(`${BASE_PATH}/`)
    ) {
      return plainResponse('Not Found', 404, request.method, { 'X-Robots-Tag': 'noindex' });
    }

    if (url.pathname === BASE_PATH) {
      const headers = new Headers({
        Location: `${BASE_PATH}/${url.search}`,
      });
      applySecurityHeaders(headers);
      return new Response(null, { status: 301, headers });
    }

    const subpath = stripBasePath(url.pathname);
    const assetPath = subpath === '' || subpath === '/' ? '/index.html' : subpath;

    if (ALLOWED_ASSETS.has(assetPath) && env?.ASSETS && typeof env.ASSETS.fetch === 'function') {
      const assetUrl = new URL(request.url);
      assetUrl.pathname = assetPath;
      const assetResponse = await env.ASSETS.fetch(new Request(assetUrl.toString(), request));
      if (assetResponse.status !== 404) {
        const headers = new Headers(assetResponse.headers);
        applySecurityHeaders(headers, assetPath);
        return new Response(request.method === 'HEAD' ? null : assetResponse.body, {
          status: assetResponse.status,
          statusText: assetResponse.statusText,
          headers,
        });
      }
    }

    return plainResponse('Not Found', 404, request.method, { 'X-Robots-Tag': 'noindex' });
  },
};
