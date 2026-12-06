import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createStudio } from './server.mjs';

const password = 'test-owner-password-24-characters';
const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0xkAAAAASUVORK5CYII=';
const source = { image, preset: 'hero', brief: 'Keep the label.' };
const authorization = `Basic ${Buffer.from(`owner:${password}`).toString('base64')}`;
async function studio(t, options = {}) {
  const dataDir = options.dataDir || mkdtempSync(join(tmpdir(), 'product-studio-'));
  const server = createStudio({ dataDir, ...options }); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); if (!options.dataDir) rmSync(dataDir, { recursive: true, force: true }); });
  async function api(path, body, headers = {}) {
    const response = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { authorization, ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, body: response.headers.get('content-type').startsWith('application/json') ? await response.json() : new Uint8Array(await response.arrayBuffer()) };
  }
  return { api, base, dataDir, server };
}
async function settle(api, id) {
  for (let i = 0; i < 30; i++) { const r = await api(`/api/jobs/${id}`); if (r.body.status !== 'running') return r.body; await new Promise(resolve => setTimeout(resolve, 5)); }
  throw new Error('Job did not settle.');
}
const approval = (quote, extra = {}) => ({ ...source, ...quote.body, approved: true, ...extra });

test('demo completes upload, quote, receipt, preview and durable download without a backend', async t => {
  const { api } = await studio(t);
  const quote = await api('/api/quote', source); assert.equal(quote.body.quote.credits, 0);
  const created = await api('/api/jobs', approval(quote)); assert.equal(created.status, 202);
  const result = await settle(api, created.body.id); assert.equal(result.status, 'complete'); assert.equal(result.demo, true);
  const output = await api(result.output); assert.deepEqual(output.body, new Uint8Array(readFileSync(new URL('./public/fixture.mp4', import.meta.url))));
  const duplicate = await api('/api/jobs', approval(quote)); assert.equal(duplicate.body.id, result.id);
});

test('live endpoints reject anonymous access, cross-origin calls, altered quote and unapproved spend', async t => {
  let creates = 0;
  const { api, base } = await studio(t, { mode: 'live', password, backend: { estimate: async () => 25, generate: async () => { creates++; } } });
  assert.equal((await fetch(base + '/api/config')).status, 401);
  assert.equal((await api('/api/quote', source, { origin: 'https://attacker.example' })).status, 403);
  const quote = await api('/api/quote', source);
  assert.equal((await api('/api/jobs', approval(quote, { approved: false }))).status, 409);
  assert.equal((await api('/api/jobs', approval(quote, { brief: 'A changed request.' }))).status, 409);
  const altered = structuredClone(quote); altered.body.quote.credits = 0;
  assert.equal((await api('/api/jobs', approval(altered))).status, 409); assert.equal(creates, 0);
});

test('concurrent duplicate submissions create once and accepted failures recover without generation', async t => {
  let creates = 0, recoveries = 0;
  const { api } = await studio(t, { mode: 'live', password, backend: {
    estimate: async () => 30,
    generate: async (_, accepted) => { creates++; accepted('saved-project'); throw new Error('Network interrupted.'); },
    recover: async id => { recoveries++; assert.equal(id, 'saved-project'); return { bytes: Buffer.from('saved-video'), credits: 28 }; },
  } });
  const quote = await api('/api/quote', source);
  const replies = await Promise.all(Array.from({ length: 5 }, () => api('/api/jobs', approval(quote))));
  const id = replies[0].body.id; assert.ok(replies.every(r => r.body.id === id));
  let result = await settle(api, id); assert.equal(creates, 1); assert.equal(result.status, 'recoverable'); assert.equal(result.projectId, 'saved-project');
  await api(`/api/jobs/${id}/recover`, {}); result = await settle(api, id);
  assert.equal(result.status, 'complete'); assert.equal(result.actualCredits, 28); assert.equal(creates, 1); assert.equal(recoveries, 1);
  assert.equal(Buffer.from((await api(result.output)).body).toString(), 'saved-video');
});

test('ambiguous submission cannot be replayed or recovered without a known project', async t => {
  let creates = 0;
  const { api } = await studio(t, { mode: 'live', password, backend: { estimate: async () => 10, generate: async () => { creates++; throw new Error('Connection lost after POST.'); } } });
  const quote = await api('/api/quote', source); const created = await api('/api/jobs', approval(quote));
  const result = await settle(api, created.body.id); assert.equal(result.status, 'uncertain');
  assert.equal((await api(`/api/jobs/${result.id}/recover`, {})).status, 409);
  await api('/api/jobs', approval(quote)); assert.equal(creates, 1);
});

test('restart retains accepted receipts and completed bytes', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'product-studio-restart-')); t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  const id = 'a'.repeat(64), uncertain = 'b'.repeat(64);
  writeFileSync(join(dataDir, `${id}.json`), JSON.stringify({ id, status: 'running', projectId: 'accepted-before-crash' }));
  writeFileSync(join(dataDir, `${uncertain}.json`), JSON.stringify({ id: uncertain, status: 'running' }));
  const { api } = await studio(t, { dataDir, mode: 'live', password, backend: { recover: async () => ({ bytes: Buffer.from('durable') }) } });
  assert.equal((await api(`/api/jobs/${id}`)).body.status, 'recoverable');
  assert.equal((await api(`/api/jobs/${uncertain}`)).body.status, 'uncertain');
  await api(`/api/jobs/${id}/recover`, {}); assert.equal((await settle(api, id)).status, 'complete');
  assert.equal(readFileSync(join(dataDir, `${id}.mp4`), 'utf8'), 'durable');
  assert.ok(readdirSync(dataDir).every(name => !name.includes('key')));
});

test('invalid images and missing live owner credentials fail before paid work', async t => {
  assert.throws(() => createStudio({ mode: 'live' }), /STUDIO_PASSWORD/);
  const { api } = await studio(t);
  assert.equal((await api('/api/quote', { ...source, image: 'data:image/png;base64,aGVsbG8=' })).status, 400);
  assert.equal((await api('/api/quote', { ...source, preset: '__proto__' })).status, 400);
});
