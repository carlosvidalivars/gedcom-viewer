import { externalMedia, fetchMedia, isImage } from './github';
import type { RepositoryContext } from './github';

export type PortraitSource = (path: string, signal: AbortSignal) => Promise<Blob | string | undefined>;

const imageLimit = 25 * 1024 * 1024;
const pathParts = (value: string) => value.normalize('NFC').split(/[\\/]/).filter(part => part && part !== '.');

export function portraitSource(remote: RepositoryContext | undefined, files: readonly File[]): PortraitSource {
  const byPath = new Map<string, File>();
  const folders = new Set<string>();
  for (const file of files) {
    if (!isImage(file.name) || file.size > imageLimit) continue;
    const [folder, ...relative] = pathParts(file.webkitRelativePath);
    if (folder && relative.length) {
      folders.add(folder);
      byPath.set(relative.join('/'), file);
    } else {
      byPath.set(file.name.normalize('NFC'), file);
    }
  }
  return async (path, signal) => {
    const url = externalMedia(path);
    if (url) return url;
    if (remote && (remote.repo.auth === 'anonymous' || remote.token)) {
      const result = await fetchMedia(remote, { path, title: '' }, signal);
      return result.blob;
    }
    const parts = pathParts(path);
    const selectedFile = byPath.get(parts.join('/'));
    if (selectedFile) return selectedFile;
    // Match an exported absolute path only at the selected folder boundary.
    for (let i = parts.length - 2; i >= 0; i--) {
      if (!folders.has(parts[i])) continue;
      const selectedFile = byPath.get(parts.slice(i + 1).join('/'));
      if (selectedFile) return selectedFile;
    }
  };
}
