import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

test('a slower previous image cannot replace the currently previewed photo in a quote', async () => {
  const elements = new Map(), readers = [], requests = [];
  const element = id => {
    if (!elements.has(id)) elements.set(id, { value: '', checked: false, files: [], handlers: {}, addEventListener(type, fn) { this.handlers[type] = fn; } });
    return elements.get(id);
  };
  element('preset').value = 'hero';
  await runInNewContext(`(async () => { ${readFileSync(new URL('./public/app.js', import.meta.url), 'utf8')} })()`, {
    document: { getElementById: element, querySelectorAll: () => [] },
    localStorage: { getItem: () => null, setItem() {} },
    URL: { createObjectURL: file => `blob:${file.name}`, revokeObjectURL() {} },
    FileReader: class { constructor() { readers.push(this); } readAsDataURL() {} },
    fetch: async (path, init) => {
      if (path === '/api/config') return { ok: true, json: async () => ({ mode: 'demo' }) };
      requests.push(JSON.parse(init.body));
      return { ok: true, json: async () => ({ quote: { credits: 0 }, signature: 'demo' }) };
    },
    setTimeout, clearTimeout,
  });
  const file = name => ({ name, type: 'image/png', size: 100 });
  element('image').files = [file('old-A.png')]; await element('image').handlers.change();
  element('image').files = [file('chosen-B.png')]; await element('image').handlers.change();
  readers[1].result = 'data:image/png;base64,chosenB'; readers[1].onload();
  readers[0].result = 'data:image/png;base64,oldA'; readers[0].onload();
  await element('quote').handlers.click();
  assert.equal(element('source').src, 'blob:chosen-B.png');
  assert.equal(requests[0].image, 'data:image/png;base64,chosenB');
});
