import init, { Tree } from '../wasm/engine';
import type { Reply, Request } from './types';

const ready = init();
let tree: Tree | undefined;

async function run(request: Request) {
  await ready;
  if (request.type === 'load') {
    const next = Tree.parse(new Uint8Array(request.bytes));
    const stats = JSON.parse(next.stats());
    tree?.free();
    tree = next;
    return stats;
  }
  if (!tree) throw new Error('Abre un árbol para continuar.');
  switch (request.type) {
    case 'search': return JSON.parse(tree.search_scoped(request.query, request.scope ?? 'all', request.limit ?? 40));
    case 'layout': return JSON.parse(tree.layout(request.id, request.mode, request.depth, JSON.stringify(request.collapsed), request.showSiblings));
    case 'details': return JSON.parse(tree.details(request.id));
    case 'kinship': return JSON.parse(tree.kinship(request.from, request.to));
    case 'ancestorLocations': return JSON.parse(tree.ancestor_locations(request.id));
    case 'insights': return JSON.parse(tree.insights(request.id));
    case 'directory': return JSON.parse(tree.directory());
  }
}

self.addEventListener('message', async ({ data }: MessageEvent<Request>) => {
  let reply: Reply;
  try {
    reply = { seq: data.seq, value: await run(data) };
  } catch (error) {
    reply = { seq: data.seq, error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(reply);
});
