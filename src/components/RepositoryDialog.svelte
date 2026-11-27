<script lang="ts">
  import { GitFork, X } from '@lucide/svelte';
  import { onMount, untrack } from 'svelte';
  import { credentialAccount } from '../lib/credentials';
  import type { Repo } from '../lib/github';

  let { initial, hasToken, tokenStoreLabel, savedAccount, forget, busy, error, dismiss, connect, save }: {
    initial: Repo; hasToken: boolean; tokenStoreLabel?: string; savedAccount?: string; forget: () => void;
    busy: boolean; error: string; dismiss: () => void;
    connect: (repo: Repo, token: string, remember: boolean) => void; save: (repo: Repo) => void;
  } = $props();
  let draft = $state<Repo>(untrack(() => ({ ...initial })));
  let token = $state('');
  let remember = $state(false);
  const sameRepo = $derived(credentialAccount(draft) === credentialAccount(initial));
  const remembered = $derived(savedAccount === credentialAccount(draft));
  const tokenAvailable = $derived(remembered || (sameRepo && hasToken));
  let dialog: HTMLDialogElement;
  onMount(() => { dialog.showModal(); });
</script>

<dialog bind:this={dialog} oncancel={(event) => { event.preventDefault(); if (!busy) dismiss(); }}>
  <form onsubmit={(event) => { event.preventDefault(); connect(draft, token, remember); }}>
    <div class="dialog-head"><div class="dialog-mark"><GitFork size={23} /></div><button class="icon-button" type="button" onclick={dismiss} aria-label="Cerrar configuración" disabled={busy}><X size={21} /></button></div>
    <h2>Conectar GitHub</h2>
    <p class="quiet">{initial.auth === 'token' && initial.sync === 'startup' && !hasToken
      ? 'Introduce el token de esta sesión para actualizar el árbol al abrir el visor.'
      : 'Carga el GEDCOM y sus adjuntos desde una rama del repositorio.'}</p>
    <div class="form-grid">
      <label>Propietario<input bind:value={draft.owner} required /></label>
      <label>Repositorio<input bind:value={draft.name} required /></label>
      <label>Rama<input bind:value={draft.branch} required /></label>
      <label>Sincronización<select aria-label="Sincronización" bind:value={draft.sync}><option value="manual">Manual</option><option value="startup">Al abrir el visor</option></select></label>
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
            <button class="secondary-button" type="button" onclick={() => { token = ''; remember = false; forget(); }} disabled={busy}>Olvidar token</button>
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
