import type { Media } from './types';

export type Repo = {
  owner: string;
  name: string;
  branch: string;
  gedcom: string;
  mediaBase: string;
  auth: 'anonymous' | 'token';
  sync: 'manual' | 'startup';
  offline: boolean;
};
export type Snapshot = { commit: string; bytes: ArrayBuffer; checked: number };
export type RepositoryContext = { repo: Repo; commit: string; token: string };

export const defaults: Repo = {
  owner: '', name: '', branch: 'main',
  gedcom: '', mediaBase: '', auth: 'token', sync: 'manual', offline: false,
};

const maxGedcom = 100 * 1024 * 1024;
const maxMedia = 25 * 1024 * 1024;
const mediaTypes = new Map([
  ['png', 'image/png'], ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'],
  ['webp', 'image/webp'], ['avif', 'image/avif'], ['gif', 'image/gif'], ['pdf', 'application/pdf'],
  ['md', 'text/markdown;charset=utf-8'],
]);

type RepositoryName = Pick<Repo, 'owner' | 'name'>;

export function validRepositoryName({ owner, name }: RepositoryName) {
  return /^[\w-]+$/.test(owner) && /^[\w.-]+$/.test(name) && !['.', '..'].includes(name);
}

export function clean(repo: Repo): Repo {
  const settings = { ...repo, owner: repo.owner.trim(), name: repo.name.trim(),
    branch: repo.branch.trim(), gedcom: repo.gedcom.trim(), mediaBase: repo.mediaBase.trim() };
  if (!validRepositoryName(settings) || !settings.branch || !settings.gedcom) {
    throw new Error('Revisa el propietario, el repositorio, la rama y la ruta del GEDCOM.');
  }
  settings.gedcom = pathParts(settings.gedcom).join('/');
  settings.mediaBase = pathParts(settings.mediaBase).join('/');
  if (!settings.gedcom) throw new Error('Indica la ruta del archivo GEDCOM.');
  return settings;
}

function pathParts(path: string) {
  if (/^[a-z][a-z\d+.-]*:/i.test(path)) throw new Error('Se necesita una ruta relativa al repositorio.');
  const parts: string[] = [];
  for (const piece of path.replaceAll('\\', '/').split('/')) {
    if (!piece || piece === '.') continue;
    if (piece === '..') {
      if (!parts.length) throw new Error('La ruta sale del repositorio.');
      parts.pop();
    } else parts.push(piece);
  }
  return parts;
}

const repoRoot = (repo: RepositoryName) => `https://api.github.com/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;

class TemporaryGitHubError extends Error {}

async function github(url: string, token: string, accept: string, signal?: AbortSignal) {
  const headers: Record<string, string> = { Accept: accept, 'X-GitHub-Api-Version': '2022-11-28' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(url, { headers, signal, cache: 'no-store' });
  if (response.ok) return response;
  if (response.status === 401) throw new Error('GitHub rechazó el token. Comprueba su validez.');
  if (response.status === 429 || response.headers.get('x-ratelimit-remaining') === '0') {
    const resetHeader = Number(response.headers.get('x-ratelimit-reset'));
    const until = Number.isFinite(resetHeader) && resetHeader > 0
      ? ` (disponible a las ${new Date(resetHeader * 1000).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })})`
      : '';
    throw new Error(`GitHub ha alcanzado su límite de peticiones${until}. Inténtalo más tarde.`);
  }
  if (response.status === 404) throw new Error('GitHub no encontró la ruta o el token carece de acceso de lectura.');
  if (response.status === 403) throw new Error('GitHub denegó la petición. Revisa los permisos de lectura.');
  const message = `GitHub respondió con el código ${response.status}.`;
  if (response.status >= 500) throw new TemporaryGitHubError(message);
  throw new Error(message);
}

const maxBranchPages = 20;

export async function listBranches(repo: RepositoryName, token: string, signal?: AbortSignal) {
  const branches = new Set<string>();
  const endpoint = `${repoRoot(repo)}/branches?per_page=100`;
  for (let page = 1; page <= maxBranchPages; page++) {
    const response = await github(`${endpoint}&page=${page}`, token, 'application/vnd.github+json', signal);
    const entries: { name: string }[] = await response.json();
    for (const { name } of entries) branches.add(name);
    if (page === maxBranchPages || !response.headers.get('link')?.includes('rel="next"')) return [...branches];
  }
  return [...branches];
}

async function readChunks(response: Response, limit: number) {
  const error = 'El archivo supera el tamaño admitido por el visor.';
  if (Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel();
    throw new Error(error);
  }
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let length = 0;
  if (!response.body) return { chunks, length };
  const reader = response.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) { await reader.cancel(); throw new Error(error); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return { chunks, length };
}

async function readBytes(response: Response, limit: number) {
  const { chunks, length } = await readChunks(response, limit);
  const buffer = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { buffer.set(chunk, offset); offset += chunk.byteLength; }
  return buffer.buffer;
}

function fileUrl(repo: Repo, path: string[], ref: string) {
  return `${repoRoot(repo)}/contents/${path.map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(ref)}`;
}

export async function synchronize(repo: Repo, token: string, skipCommit?: string, signal?: AbortSignal): Promise<Omit<Snapshot, 'bytes'> & { bytes?: ArrayBuffer }> {
  if (repo.auth === 'token' && !token) throw new Error('Introduce un token de GitHub con acceso de lectura.');
  const response = await github(`${repoRoot(repo)}/branches/${encodeURIComponent(repo.branch)}`, token, 'application/vnd.github+json', signal);
  const data: { commit?: { sha?: string } } = await response.json();
  const commit = data.commit?.sha;
  if (!commit || !/^[a-f\d]{40}$/i.test(commit)) throw new Error('GitHub no devolvió una revisión válida.');
  if (skipCommit === commit) return { commit, checked: Date.now() };
  const file = await github(fileUrl(repo, pathParts(repo.gedcom), commit), token, 'application/vnd.github.raw+json', signal);
  return { commit, bytes: await readBytes(file, maxGedcom), checked: Date.now() };
}

export function isImage(path: string) {
  return /\.(?:avif|gif|jpe?g|png|webp)(?:[?#].*)?$/i.test(path);
}

export function mediaType(filename: string) {
  const extension = /\.([^.]+)$/.exec(filename)?.[1].toLowerCase();
  return (extension && mediaTypes.get(extension)) || 'application/octet-stream';
}

export function externalMedia(path: string) {
  try {
    const url = new URL(path);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : undefined;
  } catch { return undefined; }
}

export async function fetchMedia(context: RepositoryContext, media: Media, signal?: AbortSignal) {
  const { repo, commit, token } = context;
  const base = repo.mediaBase || pathParts(repo.gedcom).slice(0, -1).join('/');
  const path = pathParts(media.path.startsWith('/') ? media.path : [base, media.path].filter(Boolean).join('/'));
  if (!path.length) throw new Error('Ruta multimedia vacía.');
  const response = await github(fileUrl(repo, path, commit), token, 'application/vnd.github.raw+json', signal);
  const filename = path.at(-1)!;
  const { chunks } = await readChunks(response, maxMedia);
  return { blob: new Blob(chunks, { type: mediaType(filename) }), filename };
}

// App replaces the context on sync, tree changes and credential changes.
// Never share private documents across contexts or keep tokens in cache keys.
type DocumentFile = Awaited<ReturnType<typeof fetchMedia>>;
const documents = new WeakMap<RepositoryContext, Map<string, DocumentFile>>();
const documentBudget = 32 * 1024 * 1024;

export async function fetchDocument(context: RepositoryContext, media: Media, signal: AbortSignal, refresh = false) {
  signal.throwIfAborted();
  const cache = documents.get(context) ?? new Map<string, DocumentFile>();
  documents.set(context, cache);
  const cached = cache.get(media.path);
  cache.delete(media.path);
  if (cached && !refresh) {
    cache.set(media.path, cached);
    return cached;
  }

  const request = new AbortController();
  const cancel = () => request.abort();
  signal.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(cancel, 45_000);
  try {
    let file: DocumentFile;
    try {
      file = await fetchMedia(context, media, request.signal);
    } catch (error) {
      // A broken stream or transient server error can succeed on a fresh connection.
      if (request.signal.aborted || !(error instanceof TypeError || error instanceof TemporaryGitHubError)) throw error;
      file = await fetchMedia(context, media, request.signal);
    }
    request.signal.throwIfAborted();
    if (!file.blob.size) throw new Error('El documento está vacío.');
    cache.set(media.path, file);
    let bytes = 0;
    for (const entry of cache.values()) bytes += entry.blob.size;
    for (const [path, entry] of cache) {
      if (bytes <= documentBudget && cache.size <= 12) break;
      cache.delete(path);
      bytes -= entry.blob.size;
    }
    return file;
  } catch (error) {
    if (request.signal.aborted && !signal.aborted) throw new Error('La descarga ha tardado demasiado. Comprueba tu conexión.');
    if (error instanceof TypeError) throw new Error('No se pudo descargar el documento. Comprueba tu conexión.');
    throw error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
  }
}

function openCache() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('linaje', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('viewer');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function store<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openCache();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction('viewer', mode);
      const request = operation(transaction.objectStore('viewer'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally { db.close(); }
}

export const repositoryKey = (repo: Repo) => JSON.stringify([repo.owner.toLowerCase(), repo.name.toLowerCase(), repo.branch, repo.gedcom]);
type Cached = { key: string; snapshot: Snapshot };
type Saved = { repo: Repo; cached?: Cached };

export async function readSettings(): Promise<Saved | undefined> {
  return store('readonly', (data) => data.get('connection'));
}

export async function saveSettings(repo: Repo, snapshot?: Snapshot) {
  const entry: Saved = { repo };
  if (repo.offline && snapshot) entry.cached = { key: repositoryKey(repo), snapshot };
  await store('readwrite', (data) => data.put(entry, 'connection'));
}
