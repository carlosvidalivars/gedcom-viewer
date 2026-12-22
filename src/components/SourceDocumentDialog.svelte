<script lang="ts">
  import { onMount } from 'svelte';
  import ArrowDownToLine from '@lucide/svelte/icons/arrow-down-to-line';
  import ExternalLink from '@lucide/svelte/icons/external-link';
  import X from '@lucide/svelte/icons/x';
  import DocumentViewer from './DocumentViewer.svelte';
  import { externalMedia, fetchDocument, isImage, mediaType } from '../lib/github';
  import type { RepositoryContext } from '../lib/github';
  import type { LocalMedia } from '../lib/photo-source';
  import type { Media } from '../lib/types';

  let { title, media, links, context, findLocalMedia, dismiss }: {
    title: string; media: Media[]; links: string[]; context?: RepositoryContext; findLocalMedia: LocalMedia; dismiss: () => void;
  } = $props();

  const headingId = $props.id();
  let dialog: HTMLDialogElement;
  let selectedIndex = $state(-1);
  const selected = $derived(media.length === 1 ? media[0] : media[selectedIndex]);
  const remote = $derived(selected && externalMedia(selected.path));
  let preview = $state.raw<{ url: string; name: string; blob: Blob; text?: string }>();
  let error = $state('');
  let previewFailed = $state(false);
  let retry = $state.raw<{ item: Media }>();
  const label = (item: Media) => item.title || item.path.split(/[\\/]/).at(-1) || item.path;

  onMount(() => {
    const element = dialog;
    element.showModal();
    return () => { if (element.open) element.close(); };
  });

  $effect(() => {
    const item = selected;
    const refresh = retry?.item === item;
    preview = undefined;
    error = '';
    previewFailed = false;
    if (!item || remote) return;

    const repository = context;
    const local = repository ? undefined : findLocalMedia(item.path);
    if (mediaType(local?.name ?? item.path) === 'application/pdf') {
      // Load the reader in parallel with the file, only for PDF sources.
      void import('../lib/pdf').catch(() => {});
    }
    const controller = new AbortController();
    let url: string | undefined;

    async function load(document: Media) {
      try {
        if (repository?.repo.auth === 'token' && !repository.token) {
          throw new Error('Vuelve a conectar con GitHub para acceder al documento.');
        }
        const result = repository
          ? await fetchDocument(repository, document, controller.signal, refresh)
          : local && { blob: local.slice(0, local.size, mediaType(local.name)), filename: local.name };
        if (!result) {
          throw new Error('Para ver este documento local, añade la carpeta de fotos y documentos junto al nombre del árbol.');
        }
        const { blob, filename } = result;
        const text = blob.type.startsWith('text/markdown') && blob.size <= 1024 * 1024 ? await blob.text() : undefined;
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        preview = { url, name: filename, blob, text };
      } catch (reason) {
        if (!controller.signal.aborted) error = reason instanceof Error ? reason.message : String(reason);
      }
    }

    void load(item);
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  });
</script>

<dialog class="source-document" bind:this={dialog} aria-labelledby={headingId} onclose={dismiss}>
  <header>
    <h2 id={headingId}>{title}</h2>
    <button class="icon-button" type="button" aria-label="Cerrar documento" onclick={() => dialog.close()}><X size={20} /></button>
  </header>

  {#if links.length}
    <ul class="document-links" aria-label="Enlaces de la fuente">
      {#each links as link, i (link)}
        <li><a class="media-link document-action" href={link} title={link} target="_blank" rel="noreferrer">
          <ExternalLink size={16} /> {new URL(link).hostname}{links.length > 1 ? ` (${i + 1})` : ''}
        </a></li>
      {/each}
    </ul>
  {/if}

  {#if media.length > 1}
    <label class="document-picker">
      Documento
      <select bind:value={selectedIndex} onchange={() => { retry = undefined; }}>
        <option value={-1} disabled>Elige un documento</option>
        {#each media as item, i}
          <option value={i}>{label(item)}</option>
        {/each}
      </select>
    </label>
  {/if}

  {#if selected}
    {#if remote}
      <a class="media-link document-action" href={remote} target="_blank" rel="noreferrer"><ExternalLink size={16} /> Abrir enlace externo</a>
      {#if isImage(selected.path) && !previewFailed}
        {#key remote}
          <DocumentViewer src={remote} alt={label(selected)} onerror={() => { previewFailed = true; }} />
        {/key}
      {/if}
    {:else if error}
      <p class="inline-error" role="alert">{error}</p>
    {:else if preview}
      <a class="media-link document-action" href={preview.url} download={preview.name}><ArrowDownToLine size={16} /> Descargar {label(selected)}</a>
      {#if preview.text !== undefined}
        <pre class="document-text">{preview.text}</pre>
      {:else if preview.blob.type === 'application/pdf' || preview.blob.type.startsWith('image/')}
        {#if !previewFailed}
          {#key preview.url}
            <DocumentViewer src={preview.blob.type === 'application/pdf' ? preview.blob : preview.url}
              alt={label(selected)} onerror={() => { previewFailed = true; }} />
          {/key}
        {/if}
      {:else}
        <p class="quiet">La vista previa de este archivo no está disponible.</p>
      {/if}
    {:else}
      <div class="loading quiet" role="status">Cargando documento…</div>
    {/if}
    {#if previewFailed}
      <p class="inline-error" role="alert">No se pudo mostrar la vista previa. Puedes volver a intentarlo o abrir el original.</p>
    {/if}
    {#if error || previewFailed}
      <button class="media-link document-action" type="button" onclick={() => { retry = { item: selected }; }}>Reintentar</button>
    {/if}
  {/if}
</dialog>

<style>
  .source-document {
    width: min(940px, calc(100% - var(--safe-left) - var(--safe-right) - 24px));
    padding: clamp(12px, 2.5vw, 22px);
  }
  .source-document[open] { display: flex; flex-direction: column; gap: 12px; }
  header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
  header h2 { font-size: clamp(20px, 4vw, 30px); line-height: 1.15; margin: 0; overflow-wrap: anywhere; }
  header button { flex: none; }
  .document-picker { display: grid; gap: 5px; font-size: 13px; font-weight: 800; }
  select { min-width: 0; border: 1px solid var(--line); border-radius: 7px; padding: 8px; background: var(--white); }
  .document-action { align-self: flex-start; margin: 0; font-size: 13px; overflow-wrap: anywhere; }
  .document-links { display: flex; flex-wrap: wrap; gap: 8px 16px; }
  .document-text {
    min-height: min(20dvh, 160px); max-height: 65dvh; overflow: auto; margin: 0; padding: 14px;
    border: 1px solid var(--line); border-radius: 8px; background: #f6f9f8;
    white-space: pre-wrap; overflow-wrap: anywhere;
  }
  .loading {
    display: grid; place-items: center; height: min(68dvh, 760px); min-height: min(30dvh, 180px);
    border: 1px solid var(--line); border-radius: 8px; background: #f1f0e9;
  }
</style>
