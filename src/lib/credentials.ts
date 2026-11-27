import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Repo } from './github';

export const credentialAccount = (repo: Pick<Repo, 'owner' | 'name'>) =>
  `${repo.owner.trim().toLowerCase()}/${repo.name.trim().toLowerCase()}`;

const browserTokenKey = (account: string) => `linaje:github-token:${account}`;

export async function tokenStorage() {
  if (isTauri()) return invoke<'macos' | 'android' | null>('token_storage_available');
  try {
    return globalThis.localStorage ? 'browser' : null;
  } catch {
    return null;
  }
}

export async function readToken(account: string) {
  return isTauri() ? invoke<string | null>('read_github_token', { account })
    : localStorage.getItem(browserTokenKey(account));
}

export async function rememberToken(account: string, token: string) {
  if (isTauri()) await invoke<void>('store_github_token', { account, token });
  else localStorage.setItem(browserTokenKey(account), token);
}

export async function forgetToken(account: string) {
  if (isTauri()) await invoke<void>('forget_github_token', { account });
  else localStorage.removeItem(browserTokenKey(account));
}
