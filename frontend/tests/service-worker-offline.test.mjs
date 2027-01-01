import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const origin = 'https://soalku.example.test';
const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')
  .replace('__SOALKU_SW_VERSION__', 'v-test');
const cacheName = 'soalku-pwa-v-test';
const shell = '<html><script src="/assets/app.js"></script><link rel="modulepreload" href="/assets/vendor.js"><link href="/assets/app.css"></html>';

function workerFixture() {
  const listeners = new Map();
  const stores = new Map();
  const networkCalls = [];
  let online = true;
  let skipped = false;
  let claimed = false;

  class FixtureRequest {
    constructor(url, init = {}) {
      this.url = new URL(url, origin).href;
      this.method = init.method ?? 'GET';
      this.mode = init.mode ?? 'cors';
    }
  }

  class FixtureResponse {
    constructor(body, { status = 200, type = 'basic' } = {}) {
      this.body = body;
      this.status = status;
      this.ok = status >= 200 && status < 300;
      this.type = type;
    }
    clone() { return new FixtureResponse(this.body, this); }
    async text() { return this.body; }
    static error() { return new FixtureResponse('', { status: 0, type: 'error' }); }
  }

  const requestKey = request => new URL(typeof request === 'string' ? request : request.url, origin).href;
  const fetch = async request => {
    const url = requestKey(request);
    networkCalls.push(url);
    if (!online) throw new TypeError('Network unavailable');
    return new FixtureResponse(new URL(url).pathname === '/index.html' || new URL(url).pathname === '/'
      ? shell : `fixture:${new URL(url).pathname}`);
  };
  const caches = {
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); },
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const entries = stores.get(name);
      return {
        async match(request) { return entries.get(requestKey(request))?.clone(); },
        async put(request, response) { entries.set(requestKey(request), response.clone()); },
        async addAll(requests) {
          const responses = await Promise.all(requests.map(fetch));
          for (const response of responses) if (!response.ok) throw new Error('Precache request failed');
          requests.forEach((request, i) => entries.set(requestKey(request), responses[i].clone()));
        },
      };
    },
  };
  const self = {
    location: { origin },
    addEventListener(name, listener) { listeners.set(name, listener); },
    async skipWaiting() { skipped = true; },
    clients: { async claim() { claimed = true; } },
  };
  runInNewContext(source, { self, caches, fetch, Request: FixtureRequest, Response: FixtureResponse, URL });

  return {
    stores, caches, networkCalls,
    setOnline(value) { online = value; },
    get skipped() { return skipped; },
    get claimed() { return claimed; },
    async lifecycle(name) {
      let result;
      listeners.get(name)({ waitUntil(promise) { result = promise; } });
      await result;
    },
    request(path, init) {
      let response;
      listeners.get('fetch')({ request: new FixtureRequest(path, init), respondWith(promise) { response = promise; } });
      return response;
    },
  };
}

test('service worker install precaches the app shell and built JS/CSS entry dependencies', async () => {
  const worker = workerFixture();
  await worker.lifecycle('install');
  const entries = worker.stores.get(cacheName);
  for (const path of ['/', '/index.html', '/manifest.webmanifest', '/assets/app.js', '/assets/vendor.js', '/assets/app.css']) {
    assert.ok(entries.has(origin + path), `missing ${path}`);
  }
  assert.equal(worker.skipped, true);
});

test('offline navigation uses a visited route first and falls back to the app shell for an unseen route', async () => {
  const worker = workerFixture();
  await worker.lifecycle('install');
  const cachedRoute = await worker.request('/auth', { mode: 'navigate' });
  assert.equal(await cachedRoute.text(), 'fixture:/auth');
  worker.setOnline(false);
  assert.equal(await (await worker.request('/auth', { mode: 'navigate' })).text(), 'fixture:/auth');
  assert.equal(await (await worker.request('/dashboard/sd', { mode: 'navigate' })).text(), shell);
});

test('preloaded and previously fetched assets work offline; absent assets fail rather than fabricate data', async () => {
  const worker = workerFixture();
  await worker.lifecycle('install');
  await worker.request('/assets/visited.js');
  worker.setOnline(false);
  const networkCount = worker.networkCalls.length;
  assert.equal(await (await worker.request('/assets/app.js')).text(), 'fixture:/assets/app.js');
  assert.equal(await (await worker.request('/assets/visited.js')).text(), 'fixture:/assets/visited.js');
  assert.equal(worker.networkCalls.length, networkCount, 'cached assets must not require the network');
  assert.equal((await worker.request('/assets/unseen.js')).type, 'error');
});

test('service worker never intercepts private APIs, non-GET mutations or external origins', async () => {
  const worker = workerFixture();
  await worker.lifecycle('install');
  const before = worker.stores.get(cacheName).size;
  const networkCount = worker.networkCalls.length;
  worker.setOnline(false);
  for (const [path, init] of [
    ['/api'], ['/api/auth/me'], ['/api/ujian-privat'],
    ['/api/latihan/cbt/fixture/jawaban/1', { method: 'PUT' }],
    ['/api/auth/login', { method: 'POST' }], ['/profil', { method: 'POST' }],
    ['https://unrelated.example.test/asset.js'],
  ]) assert.equal(worker.request(path, init), undefined, `intercepted ${path}`);
  assert.equal(worker.stores.get(cacheName).size, before);
  assert.equal(worker.networkCalls.length, networkCount);
});

test('activation cleans up older SoalKu builds without deleting unrelated caches', async () => {
  const worker = workerFixture();
  await worker.caches.open('soalku-pwa-v-old');
  await worker.caches.open('unrelated-cache');
  await worker.lifecycle('install');
  await worker.lifecycle('activate');
  assert.deepEqual([...worker.stores.keys()].sort(), [cacheName, 'unrelated-cache'].sort());
  assert.equal(worker.claimed, true);
});
