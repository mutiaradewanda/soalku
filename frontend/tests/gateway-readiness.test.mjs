import test from 'node:test';
import assert from 'node:assert/strict';
import gateway from '../api/soalku-gateway.mjs';
import { createBackendReadiness } from '../src/react/services/backendReadiness.ts';

async function withBackend(fetcher, check) {
  const previousFetch = globalThis.fetch;
  const previousBase = process.env.VITE_API_BASE_URL;
  process.env.VITE_API_BASE_URL = 'https://backend.example.test';
  globalThis.fetch = fetcher;
  try { await check(); }
  finally {
    globalThis.fetch = previousFetch;
    if (previousBase === undefined) delete process.env.VITE_API_BASE_URL;
    else process.env.VITE_API_BASE_URL = previousBase;
  }
}

const apiRequest = (path = '/api/auth/me') => new Request(`https://soalku26.vercel.app${path}`);
const loadingPage = (status) => new Response('<html>Application loading</html>', {
  status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Retry-After': '3' },
});

test('gateway converts HTML cold-start responses to safe retryable JSON', async () => {
  for (const status of [200, 503, 504]) {
    await withBackend(async () => loadingPage(status), async () => {
      const response = await gateway.fetch(apiRequest());
      assert.equal(response.status, status >= 500 ? status : 502);
      assert.match(response.headers.get('content-type'), /^application\/json/);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(response.headers.get('retry-after'), '3');
      assert.equal((await response.json()).code, 'BACKEND_UNAVAILABLE');
    });
  }
});

test('readiness retries an HTML cold-start page through the gateway and recognizes JSON auth response', async () => {
  let calls = 0;
  await withBackend(async () => ++calls === 1 ? loadingPage(200) : Response.json({ code: 'UNAUTHORIZED' }, { status: 401 }), async () => {
    const wait = createBackendReadiness({ sleep: async () => {}, fetcher: (path) => gateway.fetch(apiRequest(path)) });
    await wait();
    assert.equal(calls, 2);
  });
});

test('gateway retains JSON status and binary material downloads', async () => {
  const bytes = new Uint8Array([37, 80, 68, 70]);
  await withBackend(async (url) => String(url).endsWith('/auth/me')
    ? Response.json({ code: 'UNAUTHORIZED' }, { status: 401 })
    : new Response(bytes, { headers: { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="fixture.pdf"' } }), async () => {
    const auth = await gateway.fetch(apiRequest());
    assert.equal(auth.status, 401);
    assert.equal((await auth.json()).code, 'UNAUTHORIZED');
    const material = await gateway.fetch(apiRequest('/api/materi/1/file'));
    assert.equal(material.headers.get('content-type'), 'application/pdf');
    assert.match(material.headers.get('content-disposition'), /fixture.pdf/);
    assert.deepEqual(new Uint8Array(await material.arrayBuffer()), bytes);
  });
});
