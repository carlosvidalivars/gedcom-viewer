import assert from 'node:assert/strict';
import test from 'node:test';
import { defaults, fetchDocument } from '../src/lib/github.ts';

const repo = { ...defaults, owner: 'demo', name: 'tree', gedcom: 'tree.ged', auth: 'anonymous' };
const context = () => ({ repo, commit: 'a'.repeat(40), token: '' });
const media = { path: 'certificados/acta.pdf', title: 'Acta' };
const load = (source, item = media) => fetchDocument(source, item, new AbortController().signal);

test('reopening a source reuses its bytes only within the same repository session', async t => {
  const request = t.mock.method(globalThis, 'fetch', async () => new Response('PDF'));
  const source = context();
  const first = await load(source);
  assert.equal(first.blob.type, 'application/pdf');
  assert.equal(await first.blob.text(), 'PDF');
  assert.equal(first.filename, 'acta.pdf');
  assert.equal(await load(source, { ...media, title: 'Otra cita' }), first);
  assert.equal(request.mock.callCount(), 1);
  await load(context());
  await load({ ...source, commit: 'b'.repeat(40) });
  assert.equal(request.mock.callCount(), 3);
  assert.match(request.mock.calls[2].arguments[0], /certificados\/acta.pdf\?ref=b{40}$/);
});

test('the document cache evicts least recently used files and respects the byte budget', async t => {
  const request = t.mock.method(globalThis, 'fetch', async () => new Response('OK'));
  const source = context();
  const items = Array.from({ length: 13 }, (_, i) => ({ ...media, path: i + '.pdf' }));
  for (const item of items.slice(0, 12)) await load(source, item);
  await load(source, items[0]);
  await load(source, items[12]);
  await load(source, items[0]);
  assert.equal(request.mock.callCount(), 13);
  await load(source, items[1]);
  assert.equal(request.mock.callCount(), 14);

  const large = new Blob([new Uint8Array(17 * 1024 * 1024)]);
  request.mock.mockImplementation(async () => new Response(large));
  await load(source, items[2]);
  await load(source, items[3]);
  await load(source, items[2]);
  assert.equal(request.mock.callCount(), 17);
});

test('a transient failure retries once, a manual retry replaces cached bytes', async t => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    if (++calls === 1) return new Response(null, { status: 503 });
    return new Response(String(calls));
  });
  const source = context();
  assert.equal(await (await load(source)).blob.text(), '2');
  await fetchDocument(source, media, new AbortController().signal, true);
  assert.equal(await (await load(source)).blob.text(), '3');
  assert.equal(calls, 3);
});

test('permanent errors, empty files and oversized attachments are neither retried nor cached', async t => {
  const responses = [
    new Response(null, { status: 404 }), new Response(null),
    new Response('oversized', { headers: { 'Content-Length': String(26 * 1024 * 1024) } }),
    new Response('OK'),
  ];
  t.mock.method(globalThis, 'fetch', async () => responses.shift());
  const source = context();
  await assert.rejects(load(source), /no encontró/);
  await assert.rejects(load(source), /vacío/);
  await assert.rejects(load(source), /supera/);
  assert.equal(await (await load(source)).blob.text(), 'OK');
});

test('closing a document aborts the request without retrying or caching it', async t => {
  const request = t.mock.method(globalThis, 'fetch', (_, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
  }));
  const controller = new AbortController();
  const source = context();
  const pending = fetchDocument(source, media, controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(request.mock.callCount(), 1);
  request.mock.mockImplementation(async () => new Response('OK'));
  assert.equal(await (await load(source)).blob.text(), 'OK');
});

test('stalled downloads time out and release the pending request', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const request = t.mock.method(globalThis, 'fetch', (_, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
  }));
  const pending = load(context());
  t.mock.timers.tick(45_000);
  await assert.rejects(pending, /tardado demasiado/);
  assert.equal(request.mock.callCount(), 1);
});
