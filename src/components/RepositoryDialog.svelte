<script lang="ts">
  import GitFork from '@lucide/svelte/icons/git-fork';
  import X from '@lucide/svelte/icons/x';
  import { onMount, untrack } from 'svelte';
  import { credentialAccount, readToken } from '../lib/credentials';
  import { listBranches, validRepositoryName } from '../lib/github';
  import type { Repo } from '../lib/github';

  let { initial, knownToken, tokenStoreLabel, savedAccount, forget, busy, error, dismiss, connect, save }: {
    initial: Repo; knownToken: (repo: Repo) => string; tokenStoreLabel?: string; savedAccount?: string; forget: () => Promise<void>;
    busy: boolean; error: string; dismiss: () => void;
    connect: (repo: Repo, token: string, remember: boolean) => void; save: (repo: Repo) => void;
  } = $props();
  let draft = $state<Repo>(untrack(() => ({ ...initial })));
  let token = $state('');
  let remember = $state(false);
  const remembered = $derived(savedAccount === credentialAccount(draft));
  const sessionToken = $derived(knownToken(draft));
  const tokenAvailable = $derived(remembered || Boolean(sessionToken));
  let forgetting = $state(false);
  let branches = $state<string[]>([]);
  let branchStatus = $state('');
  let branchError = $state('');
  let branchRetry = $state(0);
  let dialog: HTMLDialogElement;
  onMount(() => { dialog.showModal(); });

  $effect(() => {
    void branchRetry;
    const repository = { owner: draft.owner.trim(), name: draft.name.trim() };
    const authenticated = draft.auth === 'token';
    const enteredToken = authenticated ? token.trim() || sessionToken : '';
    const storedAccount = authenticated && !enteredToken && tokenStoreLabel ? credentialAccount(repository) : undefined;
    branches = [];
    branchStatus = '';
    branchError = '';
    if (!validRepositoryName(repository) || forgetting) return;
    if (authenticated && !enteredToken && !storedAccount) {
      branchStatus = 'Introduce el token para ver las ramas.';
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;
    branchStatus = 'Cargando ramas…';
    const timer = setTimeout(async () => {
      try {
        const accessToken = storedAccount ? await readToken(storedAccount) ?? '' : enteredToken;
        if (signal.aborted) return;
        if (authenticated && !accessToken) {
          branchStatus = 'Introduce el token para ver las ramas.';
          return;
        }
        const available = await listBranches(repository, accessToken, signal);
        if (signal.aborted) return;
        branches = available;
        branchStatus = available.length ? '' : 'El repositorio no tiene ramas.';
      } catch (reason) {
        if (signal.aborted) return;
        branchStatus = '';
        const detail = reason instanceof Error ? reason.message : String(reason);
        branchError = `No se pudieron cargar las ramas. ${detail}`;
      }
    }, 400);
    return () => { clearTimeout(timer); controller.abort(); };
  });

  async function forgetToken() {
    forgetting = true;
    token = '';
    remember = false;
    try { await forget(); }
    finally { forgetting = false; }
  }
</script>

<dialog bind:this={dialog} oncancel={(event) => { event.preventDefault(); if (!busy) dismiss(); }}>
  <form onsubmit={(event) => { event.preventDefault(); connect(draft, token, remember); }}>
    <div class="dialog-head"><div class="dialog-mark"><GitFork size={23} /></div><button class="icon-button" type="button" onclick={dismiss} aria-label="Cerrar configuración" disabled={busy}><X size={21} /></button></div>
    <h2>Conectar GitHub</h2>
    <p class="quiet">{initial.auth === 'token' && initial.sync === 'startup' && !knownToken(initial)
      ? 'Introduce el token de esta sesión para actualizar el árbol al abrir el visor.'
      : 'Carga el GEDCOM y sus adjuntos desde una rama del repositorio.'}</p>
    <div class="form-grid">
      <label>Propietario<input bind:value={draft.owner} placeholder="usuario" required /></label>
      <label>Repositorio<input bind:value={draft.name} placeholder="mi-arbol" required /></label>
      <label>Rama
        {#if branches.length}
          <select bind:value={draft.branch} required>
            {#if !branches.includes(draft.branch)}
              <option value={draft.branch}>{draft.branch ? `${draft.branch} (no disponible)` : 'Elige una rama'}</option>
            {/if}
            {#each branches as branch (branch)}<option value={branch}>{branch}</option>{/each}
          </select>
        {:else}
          <input bind:value={draft.branch} aria-describedby={branchStatus || branchError ? 'branch-status' : undefined} required />
        {/if}
      </label>
      <label>Sincronización<select aria-label="Sincronización" bind:value={draft.sync}><option value="manual">Manual</option><option value="startup">Al abrir el visor</option></select></label>
      {#if branchStatus || branchError}
        <div class="span-two token-status">
          <span id="branch-status" role="status">{branchError || branchStatus}</span>
          {#if branchError}<button class="secondary-button" type="button" onclick={() => branchRetry++} disabled={busy}>Reintentar</button>{/if}
        </div>
      {/if}
      <label class="span-two">Ruta del GEDCOM<input bind:value={draft.gedcom} placeholder="familia.ged" required /></label>
      <label class="span-two">Ruta base de adjuntos<input bind:value={draft.mediaBase} placeholder="Carpeta del GEDCOM" /></label>
      <label class="span-two">Autenticación<select aria-label="Autenticación" bind:value={draft.auth}><option value="token">Token personal (PAT)</option><option value="anonymous">Anónima · repositorio público</option></select></label>
      {#if draft.auth === 'token'}
        <label class="span-two">Token de acceso<input bind:value={token} type="password" autocomplete="off" placeholder={tokenAvailable ? 'Déjalo vacío para reutilizar el token' : 'Token con permiso Contents: read'} />
          {#if !tokenStoreLabel}<small>El token se conserva en memoria durante esta sesión.</small>{/if}
        </label>
        {#if remembered}
          <div class="span-two token-status">
            <span>Token guardado · {tokenStoreLabel}</span>
            <button class="secondary-button" type="button" onclick={forgetToken} disabled={busy}>Olvidar token</button>
          </div>
        {:else if tokenStoreLabel}
          <label class="check-label span-two"><input type="checkbox" bind:checked={remember} /> Recordar el token al sincronizar</label>
        {/if}
      {/if}
      <label class="check-label span-two"><input type="checkbox" bind:checked={draft.offline} /> Guardar la última copia del GEDCOM en este dispositivo</label>
    </div>
    {#if error}<p class="inline-error" role="alert">{error}</p>{/if}
    <div class="dialog-actions"><button class="secondary-button" type="button" onclick={() => save(draft)} disabled={busy}>Guardar ajustes</button><button class="primary-button" type="submit" disabled={busy}>{busy ? 'Sincronizando…' : 'Sincronizar'}</button></div>
  </form>
</dialog>
