import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Repo } from './github';

export const credentialAccount = (repo: Pick<Repo, 'owner' | 'name'>) =>
  `${repo.owner.trim().toLowerCase()}/${repo.name.trim().toLowerCase()}`;

export async function tokenStorage() {
  return isTauri() ? invoke<'macos' | 'android' | null>('token_storage_available') : null;
}

export const readToken = (account: string) =>
  invoke<string | null>('read_github_token', { account });
export const rememberToken = (account: string, token: string) =>
  invoke<void>('store_github_token', { account, token });
export const forgetToken = (account: string) =>
  invoke<void>('forget_github_token', { account });
