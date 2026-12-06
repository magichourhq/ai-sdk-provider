import { createServer } from 'node:http';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync, existsSync, openSync, closeSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const presets = {
  hero: 'A slow cinematic camera push toward the product. Preserve its exact shape, logo, label and colors. Keep the product stationary. No added text.',
  demo: 'A gentle side-to-side camera move showcasing the product. Preserve its exact shape, logo, label and colors. No new features, hands or added text.',
  ad: 'An elegant close-up product reveal with subtle background motion. Preserve the exact product, packaging, logo and label. No invented claims or added text.',
};
const hash = value => createHash('sha256').update(value).digest('hex');
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

// Single owner, single process, persistent disk. This is deliberately not a multi-tenant service.
export function createStudio({ mode = 'demo', password = '', dataDir = join(here, '.studio'), backend } = {}) {
  if (mode !== 'demo' && mode !== 'live') throw new Error('STUDIO_MODE must be demo or live.');
  if (mode === 'live' && password.length < 24) throw new Error('Live mode requires a STUDIO_PASSWORD of at least 24 characters.');
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const active = new Set();
  const receiptPath = id => join(dataDir, `${id}.json`);
  function save(job) {
    const path = receiptPath(job.id);
    writeFileSync(`${path}.tmp`, JSON.stringify(job), { mode: 0o600 });
    renameSync(`${path}.tmp`, path);
  }
  function load(id) {
    if (!/^[a-f0-9]{64}$/.test(id) || !existsSync(receiptPath(id))) throw fail('Receipt not found.', 404);
    return JSON.parse(readFileSync(receiptPath(id), 'utf8'));
  }
  // A process interruption never silently replays a paid POST.
  for (const name of readdirSync(dataDir).filter(name => /^[a-f0-9]{64}\.json$/.test(name))) {
    const job = JSON.parse(readFileSync(join(dataDir, name), 'utf8'));
    if (job.status === 'running') { job.status = job.projectId ? 'recoverable' : 'uncertain'; save(job); }
  }
  function request(body) {
    if (!Object.hasOwn(presets, body.preset)) throw fail('Choose a product preset.');
    if (typeof body.brief !== 'string' || body.brief.length > 500) throw fail('Keep the motion brief under 500 characters.');
    if (typeof body.image !== 'string') throw fail('Upload a PNG, JPEG or WebP image.');
    const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(body.image);
    if (!match) throw fail('Upload a PNG, JPEG or WebP image.');
    const image = Buffer.from(match[2], 'base64');
    const valid = match[1] === 'png' ? image.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
      : match[1] === 'jpeg' ? image.subarray(0, 3).equals(Buffer.from([255,216,255]))
      : image.toString('ascii', 0, 4) === 'RIFF' && image.toString('ascii', 8, 12) === 'WEBP';
    if (!valid || !image.length || image.length > 8 * 1024 * 1024) throw fail('Use a valid image smaller than 8 MB.');
    const params = { preset: body.preset, brief: body.brief.trim(), imageHash: hash(image), model: 'ltx-2.5', duration: 5, resolution: '480p', mode };
    return { id: hash(JSON.stringify(params)), params, image };
  }
  const sign = quote => createHmac('sha256', password || 'public-demo-no-spend').update(JSON.stringify(quote)).digest('hex');
  function present(job) {
    return { id: job.id, status: job.status, projectId: job.projectId, credits: job.credits, actualCredits: job.actualCredits,
      message: job.message, demo: mode === 'demo', output: job.status === 'complete' ? `/api/jobs/${job.id}/video` : undefined };
  }
  async function complete(job, result) {
    writeFileSync(join(dataDir, `${job.id}.mp4.tmp`), result.bytes, { mode: 0o600 });
    renameSync(join(dataDir, `${job.id}.mp4.tmp`), join(dataDir, `${job.id}.mp4`));
    job.status = 'complete'; job.actualCredits = result.credits ?? null; delete job.message; save(job);
  }
  async function run(job, work) {
    active.add(job.id);
    try { await complete(job, await work()); }
    catch (error) {
      job.projectId ||= error.projectId;
      job.status = job.projectId ? 'recoverable' : error.definitive ? 'failed' : 'uncertain';
      job.message = job.projectId ? 'The project is saved. Recover this result without creating another generation.'
        : job.status === 'failed' ? 'The API refused this request. Review account eligibility and settings.'
        : 'Submission may have been accepted. Check Magic Hour history before starting another creative request.';
      save(job);
    } finally { active.delete(job.id); }
  }
  const server = createServer(async (req, res) => {
    const send = (status, body, type = 'application/json') => { res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' }); res.end(type === 'application/json' ? JSON.stringify(body) : body); };
    try {
      if (mode === 'live') {
        const expected = `Basic ${Buffer.from(`owner:${password}`).toString('base64')}`;
        if (!same(req.headers.authorization, expected)) { res.setHeader('WWW-Authenticate', 'Basic realm="Product studio owner"'); return send(401, { error: 'Owner sign-in required.' }); }
      }
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;
      if (req.method === 'GET' && ['/', '/app.js', '/style.css', '/fixture.mp4'].includes(path)) {
        const file = path === '/' ? 'index.html' : path.slice(1);
        return send(200, readFileSync(join(here, 'public', file)), { 'index.html': 'text/html; charset=utf-8', 'app.js': 'text/javascript', 'style.css': 'text/css', 'fixture.mp4': 'video/mp4' }[file]);
      }
      if (req.method === 'GET' && path === '/api/config') return send(200, { mode, model: 'ltx-2.5', duration: 5, resolution: '480p' });
      const match = /^\/api\/jobs\/([a-f0-9]{64})(\/video|\/recover)?$/.exec(path);
      if (req.method === 'GET' && match) {
        const job = load(match[1]);
        if (match[2] === '/video') {
          if (job.status !== 'complete') throw fail('Output is not ready.', 409);
          res.setHeader('Content-Disposition', `inline; filename="product-${job.id.slice(0,8)}.mp4"`);
          return send(200, readFileSync(join(dataDir, `${job.id}.mp4`)), 'video/mp4');
        }
        if (match[2]) throw fail('Use POST to recover.', 405);
        return send(200, present(job));
      }
      if (req.method !== 'POST') throw fail('Not found.', 404);
      if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) throw fail('Cross-origin requests are not allowed.', 403);
      if (!req.headers['content-type']?.startsWith('application/json')) throw fail('JSON is required.', 415);
      const chunks = []; let size = 0;
      for await (const chunk of req) { size += chunk.length; if (size > 12 * 1024 * 1024) throw fail('Upload exceeds 8 MB.', 413); chunks.push(chunk); }
      let body; try { body = JSON.parse(Buffer.concat(chunks).toString()); } catch { throw fail('Invalid JSON.'); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail('Invalid request.');
      if (match?.[2] === '/recover') {
        const job = load(match[1]);
        if (active.has(job.id) || job.status === 'complete') return send(200, present(job));
        if (!job.projectId) throw fail('No project ID is known. Reconcile this submission in Magic Hour history; recovery cannot create a job.', 409);
        job.status = 'running'; save(job);
        void run(job, () => backend.recover(job.projectId));
        return send(202, present(job));
      }
      if (path !== '/api/quote' && path !== '/api/jobs') throw fail('Not found.', 404);
      const input = request(body);
      if (path === '/api/quote') {
        const credits = mode === 'demo' ? 0 : await backend.estimate(input.params);
        if (!Number.isFinite(credits) || credits < 0) throw fail('No valid estimate is available.', 502);
        const quote = { id: input.id, credits, expires: Date.now() + 5 * 60_000 };
        return send(200, { quote, signature: sign(quote) });
      }
      if (!body.quote || !same(body.signature, sign(body.quote)) || body.quote.id !== input.id || body.quote.expires < Date.now() || body.approved !== true) throw fail('Approve a fresh quote for this exact image and brief.', 409);
      if (existsSync(receiptPath(input.id))) return send(200, present(load(input.id)));
      // Exclusive claim occurs before paid work; repeated clicks return the original receipt.
      const job = { id: input.id, status: 'running', credits: body.quote.credits, createdAt: new Date().toISOString(), request: input.params };
      const fd = openSync(receiptPath(input.id), 'wx', 0o600);
      try { writeFileSync(fd, JSON.stringify(job)); } finally { closeSync(fd); }
      void run(job, async () => mode === 'demo' ? { bytes: readFileSync(join(here, 'public', 'fixture.mp4')), credits: 0 }
        : backend.generate(input, projectId => { job.projectId = projectId; save(job); }));
      return send(202, present(job));
    } catch (error) { send(error.status && error.status >= 400 && error.status < 600 ? error.status : 500, { error: error.status ? error.message : 'The request could not be completed. No automatic generation retry was made.' }); }
  });
  return server;
}

export async function liveBackend(apiKey) {
  if (!apiKey) throw new Error('Live mode requires MAGIC_HOUR_API_KEY.');
  const { createMagicHour } = await import('@magichourhq/ai-sdk-provider');
  const { experimental_generateVideo: generateVideo } = await import('ai');
  async function api(path) {
    const response = await fetch(`https://api.magichour.ai/v1/${path}`, { headers: { Authorization: `Bearer ${apiKey}`, 'X-MagicHour-Source': 'ai-sdk' }, signal: AbortSignal.timeout(30_000), redirect: 'error' });
    if (!response.ok) throw fail('Magic Hour account or project could not be read.', response.status);
    return response.json();
  }
  return {
    async estimate() {
      await api('account');
      const quote = await createMagicHour({ apiKey }).estimate('video', { tool: 'image-to-video', model: 'ltx-2.5', end_seconds: 5, resolution: '480p' });
      return quote.estimated_credits;
    },
    async generate(input, accepted) {
      const provider = createMagicHour({ apiKey, onProjectCreated: ({ id }) => accepted(id) });
      try {
        const result = await generateVideo({ model: provider.video('ltx-2.5'), duration: 5,
          prompt: { image: input.image, text: `${presets[input.params.preset]} ${input.params.brief}` },
          providerOptions: { magichour: { resolution: '480p' } } });
        return { bytes: result.video.uint8Array, credits: result.providerMetadata?.magichour?.videos?.[0]?.creditsCharged };
      } catch (error) { error.definitive = error.status >= 400 && error.status < 500; throw error; }
    },
    async recover(projectId) {
      const project = await api(`video-projects/${encodeURIComponent(projectId)}`);
      if (project.status !== 'complete' || !project.downloads?.[0]?.url) throw fail('The saved project is not complete yet.', 409);
      const output = new URL(project.downloads[0].url);
      if (output.protocol !== 'https:') throw fail('Invalid output URL.', 502);
      const response = await fetch(output, { signal: AbortSignal.timeout(120_000), redirect: 'error' });
      if (!response.ok) throw fail('Output transfer failed. Recover this same project later.', 502);
      return { bytes: new Uint8Array(await response.arrayBuffer()), credits: project.credits_charged };
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const mode = process.env.STUDIO_MODE || 'demo';
  const backend = mode === 'live' ? await liveBackend(process.env.MAGIC_HOUR_API_KEY) : undefined;
  createStudio({ mode, password: process.env.STUDIO_PASSWORD, dataDir: process.env.STUDIO_DATA_DIR, backend }).listen(Number(process.env.PORT || 3000), '0.0.0.0', () => console.log(`Product studio running in ${mode} mode.`));
}
