import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import worker from './index.js';

function createMockEnv(files) {
  return {
    ASSETS: {
      async fetch(req) {
        const url = new URL(req.url);
        const entry = files[url.pathname];
        if (!entry) return new Response('Not Found', { status: 404 });
        return new Response(entry.body, {
          status: 200,
          headers: { 'Content-Type': entry.contentType || 'text/plain; charset=utf-8' },
        });
      },
    },
  };
}

test('wrangler.jsonc disables workers_dev, sets html_handling to none, and mounts wyslucha.com/catan*', () => {
  const config = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
  assert.equal(config.name, 'catan');
  assert.equal(config.workers_dev, false);
  assert.equal(config.assets?.html_handling, 'none');
  assert.deepEqual(config.routes, [
    {
      pattern: 'wyslucha.com/catan*',
      zone_name: 'wyslucha.com',
    },
  ]);
});

test('redirects /catan to canonical /catan/ with security headers', async () => {
  const env = createMockEnv({});
  const res = await worker.fetch(new Request('https://wyslucha.com/catan?lang=pl'), env);
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('location'), '/catan/?lang=pl');
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
});

test('serves /catan/ and allowlisted assets with strict zero-unsafe-inline CSP', async () => {
  const env = createMockEnv({
    '/index.html': { body: '<!doctype html><title>Catan</title>', contentType: 'text/html; charset=utf-8' },
    '/main.js': { body: 'console.log("catan");', contentType: 'text/javascript; charset=utf-8' },
    '/stats.js': { body: 'export function loadStats() {}', contentType: 'text/javascript; charset=utf-8' },
  });

  const htmlRes = await worker.fetch(new Request('https://wyslucha.com/catan/'), env);
  assert.equal(htmlRes.status, 200);
  assert.match(await htmlRes.text(), /Catan/);
  const csp = htmlRes.headers.get('content-security-policy') || '';
  assert.doesNotMatch(csp, /unsafe-inline/);
  assert.match(csp, /script-src 'self'/);
  assert.match(csp, /style-src 'self'/);
  assert.match(csp, /upgrade-insecure-requests/);
  assert.equal(htmlRes.headers.get('cross-origin-opener-policy'), 'same-origin');
  assert.equal(htmlRes.headers.get('cross-origin-resource-policy'), 'same-origin');
  assert.equal(htmlRes.headers.get('x-permitted-cross-domain-policies'), 'none');
  assert.equal(htmlRes.headers.get('access-control-allow-origin'), null);

  const jsRes = await worker.fetch(new Request('https://wyslucha.com/catan/main.js'), env);
  assert.equal(jsRes.status, 200);
  assert.equal(jsRes.headers.get('content-type'), 'text/javascript; charset=utf-8');
  assert.doesNotMatch(jsRes.headers.get('content-security-policy') || '', /unsafe-inline/);

  const statsRes = await worker.fetch(new Request('https://wyslucha.com/catan/stats.js'), env);
  assert.equal(statsRes.status, 200);

  // Local dev compatibility (non-production hostname serving /)
  const localRes = await worker.fetch(new Request('http://localhost:8787/'), env);
  assert.equal(localRes.status, 200);
});

test('blocks prefix collisions, unknown assets, dotfiles, and *.workers.dev with 404', async () => {
  const env = createMockEnv({
    '/index.html': { body: '<title>Catan</title>', contentType: 'text/html; charset=utf-8' },
  });

  for (const url of [
    'https://wyslucha.com/catan-other',
    'https://wyslucha.com/catan/unknown.js',
    'https://wyslucha.com/catan/.git/HEAD',
    'https://wyslucha.com/other',
  ]) {
    const res = await worker.fetch(new Request(url), env);
    assert.equal(res.status, 404, `expected 404 for ${url}`);
    assert.equal(res.headers.get('x-robots-tag'), 'noindex');
  }

  const shadow = await worker.fetch(new Request('https://catan.mattino789.workers.dev/'), env);
  assert.equal(shadow.status, 404);
  assert.equal(shadow.headers.get('x-robots-tag'), 'noindex, nofollow');
});

test('blocks path traversal with 400 and non-GET/HEAD with 405', async () => {
  const env = createMockEnv({});
  const trav = await worker.fetch({ method: 'GET', url: 'https://wyslucha.com/catan/%2e%2e/secret' }, env);
  assert.equal(trav.status, 400);
  assert.equal(trav.headers.get('x-content-type-options'), 'nosniff');

  const post = await worker.fetch(new Request('https://wyslucha.com/catan/', { method: 'POST' }), env);
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('allow'), 'GET, HEAD');
});
